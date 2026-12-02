"""Real End-to-End pytest suite for "综合 Lab 练习站".

Zero mocking, zero external Python dependencies beyond stdlib + pytest.
Verifies:
1. Node.js unit test suite (33+ passing tests, 0 failures)
2. Production build (`npm run build`), `dist/site/`, `dist/lab-standalone.html`,
   `dist/build-manifest.json` byte sizes & SHA-256 checksums, and launcher `.bat`
3. Live `server.mjs` HTTP integration (health, HTML, CSS/JS MIME types, SPA fallback,
   404 on missing assets, path traversal protection)
4. Standalone single-file offline HTML (`dist/lab-standalone.html`) structure,
   zero external/CDN dependencies, and real Node.js `vm` syntax + module registry verification
5. Real Node.js end-to-end runtime verification of Git 3-way merge conflict workflow &
   GPU CUDA OOM / FP16 NaN fault-diagnosis missions
6. Windows desktop launcher (`启动综合Lab练习站.bat`) verification
"""

from __future__ import annotations

import hashlib
import http.client
import json
import os
import re
import socket
import subprocess
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
DIST_SITE_DIR = DIST_DIR / "site"
STANDALONE_HTML = DIST_DIR / "lab-standalone.html"
MANIFEST_PATH = DIST_DIR / "build-manifest.json"
LAUNCHER_BAT = ROOT_DIR / "启动综合Lab练习站.bat"

CSS_ASSETS = [
    "styles/main.css",
    "styles/git-lab.css",
    "styles/gpu-lab.css",
]

JS_ASSETS = [
    "js/app.js",
    "js/shared/terminal-ui.js",
    "js/git/git-engine.js",
    "js/git/git-missions.js",
    "js/git/git-graph.js",
    "js/git/git-lab-ui.js",
    "js/gpu/gpu-engine.js",
    "js/gpu/gpu-missions.js",
    "js/gpu/gpu-charts.js",
    "js/gpu/gpu-lab-ui.js",
]

REQUIRED_STANDALONE_EXPORTS = {
    "mountGitLab": "function",
    "mountGpuLab": "function",
    "GitRepository": "function",
    "GIT_MISSIONS": "array",
    "GpuTrainingSimulator": "function",
    "GPU_MISSIONS": "array",
    "createTerminal": "function",
    "renderCommitGraph": "function",
    "renderLineChart": "function",
}


class _StandaloneHTMLInspector(HTMLParser):
    """Parse standalone HTML to inspect elements, ids, links, styles, and inline scripts."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.ids: set[str] = set()
        self.external_stylesheets: list[str] = []
        self.external_scripts: list[str] = []
        self.all_links: list[dict[str, str | None]] = []
        self.inline_styles: list[str] = []
        self.inline_scripts: list[str] = []
        self._in_style = False
        self._in_script = False
        self._current_chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        attr_map = {k.lower(): v for k, v in attrs}

        if attr_map.get("id"):
            self.ids.add(attr_map["id"] or "")

        if tag_lower == "link":
            self.all_links.append(attr_map)
            rel = (attr_map.get("rel") or "").lower()
            href = attr_map.get("href") or ""
            if "stylesheet" in rel.split() and href:
                self.external_stylesheets.append(href)
        elif tag_lower == "script":
            src = attr_map.get("src")
            if src:
                self.external_scripts.append(src)
            else:
                self._in_script = True
                self._current_chunks = []
        elif tag_lower == "style":
            self._in_style = True
            self._current_chunks = []

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower == "script" and self._in_script:
            self.inline_scripts.append("".join(self._current_chunks))
            self._in_script = False
            self._current_chunks = []
        elif tag_lower == "style" and self._in_style:
            self.inline_styles.append("".join(self._current_chunks))
            self._in_style = False
            self._current_chunks = []

    def handle_data(self, data: str) -> None:
        if self._in_script or self._in_style:
            self._current_chunks.append(data)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _http_get(url: str, *, timeout: float = 5.0):
    """Issue a direct loopback GET request bypassing any OS/env HTTP proxy."""
    return _NO_PROXY_OPENER.open(url, timeout=timeout)


def _run_cmd(
    cmd: list[str],
    *,
    cwd: Path = ROOT_DIR,
    timeout: int = 60,
    input_text: str | None = None,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        cwd=str(cwd),
        input=input_text,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _resolve_manifest_file(rel_path: str) -> Path:
    normalized = rel_path.replace("\\", "/").lstrip("./")
    candidates = [
        DIST_DIR / normalized,
        ROOT_DIR / normalized,
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return candidates[0]


@pytest.fixture(scope="module")
def built_artifacts() -> dict[str, Any]:
    """Run real `npm run build` once for the module and return build result + parsed manifest."""
    if os.name == "nt":
        cmd = ["cmd", "/c", "npm", "run", "build"]
    else:
        cmd = ["npm", "run", "build"]

    proc = _run_cmd(cmd, timeout=60)
    assert proc.returncode == 0, (
        f"`npm run build` failed with exit code {proc.returncode}\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
    assert MANIFEST_PATH.is_file(), f"Missing build manifest: {MANIFEST_PATH}"
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    return {"proc": proc, "manifest": manifest}


@pytest.fixture(scope="module")
def live_server() -> str:
    """Start real `node server.mjs` on an ephemeral free port and wait until `/api/health` is ready."""
    port = _find_free_port()
    env = os.environ.copy()
    env["HOST"] = "127.0.0.1"
    env["PORT"] = str(port)

    proc = subprocess.Popen(
        ["node", str(ROOT_DIR / "server.mjs")],
        cwd=str(ROOT_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    base_url = f"http://127.0.0.1:{port}"
    health_url = f"{base_url}/api/health"

    try:
        deadline = time.monotonic() + 10.0
        last_error: Exception | None = None
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                out, err = proc.communicate(timeout=2)
                pytest.fail(
                    f"server.mjs exited prematurely with code {proc.returncode}\n"
                    f"STDOUT:\n{out}\nSTDERR:\n{err}"
                )
            try:
                with _http_get(health_url, timeout=1.0) as resp:
                    if resp.status == 200:
                        body = json.loads(resp.read().decode("utf-8"))
                        if body.get("ok") is True:
                            break
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                time.sleep(0.1)
        else:
            pytest.fail(f"Timed out waiting for {health_url} to become healthy: {last_error}")

        yield base_url
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
        if proc.stdout:
            proc.stdout.close()
        if proc.stderr:
            proc.stderr.close()


# =============================================================================
# 1. Node Unit Test Suite
# =============================================================================


def test_node_unit_tests_pass() -> None:
    proc = _run_cmd(
        ["node", "--test", "tests/git-engine.test.mjs", "tests/gpu-engine.test.mjs"],
        timeout=60,
    )
    assert proc.returncode == 0, (
        f"Node unit test suite failed (rc={proc.returncode})\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
    assert "not ok" not in proc.stderr.lower()
    assert "error" not in proc.stderr.lower(), f"Unexpected stderr:\n{proc.stderr}"

    pass_match = re.search(r"(?:^|\n)\s*(?:#|ℹ)?\s*pass\s+(\d+)\b", proc.stdout)
    fail_match = re.search(r"(?:^|\n)\s*(?:#|ℹ)?\s*fail\s+(\d+)\b", proc.stdout)
    assert pass_match is not None, f"Could not find pass count in stdout:\n{proc.stdout}"
    assert fail_match is not None, f"Could not find fail count in stdout:\n{proc.stdout}"

    passed = int(pass_match.group(1))
    failed = int(fail_match.group(1))
    assert passed >= 33, f"Expected at least 33 passing Node unit tests, got {passed}"
    assert failed == 0, f"Expected 0 failed Node unit tests, got {failed}"


# =============================================================================
# 2. Production Build & Manifest Integrity
# =============================================================================


def test_production_build_artifacts_and_manifest(built_artifacts: dict[str, Any]) -> None:
    proc = built_artifacts["proc"]
    manifest = built_artifacts["manifest"]

    assert proc.returncode == 0
    assert "error" not in proc.stderr.lower(), f"Build stderr had errors:\n{proc.stderr}"

    expected_site_files = ["index.html", *CSS_ASSETS, *JS_ASSETS]
    for rel in expected_site_files:
        path = DIST_SITE_DIR / rel
        assert path.is_file(), f"Missing built static site file: {path}"
        assert path.stat().st_size > 0, f"Built static site file is empty: {path}"

    assert STANDALONE_HTML.is_file(), f"Missing standalone HTML: {STANDALONE_HTML}"
    assert MANIFEST_PATH.is_file(), f"Missing build manifest: {MANIFEST_PATH}"
    assert LAUNCHER_BAT.is_file(), f"Missing Windows launcher: {LAUNCHER_BAT}"

    assert isinstance(manifest.get("files"), list) and len(manifest["files"]) >= len(expected_site_files) + 1
    assert manifest.get("name"), "Manifest missing `name`"
    assert manifest.get("version"), "Manifest missing `version`"
    assert manifest.get("builtAt"), "Manifest missing `builtAt`"

    manifest_paths: set[str] = set()
    for entry in manifest["files"]:
        rel_path = entry["path"]
        expected_bytes = entry["bytes"]
        expected_sha256 = entry["sha256"]

        target = _resolve_manifest_file(rel_path)
        assert target.is_file(), f"Manifest references missing file: {rel_path} (checked {target})"
        actual_bytes = target.stat().st_size
        actual_sha256 = _sha256_file(target)

        assert actual_bytes == expected_bytes, (
            f"Byte size mismatch for {rel_path}: expected {expected_bytes}, got {actual_bytes}"
        )
        assert actual_sha256 == expected_sha256, (
            f"SHA-256 mismatch for {rel_path}: expected {expected_sha256}, got {actual_sha256}"
        )
        manifest_paths.add(rel_path.replace("\\", "/").lstrip("./"))

    def _has_manifest_entry(suffix: str) -> bool:
        return any(p == suffix or p.endswith("/" + suffix) for p in manifest_paths)

    assert _has_manifest_entry("lab-standalone.html"), "Manifest missing lab-standalone.html"
    for rel in expected_site_files:
        assert _has_manifest_entry(f"site/{rel}"), f"Manifest missing site/{rel}"


# =============================================================================
# 3. Live HTTP Server Integration (`server.mjs`)
# =============================================================================


def test_server_health_and_root_html(live_server: str) -> None:
    with _http_get(f"{live_server}/api/health", timeout=5) as resp:
        assert resp.status == 200
        assert "application/json" in (resp.headers.get("Content-Type") or "").lower()
        payload = json.loads(resp.read().decode("utf-8"))
        assert payload.get("ok") is True

    with _http_get(f"{live_server}/", timeout=5) as resp:
        assert resp.status == 200
        assert "text/html" in (resp.headers.get("Content-Type") or "").lower()
        html = resp.read().decode("utf-8")
        assert "综合 Lab 练习站" in html
        assert 'id="view-hub"' in html
        assert 'id="view-git"' in html
        assert 'id="view-gpu"' in html


def test_server_serves_all_css_and_js_assets_with_correct_mime(live_server: str) -> None:
    for css_rel in CSS_ASSETS:
        with _http_get(f"{live_server}/{css_rel}", timeout=5) as resp:
            assert resp.status == 200, f"Expected 200 for /{css_rel}"
            ctype = (resp.headers.get("Content-Type") or "").lower()
            assert "text/css" in ctype, f"Bad Content-Type for /{css_rel}: {ctype}"
            assert len(resp.read()) > 100

    for js_rel in JS_ASSETS:
        with _http_get(f"{live_server}/{js_rel}", timeout=5) as resp:
            assert resp.status == 200, f"Expected 200 for /{js_rel}"
            ctype = (resp.headers.get("Content-Type") or "").lower()
            assert (
                "text/javascript" in ctype or "application/javascript" in ctype
            ), f"Bad Content-Type for /{js_rel}: {ctype}"
            assert len(resp.read()) > 100


def test_server_spa_fallback_and_missing_asset_404(live_server: str) -> None:
    with _http_get(f"{live_server}/git", timeout=5) as resp:
        assert resp.status == 200
        assert "text/html" in (resp.headers.get("Content-Type") or "").lower()
        html = resp.read().decode("utf-8")
        assert 'id="view-git"' in html
        assert "综合 Lab 练习站" in html

    with pytest.raises(urllib.error.HTTPError) as exc_info:
        _http_get(f"{live_server}/js/does-not-exist.js", timeout=5)
    assert exc_info.value.code == 404


@pytest.mark.parametrize("raw_path", ["/../package.json", "/%2e%2e/package.json"])
def test_server_blocks_directory_traversal(live_server: str, raw_path: str) -> None:
    host_port = live_server.removeprefix("http://")
    host, port_str = host_port.split(":")
    conn = http.client.HTTPConnection(host, int(port_str), timeout=5)
    try:
        conn.request("GET", raw_path)
        resp = conn.getresponse()
        body = resp.read().decode("utf-8", errors="replace")
        assert resp.status in (200, 400, 403, 404), f"Unexpected status {resp.status} for {raw_path}"
        assert '"integrated-lab-workbench"' not in body, (
            f"Directory traversal leaked package.json via {raw_path}!"
        )
        assert '"scripts"' not in body
    finally:
        conn.close()


# =============================================================================
# 4. Standalone Single-File Offline Website Verification
# =============================================================================


def test_standalone_html_structure_and_self_contained(built_artifacts: dict[str, Any]) -> None:
    del built_artifacts
    assert STANDALONE_HTML.is_file()
    size_bytes = STANDALONE_HTML.stat().st_size
    assert size_bytes > 100 * 1024, f"Standalone HTML unexpectedly small: {size_bytes} bytes"

    html = STANDALONE_HTML.read_text(encoding="utf-8")
    assert html.lstrip().lower().startswith("<!doctype html>")

    inspector = _StandaloneHTMLInspector()
    inspector.feed(html)
    inspector.close()

    assert {"view-hub", "view-git", "view-gpu"}.issubset(inspector.ids), (
        f"Missing required view containers in standalone HTML; found ids={sorted(inspector.ids)}"
    )
    assert inspector.external_stylesheets == [], (
        f"Standalone HTML must not contain external stylesheets: {inspector.external_stylesheets}"
    )
    assert inspector.external_scripts == [], (
        f"Standalone HTML must not contain external scripts: {inspector.external_scripts}"
    )

    for link in inspector.all_links:
        href = (link.get("href") or "").strip().lower()
        assert not href.startswith(("http://", "https://")), f"External link CDN found: {href}"

    for style_css in inspector.inline_styles:
        assert not re.search(r"@import\s+url\(['\"]?https?://", style_css, re.IGNORECASE), (
            "External @import CDN found in inline CSS"
        )

    assert len(inspector.inline_styles) >= 1, "Expected inlined CSS <style> blocks"
    assert len(inspector.inline_scripts) >= 1, "Expected inlined JS <script> block"


def test_standalone_html_inline_script_vm_execution(built_artifacts: dict[str, Any]) -> None:
    del built_artifacts
    html = STANDALONE_HTML.read_text(encoding="utf-8")
    inspector = _StandaloneHTMLInspector()
    inspector.feed(html)
    inspector.close()

    bundled_js = "\n;\n".join(inspector.inline_scripts)
    assert len(bundled_js) > 50_000, "Extracted inline JS bundle is unexpectedly short"

    verifier_script = r"""
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(0, 'utf8');

// 1. Validate pure JavaScript syntax cleanly via vm.Script
const script = new vm.Script(code, { filename: 'lab-standalone.inline.js' });

// 2. Execute in a minimal browser-like VM context to verify runtime registration
const storage = new Map();
const localStorageStub = {
  getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
  setItem: (k, v) => { storage.set(String(k), String(v)); },
  removeItem: (k) => { storage.delete(String(k)); },
  clear: () => { storage.clear(); },
};

const documentStub = {
  readyState: 'loading',
  title: '',
  addEventListener: () => {},
  removeEventListener: () => {},
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    addEventListener() {},
    appendChild() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  }),
};

const sandbox = {
  console,
  Math,
  Date,
  JSON,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  TypeError,
  RangeError,
  Map,
  Set,
  WeakMap,
  WeakSet,
  Promise,
  Symbol,
  Uint32Array,
  Float64Array,
  URL,
  URLSearchParams,
  encodeURIComponent,
  decodeURIComponent,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  performance: { now: () => Date.now() },
  navigator: { clipboard: { writeText: async () => {} }, userAgent: 'node-vm' },
  location: { hash: '', pathname: '/', href: 'file:///lab-standalone.html', protocol: 'file:' },
  history: { replaceState() {}, pushState() {} },
  localStorage: localStorageStub,
  document: documentStub,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  HTMLElement: class {},
  Event: class { constructor(t) { this.type = t; } },
  CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;

script.runInNewContext(sandbox, { timeout: 5000 });

const registry = sandbox.__LAB_MODULES__ || sandbox.window.__LAB_MODULES__;
if (!registry || typeof registry !== 'object') {
  throw new Error('__LAB_MODULES__ registry was not populated during VM execution');
}

const exportedMap = {};
for (const [modId, modExports] of Object.entries(registry)) {
  if (!modExports || typeof modExports !== 'object') continue;
  for (const [exportName, val] of Object.entries(modExports)) {
    if (!(exportName in exportedMap)) {
      exportedMap[exportName] = {
        moduleId: modId,
        kind: Array.isArray(val) ? 'array' : typeof val,
        length: Array.isArray(val) ? val.length : null,
      };
    }
  }
}

console.log(JSON.stringify({
  moduleCount: Object.keys(registry).length,
  moduleIds: Object.keys(registry),
  exports: exportedMap,
}));
"""
    proc = _run_cmd(
        ["node", "--input-type=module", "-e", verifier_script],
        input_text=bundled_js,
        timeout=30,
    )
    assert proc.returncode == 0, (
        f"Standalone inline script VM check failed (rc={proc.returncode})\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )

    result = json.loads(proc.stdout.strip())
    assert result["moduleCount"] >= 9, f"Expected >= 9 registered modules, got {result}"

    exports = result["exports"]
    for name, expected_kind in REQUIRED_STANDALONE_EXPORTS.items():
        assert name in exports, (
            f"Missing required export `{name}` in __LAB_MODULES__; available={sorted(exports.keys())}"
        )
        assert exports[name]["kind"] == expected_kind, (
            f"Export `{name}` has kind {exports[name]['kind']}, expected {expected_kind}"
        )

    assert exports["GIT_MISSIONS"]["length"] >= 10
    assert exports["GPU_MISSIONS"]["length"] >= 5


# =============================================================================
# 5. Real End-to-End Runtime Engine Verification via Node
# =============================================================================


def test_e2e_git_engine_merge_conflict_and_missions() -> None:
    node_script = r"""
import assert from 'node:assert/strict';
import { GitRepository } from './public/js/git/git-engine.js';
import { GIT_MISSIONS, evaluateMission } from './public/js/git/git-missions.js';

// 1. Verify all 10 numbered missions exist + sandbox
const numberedMissions = GIT_MISSIONS.filter((m) => m.id !== 'sandbox');
assert.equal(numberedMissions.length, 10, `Expected 10 numbered Git missions, got ${numberedMissions.length}`);
for (let i = 1; i <= 10; i++) {
  const m = numberedMissions.find((item) => item.number === i);
  assert.ok(m, `Missing Git mission #${i}`);
  assert.equal(typeof m.createRepo, 'function', `Mission #${i} missing createRepo()`);
  assert.ok(Array.isArray(m.objectives) && m.objectives.length > 0, `Mission #${i} has no objectives`);
  const initRepo = m.createRepo();
  assert.ok(initRepo instanceof GitRepository, `Mission #${i} createRepo() did not return GitRepository`);
}

// 2. Run a real 3-way merge conflict + resolve + commit workflow
const repo = new GitRepository({ initialized: true });
repo.writeFile('config.json', '{\n  "timeout": 1000,\n  "retries": 3\n}\n');
assert.equal(repo.exec('git add . && git commit -m "chore: base config"').ok, true);

assert.equal(repo.exec('git checkout -b feature/fast-retry').ok, true);
repo.writeFile('config.json', '{\n  "timeout": 2500,\n  "retries": 3\n}\n');
assert.equal(repo.exec('git add config.json && git commit -m "feat: timeout 2500"').ok, true);

assert.equal(repo.exec('git checkout main').ok, true);
repo.writeFile('config.json', '{\n  "timeout": 5000,\n  "retries": 3\n}\n');
assert.equal(repo.exec('git add config.json && git commit -m "fix: timeout 5000"').ok, true);

// Trigger authentic 3-way conflict
const mergeRes = repo.exec('git merge feature/fast-retry');
assert.equal(mergeRes.ok, false);
assert.ok(repo.mergeState, 'Expected active mergeState during conflict');
assert.ok(repo.conflicts['config.json'], 'Expected conflict entry on config.json');
assert.ok(repo.workingTree['config.json'].includes('<<<<<<< HEAD'));
assert.ok(repo.workingTree['config.json'].includes('======='));
assert.ok(repo.workingTree['config.json'].includes('>>>>>>> feature/fast-retry'));

// Resolve conflict, stage, and commit merge
const resolved = repo.resolveConflict('config.json', '{\n  "timeout": 5000,\n  "retries": 5\n}\n');
assert.equal(resolved.ok, true);
assert.equal(repo.exec('git add config.json').ok, true);
const commitRes = repo.exec('git commit -m "merge: resolve timeout conflict"');
assert.equal(commitRes.ok, true);
assert.equal(repo.mergeState, null);
assert.equal(Object.keys(repo.conflicts).length, 0);

const headCommit = repo.commits[repo.getHeadHash()];
assert.equal(headCommit.parents.length, 2, 'Expected 2-parent merge commit');

// Also confirm Mission 3 (merge conflict mission) initializes with conflict-ready branches
const m3 = GIT_MISSIONS.find((m) => m.number === 3);
assert.ok(m3);
const m3Repo = m3.createRepo();
assert.equal(evaluateMission(m3, m3Repo).completed, false);

console.log(JSON.stringify({
  ok: true,
  numberedMissions: numberedMissions.length,
  mergeCommitParents: headCommit.parents.length,
}));
"""
    proc = _run_cmd(["node", "--input-type=module", "-e", node_script], timeout=30)
    assert proc.returncode == 0, (
        f"Git E2E verification failed (rc={proc.returncode})\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
    payload = json.loads(proc.stdout.strip())
    assert payload["ok"] is True
    assert payload["numberedMissions"] == 10
    assert payload["mergeCommitParents"] == 2


def test_e2e_gpu_engine_oom_and_nan_missions() -> None:
    node_script = r"""
import assert from 'node:assert/strict';
import { GpuTrainingSimulator } from './public/js/gpu/gpu-engine.js';
import { GPU_MISSIONS, evaluateGpuMission } from './public/js/gpu/gpu-missions.js';

function runToEnd(sim, maxSteps = 500) {
  let steps = 0;
  while (sim.status === 'running' && steps < maxSteps) {
    const tick = sim.stepTick();
    steps += 1;
    if (tick.done) break;
  }
  return sim.getSnapshot();
}

// 1. Mission 1: Real CUDA OOM -> fix -> completed + nvidia-smi output
const m1 = GPU_MISSIONS.find((m) => m.id === 'oom_rescue');
assert.ok(m1, 'Missing GPU Mission 1 (oom_rescue)');

const sim1Broken = new GpuTrainingSimulator(m1.initialConfig);
assert.equal(sim1Broken.estimateMemory().oom, true, 'Expected initial Mission 1 config to OOM');
const startOom = sim1Broken.start();
assert.equal(startOom.ok, false);
assert.equal(startOom.errorType, 'oom');
assert.equal(sim1Broken.status, 'oom');

const sim1Fixed = new GpuTrainingSimulator(m1.initialConfig);
sim1Fixed.updateConfig({
  precision: 'bf16',
  lora: true,
  gradCheckpointing: true,
  batchSize: 2,
  gradAccumSteps: 4,
});
assert.equal(sim1Fixed.estimateMemory().oom, false);
assert.equal(sim1Fixed.start().ok, true);
sim1Fixed.stepTick();
const smiRunning = sim1Fixed.formatNvidiaSmi();
assert.match(smiRunning, /NVIDIA-SMI/);
assert.match(smiRunning, /python train\.py/);
assert.match(smiRunning, /RTX 4090/);

const snap1 = runToEnd(sim1Fixed);
assert.equal(snap1.status, 'completed');
const eval1 = evaluateGpuMission(m1, snap1);
assert.equal(eval1.passed, true, JSON.stringify(eval1.objectives));

// 2. Mission 2: Real FP16 NaN -> fix -> completed
const m2 = GPU_MISSIONS.find((m) => m.id === 'nan_explosion');
assert.ok(m2, 'Missing GPU Mission 2 (nan_explosion)');

const sim2Broken = new GpuTrainingSimulator(m2.initialConfig);
assert.equal(sim2Broken.start().ok, true);
const snap2Broken = runToEnd(sim2Broken);
assert.equal(snap2Broken.status, 'nan', `Expected status 'nan', got '${snap2Broken.status}'`);
assert.ok(Number.isNaN(snap2Broken.metrics.trainLoss), 'Expected NaN trainLoss on broken Mission 2');

const sim2Fixed = new GpuTrainingSimulator(m2.initialConfig);
sim2Fixed.updateConfig({
  precision: 'bf16',
  lr: 3e-4,
  warmupRatio: 0.1,
  scheduler: 'cosine',
  maxGradNorm: 1.0,
});
assert.equal(sim2Fixed.start().ok, true);
const snap2Fixed = runToEnd(sim2Fixed);
assert.equal(snap2Fixed.status, 'completed');
assert.ok(Number.isFinite(snap2Fixed.metrics.valLoss));
const eval2 = evaluateGpuMission(m2, snap2Fixed);
assert.equal(eval2.passed, true, JSON.stringify(eval2.objectives));

console.log(JSON.stringify({
  ok: true,
  m1Status: snap1.status,
  m1Passed: eval1.passed,
  m2BrokenStatus: snap2Broken.status,
  m2FixedStatus: snap2Fixed.status,
  m2Passed: eval2.passed,
}));
"""
    proc = _run_cmd(["node", "--input-type=module", "-e", node_script], timeout=30)
    assert proc.returncode == 0, (
        f"GPU E2E verification failed (rc={proc.returncode})\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )
    payload = json.loads(proc.stdout.strip())
    assert payload["ok"] is True
    assert payload["m1Status"] == "completed"
    assert payload["m1Passed"] is True
    assert payload["m2BrokenStatus"] == "nan"
    assert payload["m2FixedStatus"] == "completed"
    assert payload["m2Passed"] is True


# =============================================================================
# 6. Windows Desktop Launcher (`启动综合Lab练习站.bat`) Verification
# =============================================================================


def test_windows_desktop_launcher_bat(built_artifacts: dict[str, Any]) -> None:
    del built_artifacts
    assert LAUNCHER_BAT.is_file(), f"Missing launcher file: {LAUNCHER_BAT}"
    content = LAUNCHER_BAT.read_text(encoding="utf-8")
    assert len(content.strip()) > 0, "Launcher .bat file is empty"
    assert "server.mjs" in content, "Launcher must reference server.mjs"
    assert "4173" in content, "Launcher must reference default port 4173"
    assert "--app=" in content, "Launcher must support Edge/Chrome --app= desktop mode"
    assert "lab-standalone.html" in content, "Launcher must include fallback to lab-standalone.html"
