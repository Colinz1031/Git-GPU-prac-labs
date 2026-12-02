// Pure ES Module — Realistic In-Memory Git Core Engine
// Zero external dependencies. Compatible with Browser ES Modules and Node.js v24.

const DEFAULT_AUTHOR = 'Developer <dev@git-lab.local>';
const REMOTE_URL = 'https://git.lab.local/team/app.git';
const CONFLICT_MARKER_RE = /^<<<<<<< |^=======$|^>>>>>>> /m;

function deepClone(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(deepClone);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = deepClone(v);
  }
  return out;
}

function normalizeFilename(name) {
  return String(name ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function splitLines(text) {
  if (text === null || text === undefined || text === '') return [];
  const normalized = String(text).replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function joinLines(lines) {
  if (!lines.length) return '';
  return lines.join('\n') + '\n';
}

function computeHexHash(input) {
  // Deterministic 40-char SHA-1-like lowercase hex digest (5 x 32-bit FNV/xorshift lanes)
  const seeds = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const str = String(input);
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    for (let s = 0; s < 5; s++) {
      let h = seeds[s] ^ (ch + s * 31 + i);
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 13;
      h = Math.imul(h, 0x85ebca6b);
      seeds[s] = (h ^ (h >>> 16)) >>> 0;
    }
  }
  for (let round = 0; round < 3; round++) {
    for (let s = 0; s < 5; s++) {
      let h = seeds[s] ^ seeds[(s + 1) % 5] ^ (round * 0x9e3779b9);
      h = Math.imul(h, 0x27d4eb2d);
      seeds[s] = (h ^ (h >>> 15)) >>> 0;
    }
  }
  return seeds.map((n) => n.toString(16).padStart(8, '0')).join('');
}

// ---------- Line-level LCS Diff ----------

function computeLineOps(oldLines, newLines) {
  const m = oldLines.length;
  const n = newLines.length;

  // Guard against quadratic blowup on huge inputs
  if (m * n > 250000) {
    const ops = [];
    for (let i = 0; i < m; i++) ops.push({ type: 'del', text: oldLines[i], oldIdx: i, newIdx: null });
    for (let j = 0; j < n; j++) ops.push({ type: 'add', text: newLines[j], oldIdx: null, newIdx: j });
    return ops;
  }

  // dp[(i)*(n+1) + j] = LCS length of oldLines[i..] and newLines[j..]
  const width = n + 1;
  const dp = new Uint32Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i--) {
    const rowOff = i * width;
    const nextRowOff = (i + 1) * width;
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
      } else {
        const down = dp[nextRowOff + j];
        const right = dp[rowOff + j + 1];
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: 'context', text: oldLines[i], oldIdx: i, newIdx: j });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      ops.push({ type: 'del', text: oldLines[i], oldIdx: i, newIdx: null });
      i++;
    } else {
      ops.push({ type: 'add', text: newLines[j], oldIdx: null, newIdx: j });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: 'del', text: oldLines[i], oldIdx: i, newIdx: null });
    i++;
  }
  while (j < n) {
    ops.push({ type: 'add', text: newLines[j], oldIdx: null, newIdx: j });
    j++;
  }
  return ops;
}

function buildUnifiedDiff(file, before, after, contextSize = 3) {
  const beforeMissing = before === null || before === undefined;
  const afterMissing = after === null || after === undefined;

  let status = 'M';
  if (beforeMissing && !afterMissing) status = 'A';
  else if (!beforeMissing && afterMissing) status = 'D';
  else if (before === after) status = 'unchanged';

  if (status === 'unchanged') {
    return {
      file,
      path: file,
      status: 'unchanged',
      before: before ?? null,
      after: after ?? null,
      additions: 0,
      deletions: 0,
      lines: [],
      unified: '',
    };
  }

  const oldLines = beforeMissing ? [] : splitLines(before);
  const newLines = afterMissing ? [] : splitLines(after);
  const ops = computeLineOps(oldLines, newLines);

  let additions = 0;
  let deletions = 0;
  for (const op of ops) {
    if (op.type === 'add') additions++;
    else if (op.type === 'del') deletions++;
  }

  const lines = [];
  const rawUnified = [];
  const aPath = beforeMissing ? '/dev/null' : `a/${file}`;
  const bPath = afterMissing ? '/dev/null' : `b/${file}`;

  const headerLines = [`diff --git a/${file} b/${file}`, `--- ${aPath}`, `+++ ${bPath}`];
  for (const h of headerLines) {
    lines.push({ type: 'meta', text: h, oldLine: null, newLine: null });
    rawUnified.push(h);
  }

  // Group into hunks around changed ops
  const changedIndices = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type !== 'context') changedIndices.push(idx);
  }

  if (changedIndices.length > 0) {
    const hunks = [];
    let start = Math.max(0, changedIndices[0] - contextSize);
    let end = Math.min(ops.length - 1, changedIndices[0] + contextSize);

    for (let k = 1; k < changedIndices.length; k++) {
      const nextStart = Math.max(0, changedIndices[k] - contextSize);
      const nextEnd = Math.min(ops.length - 1, changedIndices[k] + contextSize);
      if (nextStart <= end + 1) {
        end = Math.max(end, nextEnd);
      } else {
        hunks.push([start, end]);
        start = nextStart;
        end = nextEnd;
      }
    }
    hunks.push([start, end]);

    for (const [hStart, hEnd] of hunks) {
      let oldStart = 0;
      let oldCount = 0;
      let newStart = 0;
      let newCount = 0;
      let seenOld = false;
      let seenNew = false;

      // Compute starting 1-based line numbers
      let preOld = 0;
      let preNew = 0;
      for (let p = 0; p < hStart; p++) {
        if (ops[p].type !== 'add') preOld++;
        if (ops[p].type !== 'del') preNew++;
      }

      const hunkBody = [];
      for (let idx = hStart; idx <= hEnd; idx++) {
        const op = ops[idx];
        if (op.type === 'context') {
          if (!seenOld) {
            oldStart = op.oldIdx + 1;
            seenOld = true;
          }
          if (!seenNew) {
            newStart = op.newIdx + 1;
            seenNew = true;
          }
          oldCount++;
          newCount++;
          hunkBody.push({
            type: 'context',
            text: ` ${op.text}`,
            oldLine: op.oldIdx + 1,
            newLine: op.newIdx + 1,
          });
        } else if (op.type === 'del') {
          if (!seenOld) {
            oldStart = op.oldIdx + 1;
            seenOld = true;
          }
          oldCount++;
          hunkBody.push({
            type: 'del',
            text: `-${op.text}`,
            oldLine: op.oldIdx + 1,
            newLine: null,
          });
        } else if (op.type === 'add') {
          if (!seenNew) {
            newStart = op.newIdx + 1;
            seenNew = true;
          }
          newCount++;
          hunkBody.push({
            type: 'add',
            text: `+${op.text}`,
            oldLine: null,
            newLine: op.newIdx + 1,
          });
        }
      }

      if (!seenOld) oldStart = preOld;
      if (!seenNew) newStart = preNew;

      const hunkHeader = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
      lines.push({ type: 'hunk', text: hunkHeader, oldLine: null, newLine: null });
      rawUnified.push(hunkHeader);
      for (const hb of hunkBody) {
        lines.push(hb);
        rawUnified.push(hb.text);
      }
    }
  }

  return {
    file,
    path: file,
    status,
    before: before ?? null,
    after: after ?? null,
    additions,
    deletions,
    lines,
    unified: rawUnified.join('\n'),
  };
}

// ---------- Line-level 3-Way Merge ----------

function extractEditsFromBase(baseLines, targetLines) {
  const ops = computeLineOps(baseLines, targetLines);
  const edits = [];
  let basePos = 0;
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === 'context') {
      basePos++;
      i++;
      continue;
    }
    const start = basePos;
    const replacement = [];
    while (i < ops.length && ops[i].type !== 'context') {
      if (ops[i].type === 'del') {
        basePos++;
      } else if (ops[i].type === 'add') {
        replacement.push(ops[i].text);
      }
      i++;
    }
    edits.push({ start, end: basePos, lines: replacement });
  }
  return edits;
}

function linesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function applyEditsToSpan(baseLines, edits, spanStart, spanEnd) {
  const out = [];
  let cursor = spanStart;
  for (const e of edits) {
    if (e.start > cursor) {
      out.push(...baseLines.slice(cursor, e.start));
    }
    out.push(...e.lines);
    cursor = e.end;
  }
  if (cursor < spanEnd) {
    out.push(...baseLines.slice(cursor, spanEnd));
  }
  return out;
}

function mergeFileContent(baseText, oursText, theirsText, oursLabel, theirsLabel) {
  const bMissing = baseText === null || baseText === undefined;
  const oMissing = oursText === null || oursText === undefined;
  const tMissing = theirsText === null || theirsText === undefined;

  if (oursText === theirsText) {
    return { content: oursText ?? null, hasConflict: false };
  }
  if (oursText === baseText) {
    return { content: theirsText ?? null, hasConflict: false };
  }
  if (theirsText === baseText) {
    return { content: oursText ?? null, hasConflict: false };
  }

  // Add/Add or Modify/Delete conflicts
  if (bMissing || oMissing || tMissing) {
    const oursPart = oMissing ? [] : splitLines(oursText);
    const theirsPart = tMissing ? [] : splitLines(theirsText);
    const merged = [
      `<<<<<<< ${oursLabel}`,
      ...oursPart,
      '=======',
      ...theirsPart,
      `>>>>>>> ${theirsLabel}`,
    ];
    return { content: joinLines(merged), hasConflict: true };
  }

  const baseLines = splitLines(baseText);
  const oursLines = splitLines(oursText);
  const theirsLines = splitLines(theirsText);

  const oursEdits = extractEditsFromBase(baseLines, oursLines);
  const theirsEdits = extractEditsFromBase(baseLines, theirsLines);

  const outLines = [];
  let hasConflict = false;
  let baseCursor = 0;
  let oi = 0;
  let ti = 0;

  while (oi < oursEdits.length || ti < theirsEdits.length) {
    const oe = oi < oursEdits.length ? oursEdits[oi] : null;
    const te = ti < theirsEdits.length ? theirsEdits[ti] : null;

    if (oe && (!te || oe.end < te.start || (oe.end === te.start && oe.start < te.start))) {
      // Purely ours edit
      if (oe.start > baseCursor) {
        outLines.push(...baseLines.slice(baseCursor, oe.start));
      }
      outLines.push(...oe.lines);
      baseCursor = oe.end;
      oi++;
      continue;
    }

    if (te && (!oe || te.end < oe.start || (te.end === oe.start && te.start < oe.start))) {
      // Purely theirs edit
      if (te.start > baseCursor) {
        outLines.push(...baseLines.slice(baseCursor, te.start));
      }
      outLines.push(...te.lines);
      baseCursor = te.end;
      ti++;
      continue;
    }

    // Overlapping or adjacent-same-point edits: collect full overlapping cluster
    let clusterStart = Math.min(oe.start, te.start);
    let clusterEnd = Math.max(oe.end, te.end);
    const clusterOurs = [];
    const clusterTheirs = [];

    let expanded = true;
    while (expanded) {
      expanded = false;
      while (oi < oursEdits.length && oursEdits[oi].start <= clusterEnd) {
        const cur = oursEdits[oi++];
        clusterOurs.push(cur);
        if (cur.end > clusterEnd) {
          clusterEnd = cur.end;
          expanded = true;
        }
      }
      while (ti < theirsEdits.length && theirsEdits[ti].start <= clusterEnd) {
        const cur = theirsEdits[ti++];
        clusterTheirs.push(cur);
        if (cur.end > clusterEnd) {
          clusterEnd = cur.end;
          expanded = true;
        }
      }
    }

    if (clusterStart > baseCursor) {
      outLines.push(...baseLines.slice(baseCursor, clusterStart));
    }

    const oursSpan = applyEditsToSpan(baseLines, clusterOurs, clusterStart, clusterEnd);
    const theirsSpan = applyEditsToSpan(baseLines, clusterTheirs, clusterStart, clusterEnd);

    if (linesEqual(oursSpan, theirsSpan)) {
      outLines.push(...oursSpan);
    } else {
      hasConflict = true;
      outLines.push(`<<<<<<< ${oursLabel}`);
      outLines.push(...oursSpan);
      outLines.push('=======');
      outLines.push(...theirsSpan);
      outLines.push(`>>>>>>> ${theirsLabel}`);
    }
    baseCursor = clusterEnd;
  }

  if (baseCursor < baseLines.length) {
    outLines.push(...baseLines.slice(baseCursor));
  }

  return { content: joinLines(outLines), hasConflict };
}

function resolveBothInMarkers(content) {
  const lines = splitLines(content);
  const out = [];
  let state = 'normal';
  let foundMarker = false;

  for (const line of lines) {
    if (state === 'normal' && line.startsWith('<<<<<<< ')) {
      state = 'ours';
      foundMarker = true;
    } else if (state === 'ours' && line === '=======') {
      state = 'theirs';
    } else if (state === 'theirs' && line.startsWith('>>>>>>> ')) {
      state = 'normal';
    } else {
      out.push(line);
    }
  }
  return foundMarker ? joinLines(out) : null;
}

// ---------- Command Tokenizer ----------

function splitChainedCommands(input) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        cur += input[++i];
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '&' && input[i + 1] === '&') {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      i++;
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function tokenizeCommand(cmdStr) {
  const tokens = [];
  let cur = '';
  let quote = null;
  let hasToken = false;

  for (let i = 0; i < cmdStr.length; i++) {
    const ch = cmdStr[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < cmdStr.length) {
        const next = cmdStr[++i];
        if (next === 'n') cur += '\n';
        else if (next === 't') cur += '\t';
        else cur += next;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      hasToken = true;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(cur);
        cur = '';
        hasToken = false;
      }
    } else if (ch === '>') {
      if (hasToken) {
        tokens.push(cur);
        cur = '';
        hasToken = false;
      }
      if (cmdStr[i + 1] === '>') {
        tokens.push('>>');
        i++;
      } else {
        tokens.push('>');
      }
    } else {
      cur += ch;
      hasToken = true;
    }
  }
  if (hasToken) tokens.push(cur);
  return tokens;
}

// ---------- GitRepository Class ----------

const GIT_SUBCOMMANDS = [
  'init',
  'status',
  'add',
  'restore',
  'rm',
  'commit',
  'diff',
  'show',
  'log',
  'reflog',
  'branch',
  'checkout',
  'switch',
  'merge',
  'rebase',
  'cherry-pick',
  'reset',
  'revert',
  'stash',
  'tag',
  'remote',
  'fetch',
  'pull',
  'push',
];

const SHELL_COMMANDS = ['git', 'ls', 'cat', 'touch', 'rm', 'echo', 'pwd', 'clear', 'help'];

export class GitRepository {
  constructor(options = {}) {
    this.initialized = options.initialized ?? true;
    this.cwd = options.cwd || '~/project';
    this.workingTree = deepClone(options.workingTree || {});
    this.index = deepClone(options.index || {});
    this.commits = deepClone(options.commits || {});
    this.branches = deepClone(options.branches || {});
    this.tags = deepClone(options.tags || {});
    this.HEAD = deepClone(options.HEAD || { type: 'branch', ref: 'main' });
    this.stashes = deepClone(options.stashes || []);
    this.reflog = deepClone(options.reflog || []);

    // Simulated remote repository (`origin`)
    this.remoteCommits = deepClone(options.remoteCommits || {});
    this.remoteRefs = deepClone(options.remoteRefs || {});
    this.remoteBranches = deepClone(options.remoteBranches || {});

    this.conflicts = deepClone(options.conflicts || {});
    this.mergeState = deepClone(options.mergeState || null);
    this.rebaseState = deepClone(options.rebaseState || null);
    this.ORIG_HEAD = options.ORIG_HEAD || null;

    this._seq = options._seq || 1;
    this._lastTimestamp = options._lastTimestamp || Date.now() - 1000;
  }

  clone() {
    return new GitRepository({
      initialized: this.initialized,
      cwd: this.cwd,
      workingTree: this.workingTree,
      index: this.index,
      commits: this.commits,
      branches: this.branches,
      tags: this.tags,
      HEAD: this.HEAD,
      stashes: this.stashes,
      reflog: this.reflog,
      remoteCommits: this.remoteCommits,
      remoteRefs: this.remoteRefs,
      remoteBranches: this.remoteBranches,
      conflicts: this.conflicts,
      mergeState: this.mergeState,
      rebaseState: this.rebaseState,
      ORIG_HEAD: this.ORIG_HEAD,
      _seq: this._seq,
      _lastTimestamp: this._lastTimestamp,
    });
  }

  _nextTimestamp(explicitTs = null) {
    if (typeof explicitTs === 'number' && Number.isFinite(explicitTs)) {
      if (explicitTs > this._lastTimestamp) this._lastTimestamp = explicitTs;
      return explicitTs;
    }
    const now = Date.now();
    this._lastTimestamp = now > this._lastTimestamp ? now : this._lastTimestamp + 1;
    return this._lastTimestamp;
  }

  _createCommitObj({ message, parents = [], tree = {}, author = DEFAULT_AUTHOR, timestamp = null }) {
    const ts = this._nextTimestamp(timestamp);
    const cleanTree = {};
    for (const key of Object.keys(tree).sort()) {
      if (tree[key] !== null && tree[key] !== undefined) {
        cleanTree[key] = String(tree[key]);
      }
    }
    const seed = JSON.stringify({
      seq: this._seq++,
      parents,
      message,
      author,
      ts,
      tree: cleanTree,
    });
    const hash = computeHexHash(seed);
    return {
      hash,
      shortHash: hash.slice(0, 7),
      message: String(message || ''),
      parents: parents.filter(Boolean),
      tree: cleanTree,
      author,
      timestamp: ts,
    };
  }

  _pushReflog(hash, action, message) {
    if (!hash) return;
    this.reflog.unshift({
      hash,
      shortHash: hash.slice(0, 7),
      action,
      message,
      timestamp: this._nextTimestamp(),
    });
  }

  /**
   * Programmatic helper for missions & tests: create a commit directly on the remote server (`origin`).
   */
  addRemoteCommit(branchName, { message, files = {}, deleteFiles = [], author = 'Teammate <alice@git-lab.local>', timestamp = null }) {
    const parentHash = this.remoteRefs[branchName] || null;
    const parentCommit = parentHash
      ? this.remoteCommits[parentHash] || this.commits[parentHash]
      : null;
    const tree = parentCommit ? deepClone(parentCommit.tree) : {};
    for (const [f, content] of Object.entries(files)) {
      tree[normalizeFilename(f)] = String(content);
    }
    for (const f of deleteFiles) {
      delete tree[normalizeFilename(f)];
    }
    const commit = this._createCommitObj({
      message,
      parents: parentHash ? [parentHash] : [],
      tree,
      author,
      timestamp,
    });
    this.remoteCommits[commit.hash] = commit;
    this.remoteRefs[branchName] = commit.hash;
    return commit;
  }

  /**
   * Programmatic helper for missions: sync local branch to origin (initial clone state).
   */
  syncRemoteFromLocal(branchName = 'main') {
    const tip = this.branches[branchName];
    if (!tip) return;
    this._copyReachableCommits(this.commits, this.remoteCommits, tip);
    this.remoteRefs[branchName] = tip;
    this.remoteBranches[`origin/${branchName}`] = tip;
  }

  // ---------- Graph Traversal Helpers (All Cycle-Guarded) ----------

  _getCommit(hash, includeRemote = false) {
    if (!hash) return null;
    if (this.commits[hash]) return this.commits[hash];
    if (includeRemote && this.remoteCommits[hash]) return this.remoteCommits[hash];
    return null;
  }

  _collectReachable(startHashes, includeRemote = false) {
    const visited = new Set();
    const queue = [];
    for (const h of startHashes) {
      if (h && !visited.has(h) && this._getCommit(h, includeRemote)) {
        visited.add(h);
        queue.push(h);
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift();
      const commit = this._getCommit(cur, includeRemote);
      if (!commit || !Array.isArray(commit.parents)) continue;
      for (const p of commit.parents) {
        if (p && !visited.has(p) && this._getCommit(p, includeRemote)) {
          visited.add(p);
          queue.push(p);
        }
      }
    }
    return visited;
  }

  _copyReachableCommits(fromStore, toStore, startHash) {
    const visited = new Set();
    const queue = [];
    if (startHash && fromStore[startHash]) {
      visited.add(startHash);
      queue.push(startHash);
    }
    let copied = 0;
    while (queue.length > 0) {
      const hash = queue.shift();
      const commit = fromStore[hash];
      if (!commit) continue;
      if (!toStore[hash]) {
        toStore[hash] = deepClone(commit);
        copied++;
      }
      for (const p of commit.parents || []) {
        if (p && !visited.has(p) && fromStore[p]) {
          visited.add(p);
          queue.push(p);
        }
      }
    }
    return copied;
  }

  isAncestor(ancestorHash, descendantHash, includeRemote = false) {
    if (!ancestorHash || !descendantHash) return false;
    if (ancestorHash === descendantHash) return true;
    const visited = new Set([descendantHash]);
    const queue = [descendantHash];
    while (queue.length > 0) {
      const cur = queue.shift();
      const commit = this._getCommit(cur, includeRemote);
      if (!commit || !Array.isArray(commit.parents)) continue;
      for (const p of commit.parents) {
        if (p === ancestorHash) return true;
        if (p && !visited.has(p)) {
          visited.add(p);
          queue.push(p);
        }
      }
    }
    return false;
  }

  findLCA(hashA, hashB) {
    if (!hashA || !hashB) return null;
    if (hashA === hashB) return hashA;

    // BFS from hashA recording shortest distance to every ancestor
    const distA = new Map([[hashA, 0]]);
    const qA = [hashA];
    while (qA.length > 0) {
      const cur = qA.shift();
      const d = distA.get(cur);
      const commit = this._getCommit(cur);
      if (!commit) continue;
      for (const p of commit.parents || []) {
        if (p && !distA.has(p)) {
          distA.set(p, d + 1);
          qA.push(p);
        }
      }
    }

    // BFS from hashB looking for common ancestors
    const distB = new Map([[hashB, 0]]);
    const qB = [hashB];
    const common = [];
    while (qB.length > 0) {
      const cur = qB.shift();
      const d = distB.get(cur);
      if (distA.has(cur)) {
        common.push({ hash: cur, score: distA.get(cur) + d, depthB: d });
      }
      const commit = this._getCommit(cur);
      if (!commit) continue;
      for (const p of commit.parents || []) {
        if (p && !distB.has(p)) {
          distB.set(p, d + 1);
          qB.push(p);
        }
      }
    }

    if (common.length === 0) return null;

    // Filter out ancestors of other common ancestors (find maximal / lowest common ancestor)
    common.sort((a, b) => a.score - b.score || a.depthB - b.depthB);
    return common[0].hash;
  }

  getAheadBehind(localHash, remoteHash) {
    if (!localHash && !remoteHash) return { ahead: 0, behind: 0 };
    if (!remoteHash) return { ahead: this._collectReachable([localHash]).size, behind: 0 };
    if (!localHash) return { ahead: 0, behind: this._collectReachable([remoteHash]).size };
    if (localHash === remoteHash) return { ahead: 0, behind: 0 };

    const localSet = this._collectReachable([localHash]);
    const remoteSet = this._collectReachable([remoteHash]);

    let ahead = 0;
    for (const h of localSet) {
      if (!remoteSet.has(h)) ahead++;
    }
    let behind = 0;
    for (const h of remoteSet) {
      if (!localSet.has(h)) behind++;
    }
    return { ahead, behind };
  }

  _getCommitsToReplay(excludeHash, includeHash) {
    // Returns non-merge commits reachable from includeHash but not excludeHash, oldest-first
    const excluded = excludeHash ? this._collectReachable([excludeHash]) : new Set();
    const visited = new Set();
    const collected = [];

    const walk = (hash) => {
      if (!hash || visited.has(hash) || excluded.has(hash)) return;
      visited.add(hash);
      const commit = this._getCommit(hash);
      if (!commit) return;
      if (commit.parents.length > 0) {
        walk(commit.parents[0]);
      }
      if (commit.parents.length <= 1) {
        collected.push(hash);
      }
    };
    walk(includeHash);
    return collected;
  }

  // ---------- Revision & State Introspection ----------

  getHeadHash() {
    if (!this.initialized) return null;
    if (this.HEAD.type === 'detached') return this.HEAD.hash || null;
    if (this.HEAD.type === 'branch') return this.branches[this.HEAD.ref] || null;
    return null;
  }

  _getHeadTree() {
    const h = this.getHeadHash();
    return h && this.commits[h] ? this.commits[h].tree : {};
  }

  resolveRev(rev) {
    if (!rev || typeof rev !== 'string') return null;
    const raw = rev.trim();
    if (!raw) return null;

    // Handle reflog syntax HEAD@{n}
    const reflogMatch = raw.match(/^HEAD@\{(\d+)\}(.*)$/);
    if (reflogMatch) {
      const idx = Number(reflogMatch[1]);
      const rest = reflogMatch[2] || '';
      if (idx >= 0 && idx < this.reflog.length) {
        return this._applyRevModifiers(this.reflog[idx].hash, rest);
      }
      return null;
    }

    // Split base ref and ~ / ^ suffix chain
    const splitMatch = raw.match(/^([^~^]+)([~^].*)$/);
    const basePart = splitMatch ? splitMatch[1] : raw;
    const modPart = splitMatch ? splitMatch[2] : '';

    let baseHash = null;
    if (basePart === 'HEAD' || basePart === '@') {
      baseHash = this.getHeadHash();
    } else if (basePart === 'MERGE_HEAD') {
      baseHash = this.mergeState?.sourceHash || null;
    } else if (basePart === 'ORIG_HEAD') {
      baseHash = this.ORIG_HEAD || null;
    } else if (Object.prototype.hasOwnProperty.call(this.branches, basePart)) {
      baseHash = this.branches[basePart];
    } else if (Object.prototype.hasOwnProperty.call(this.remoteBranches, basePart)) {
      baseHash = this.remoteBranches[basePart];
    } else if (Object.prototype.hasOwnProperty.call(this.tags, basePart)) {
      baseHash = this.tags[basePart];
    } else if (this.commits[basePart]) {
      baseHash = basePart;
    } else if (this.remoteCommits[basePart]) {
      baseHash = basePart;
    } else if (/^[0-9a-f]{4,40}$/i.test(basePart)) {
      const lower = basePart.toLowerCase();
      const localMatches = Object.keys(this.commits).filter((h) => h.startsWith(lower));
      if (localMatches.length === 1) {
        baseHash = localMatches[0];
      } else if (localMatches.length === 0) {
        const remoteMatches = Object.keys(this.remoteCommits).filter((h) => h.startsWith(lower));
        if (remoteMatches.length === 1) baseHash = remoteMatches[0];
      }
    }

    if (!baseHash) return null;
    return this._applyRevModifiers(baseHash, modPart);
  }

  _applyRevModifiers(startHash, modStr) {
    let cur = startHash;
    let i = 0;
    const steps = new Set();
    while (i < modStr.length && cur) {
      const op = modStr[i++];
      let numStr = '';
      while (i < modStr.length && /\d/.test(modStr[i])) {
        numStr += modStr[i++];
      }
      const n = numStr ? Number(numStr) : 1;

      if (op === '~') {
        for (let k = 0; k < n && cur; k++) {
          const stepKey = `${cur}:~:${i}:${k}`;
          if (steps.has(stepKey)) return null;
          steps.add(stepKey);
          const commit = this._getCommit(cur, true);
          cur = commit && commit.parents.length > 0 ? commit.parents[0] : null;
        }
      } else if (op === '^') {
        if (n === 0) continue;
        const commit = this._getCommit(cur, true);
        cur = commit && commit.parents.length >= n ? commit.parents[n - 1] : null;
      } else {
        return null;
      }
    }
    return cur;
  }

  getStatus() {
    const branch = this.HEAD.type === 'branch' ? this.HEAD.ref : null;
    const detachedHash = this.HEAD.type === 'detached' ? this.HEAD.hash : null;
    const headTree = this._getHeadTree();

    const staged = [];
    const unstaged = [];
    const untracked = [];
    const conflicted = [];

    const allFiles = new Set([
      ...Object.keys(headTree),
      ...Object.keys(this.index),
      ...Object.keys(this.workingTree),
      ...Object.keys(this.conflicts),
    ]);

    const sortedFiles = [...allFiles].sort();
    for (const file of sortedFiles) {
      const conflict = this.conflicts[file];
      if (conflict) {
        conflicted.push(file);
        continue;
      }

      const inHead = Object.prototype.hasOwnProperty.call(headTree, file);
      const inIndex = Object.prototype.hasOwnProperty.call(this.index, file);
      const inWork = Object.prototype.hasOwnProperty.call(this.workingTree, file);

      // Compare HEAD vs Index -> staged
      if (!inHead && inIndex) {
        staged.push({ file, path: file, status: 'A' });
      } else if (inHead && !inIndex) {
        staged.push({ file, path: file, status: 'D' });
      } else if (inHead && inIndex && headTree[file] !== this.index[file]) {
        staged.push({ file, path: file, status: 'M' });
      }

      // Compare Index vs WorkingTree -> unstaged / untracked
      if (!inIndex && inWork) {
        untracked.push(file);
      } else if (inIndex && !inWork) {
        unstaged.push({ file, path: file, status: 'D' });
      } else if (inIndex && inWork && this.index[file] !== this.workingTree[file]) {
        unstaged.push({ file, path: file, status: 'M' });
      }
    }

    let ahead = 0;
    let behind = 0;
    if (branch) {
      const localTip = this.branches[branch] || null;
      const remoteTip = this.remoteBranches[`origin/${branch}`] || null;
      if (localTip && remoteTip) {
        const ab = this.getAheadBehind(localTip, remoteTip);
        ahead = ab.ahead;
        behind = ab.behind;
      }
    }

    return {
      branch,
      detachedHash,
      staged,
      unstaged,
      untracked,
      conflicted,
      ahead,
      behind,
    };
  }

  getPromptInfo() {
    const st = this.getStatus();
    const detached = this.HEAD.type === 'detached';
    const branch = detached
      ? (this.HEAD.hash ? this.HEAD.hash.slice(0, 7) : 'HEAD')
      : this.HEAD.ref;
    return {
      initialized: this.initialized,
      branch,
      detached,
      headHash: this.getHeadHash(),
      dirty: st.unstaged.length > 0 || st.untracked.length > 0 || st.conflicted.length > 0,
      staged: st.staged.length > 0,
      conflicted: st.conflicted.length > 0,
      merging: Boolean(this.mergeState),
      rebasing: Boolean(this.rebaseState),
      ahead: st.ahead,
      behind: st.behind,
    };
  }

  getSnapshot() {
    return {
      initialized: this.initialized,
      cwd: this.cwd,
      workingTree: deepClone(this.workingTree),
      index: deepClone(this.index),
      conflicts: deepClone(this.conflicts),
      commits: deepClone(this.commits),
      branches: deepClone(this.branches),
      remoteBranches: deepClone(this.remoteBranches),
      remoteCommits: deepClone(this.remoteCommits),
      remoteRefs: deepClone(this.remoteRefs),
      tags: deepClone(this.tags),
      HEAD: deepClone(this.HEAD),
      stashes: deepClone(this.stashes),
      reflog: deepClone(this.reflog),
      mergeState: deepClone(this.mergeState),
      rebaseState: deepClone(this.rebaseState),
      status: this.getStatus(),
    };
  }

  // ---------- Direct File & Conflict APIs for Workbench UI ----------

  writeFile(filename, content) {
    const f = normalizeFilename(filename);
    if (!f) return false;
    const text = String(content ?? '');
    this.workingTree[f] = text;

    if (this.conflicts[f]) {
      this.conflicts[f].resolved = !CONFLICT_MARKER_RE.test(text);
    }
    return true;
  }

  deleteFile(filename) {
    const f = normalizeFilename(filename);
    if (!f) return false;
    const existed = Object.prototype.hasOwnProperty.call(this.workingTree, f);
    delete this.workingTree[f];
    if (this.conflicts[f]) {
      this.conflicts[f].resolved = true;
    }
    return existed;
  }

  resolveConflict(filename, strategyOrContent) {
    const f = normalizeFilename(filename);
    const conflict = this.conflicts[f];
    if (!conflict) {
      return { ok: false, error: `文件 ${f} 当前不存在合并冲突` };
    }

    let resolvedText;
    if (strategyOrContent === 'ours') {
      resolvedText = conflict.ours;
    } else if (strategyOrContent === 'theirs') {
      resolvedText = conflict.theirs;
    } else if (strategyOrContent === 'both') {
      const current = this.workingTree[f] || '';
      const fromMarkers = resolveBothInMarkers(current);
      if (fromMarkers !== null) {
        resolvedText = fromMarkers;
      } else {
        const parts = [conflict.ours, conflict.theirs].filter((p) => p !== null && p !== undefined && p !== '');
        resolvedText = parts.join(parts.length > 1 && !parts[0].endsWith('\n') ? '\n' : '');
      }
    } else {
      resolvedText = String(strategyOrContent ?? '');
    }

    if (resolvedText === null || resolvedText === undefined) {
      delete this.workingTree[f];
      conflict.resolved = true;
    } else {
      this.workingTree[f] = resolvedText;
      conflict.resolved = !CONFLICT_MARKER_RE.test(resolvedText);
    }

    return { ok: true, file: f, resolved: conflict.resolved, content: this.workingTree[f] ?? null };
  }

  getDiff(file, { staged = false } = {}) {
    const f = normalizeFilename(file);
    if (staged) {
      const headTree = this._getHeadTree();
      const before = Object.prototype.hasOwnProperty.call(headTree, f) ? headTree[f] : null;
      const after = Object.prototype.hasOwnProperty.call(this.index, f) ? this.index[f] : null;
      return { ...buildUnifiedDiff(f, before, after), staged: true };
    }
    const before = Object.prototype.hasOwnProperty.call(this.index, f) ? this.index[f] : null;
    const after = Object.prototype.hasOwnProperty.call(this.workingTree, f) ? this.workingTree[f] : null;
    return { ...buildUnifiedDiff(f, before, after), staged: false };
  }

  getCommitDiff(hashOrRev) {
    const hash = this.resolveRev(hashOrRev) || hashOrRev;
    const commit = this._getCommit(hash, true);
    if (!commit) return null;

    const parentHash = commit.parents.length > 0 ? commit.parents[0] : null;
    const parentCommit = parentHash ? this._getCommit(parentHash, true) : null;
    const parentTree = parentCommit ? parentCommit.tree : {};
    const curTree = commit.tree || {};

    const allFiles = [...new Set([...Object.keys(parentTree), ...Object.keys(curTree)])].sort();
    const files = [];
    let totalAdd = 0;
    let totalDel = 0;

    for (const f of allFiles) {
      const before = Object.prototype.hasOwnProperty.call(parentTree, f) ? parentTree[f] : null;
      const after = Object.prototype.hasOwnProperty.call(curTree, f) ? curTree[f] : null;
      if (before === after) continue;
      const diff = buildUnifiedDiff(f, before, after);
      totalAdd += diff.additions;
      totalDel += diff.deletions;
      files.push({
        ...diff,
        status: diff.status === 'A' ? 'added' : diff.status === 'D' ? 'deleted' : 'modified',
      });
    }

    return {
      commit: deepClone(commit),
      hash: commit.hash,
      shortHash: commit.shortHash,
      message: commit.message,
      author: commit.author,
      timestamp: commit.timestamp,
      parents: [...commit.parents],
      files,
      stats: {
        filesChanged: files.length,
        additions: totalAdd,
        deletions: totalDel,
      },
    };
  }

  // ---------- Tab Autocomplete ----------

  getCompletions(partialInput = '') {
    const raw = String(partialInput ?? '');
    const endsWithSpace = /\s$/.test(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      return ['git status', 'git log --oneline', 'git branch', 'git diff', 'ls', 'help'];
    }

    const tokens = trimmed.split(/\s+/);
    const current = endsWithSpace ? '' : tokens[tokens.length - 1];
    const prevTokens = endsWithSpace ? tokens : tokens.slice(0, -1);

    const filterPrefix = (list) => {
      const lower = current.toLowerCase();
      return [...new Set(list)].filter((item) => item.toLowerCase().startsWith(lower));
    };

    if (prevTokens.length === 0) {
      return filterPrefix(SHELL_COMMANDS);
    }

    const cmd = prevTokens[0];
    if (cmd === 'cat' || cmd === 'rm' || cmd === 'touch') {
      return filterPrefix(Object.keys(this.workingTree).sort());
    }

    if (cmd !== 'git') return [];

    if (prevTokens.length === 1) {
      return filterPrefix(GIT_SUBCOMMANDS);
    }

    const sub = prevTokens[1];
    const allFiles = [
      ...new Set([
        ...Object.keys(this.workingTree),
        ...Object.keys(this.index),
        ...Object.keys(this.conflicts),
      ]),
    ].sort();
    const localBranches = Object.keys(this.branches).sort();
    const remoteBranches = Object.keys(this.remoteBranches).sort();
    const tags = Object.keys(this.tags).sort();
    const recentHashes = Object.values(this.commits)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 8)
      .map((c) => c.shortHash);

    if (current.startsWith('-')) {
      const flagsBySub = {
        status: ['-s', '--short'],
        add: ['-A', '--all', '-u'],
        restore: ['--staged'],
        commit: ['-m', '-a', '--amend', '--no-edit'],
        diff: ['--staged', '--cached', '--stat'],
        log: ['--oneline', '--graph', '--all', '-n'],
        branch: ['-a', '-r', '-v', '-d', '-D', '-m'],
        checkout: ['-b'],
        switch: ['-c', '--detach'],
        merge: ['--no-ff', '--abort', '--continue', '-m'],
        rebase: ['--abort', '--continue', '--skip'],
        'cherry-pick': ['--abort', '--continue'],
        reset: ['--soft', '--mixed', '--hard'],
        revert: ['--abort', '--continue'],
        stash: ['-u', '-m'],
        tag: ['-a', '-d', '-m', '-l'],
        remote: ['-v'],
        pull: ['--rebase'],
        push: ['-u', '--force', '-f'],
      };
      return filterPrefix(flagsBySub[sub] || []);
    }

    switch (sub) {
      case 'add':
        return filterPrefix(['.', '-A', ...allFiles]);
      case 'restore':
      case 'rm':
        return filterPrefix(allFiles);
      case 'diff':
        return filterPrefix(['--staged', ...allFiles, ...localBranches]);
      case 'checkout':
      case 'switch':
      case 'merge':
      case 'rebase':
        return filterPrefix([...localBranches, ...remoteBranches, ...tags]);
      case 'branch':
        return filterPrefix([...localBranches, '-a', '-d', '-D', '-m']);
      case 'cherry-pick':
      case 'revert':
      case 'show':
      case 'reset':
        return filterPrefix(['HEAD', 'HEAD~1', 'HEAD~2', ...localBranches, ...tags, ...recentHashes]);
      case 'stash':
        if (prevTokens.length === 2) return filterPrefix(['push', 'list', 'pop', 'apply', 'drop']);
        return filterPrefix(this.stashes.map((_, i) => `stash@{${i}}`));
      case 'push':
      case 'pull':
      case 'fetch':
        if (prevTokens.length === 2) return filterPrefix(['origin', ...localBranches]);
        return filterPrefix(localBranches);
      case 'tag':
        return filterPrefix(tags);
      default:
        return [];
    }
  }

  // ---------- Command Execution Entry Point ----------

  exec(commandLine) {
    const raw = String(commandLine ?? '').trim();
    if (!raw) {
      return { ok: true, lines: [], changed: false };
    }

    const parts = splitChainedCommands(raw);
    const allLines = [];
    let anyChanged = false;
    let clearFlag = false;

    for (const part of parts) {
      const res = this._execSingle(part);
      if (res.clear) clearFlag = true;
      if (res.changed) anyChanged = true;
      if (Array.isArray(res.lines)) allLines.push(...res.lines);
      if (!res.ok) {
        return { ok: false, lines: allLines, clear: clearFlag, changed: anyChanged };
      }
    }

    return { ok: true, lines: allLines, clear: clearFlag, changed: anyChanged };
  }

  _execSingle(cmdStr) {
    const tokens = tokenizeCommand(cmdStr);
    if (tokens.length === 0) return { ok: true, lines: [], changed: false };

    const cmd = tokens[0];
    const args = tokens.slice(1);

    try {
      switch (cmd) {
        case 'clear':
          return { ok: true, lines: [], clear: true, changed: false };
        case 'pwd':
          return { ok: true, lines: [{ text: this.cwd === '~/project' ? '/home/dev/project' : this.cwd }], changed: false };
        case 'ls':
          return this._cmdLs(args);
        case 'cat':
          return this._cmdCat(args);
        case 'touch':
          return this._cmdTouch(args);
        case 'rm':
          return this._cmdRm(args);
        case 'echo':
          return this._cmdEcho(args);
        case 'help':
          return this._cmdHelp();
        case 'git':
          return this._cmdGit(args);
        default:
          return {
            ok: false,
            lines: [{ text: `bash: ${cmd}: command not found (输入 help 查看可用命令)`, cls: 'error' }],
            changed: false,
          };
      }
    } catch (err) {
      return {
        ok: false,
        lines: [{ text: `fatal: ${err instanceof Error ? err.message : String(err)}`, cls: 'error' }],
        changed: false,
      };
    }
  }

  // ---------- Shell Helper Commands ----------

  _cmdLs(args) {
    const showAll = args.some((a) => a.startsWith('-') && a.includes('a'));
    const longFmt = args.some((a) => a.startsWith('-') && a.includes('l'));
    const files = Object.keys(this.workingTree).sort();
    const items = [];
    if (showAll) {
      items.push('.');
      items.push('..');
      if (this.initialized) items.push('.git/');
    }
    items.push(...files);
    if (items.length === 0) {
      return { ok: true, lines: [{ text: '(空目录)', cls: 'muted' }], changed: false };
    }
    if (longFmt) {
      const lines = items.map((name) => {
        if (name === '.' || name === '..' || name === '.git/') {
          return { text: `drwxr-xr-x  dev  ${name}`, cls: 'info' };
        }
        const size = String(this.workingTree[name]?.length ?? 0).padStart(5, ' ');
        return { text: `-rw-r--r--  dev  ${size}  ${name}` };
      });
      return { ok: true, lines, changed: false };
    }
    return { ok: true, lines: [{ text: items.join('   ') }], changed: false };
  }

  _cmdCat(args) {
    if (args.length === 0) {
      return { ok: false, lines: [{ text: 'cat: 缺少文件名参数', cls: 'error' }], changed: false };
    }
    const lines = [];
    for (const rawFile of args) {
      const f = normalizeFilename(rawFile);
      if (!Object.prototype.hasOwnProperty.call(this.workingTree, f)) {
        return { ok: false, lines: [{ text: `cat: ${rawFile}: No such file or directory`, cls: 'error' }], changed: false };
      }
      const content = this.workingTree[f];
      if (content === '') {
        lines.push({ text: '' });
      } else {
        for (const l of splitLines(content)) {
          lines.push({ text: l, cls: 'code' });
        }
      }
    }
    return { ok: true, lines, changed: false };
  }

  _cmdTouch(args) {
    if (args.length === 0) {
      return { ok: false, lines: [{ text: 'touch: 缺少文件名参数', cls: 'error' }], changed: false };
    }
    let changed = false;
    for (const rawFile of args) {
      const f = normalizeFilename(rawFile);
      if (!f) continue;
      if (!Object.prototype.hasOwnProperty.call(this.workingTree, f)) {
        this.workingTree[f] = '';
        changed = true;
      }
    }
    return { ok: true, lines: [], changed };
  }

  _cmdRm(args) {
    const force = args.includes('-f') || args.includes('-rf');
    const targets = args.filter((a) => !a.startsWith('-'));
    if (targets.length === 0) {
      return { ok: false, lines: [{ text: 'rm: 缺少文件名参数', cls: 'error' }], changed: false };
    }
    let changed = false;
    for (const rawFile of targets) {
      const f = normalizeFilename(rawFile);
      if (!Object.prototype.hasOwnProperty.call(this.workingTree, f)) {
        if (!force) {
          return { ok: false, lines: [{ text: `rm: cannot remove '${rawFile}': No such file or directory`, cls: 'error' }], changed: false };
        }
        continue;
      }
      delete this.workingTree[f];
      changed = true;
    }
    return { ok: true, lines: [], changed };
  }

  _cmdEcho(args) {
    const redirIdx = args.findIndex((a) => a === '>' || a === '>>');
    if (redirIdx === -1) {
      return { ok: true, lines: [{ text: args.join(' ') }], changed: false };
    }
    const mode = args[redirIdx];
    const targetRaw = args[redirIdx + 1];
    if (!targetRaw) {
      return { ok: false, lines: [{ text: 'bash: syntax error near unexpected token `newline`', cls: 'error' }], changed: false };
    }
    const f = normalizeFilename(targetRaw);
    const text = args.slice(0, redirIdx).join(' ') + '\n';
    if (mode === '>>' && Object.prototype.hasOwnProperty.call(this.workingTree, f)) {
      const existing = this.workingTree[f];
      const sep = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
      this.writeFile(f, existing + sep + text);
    } else {
      this.writeFile(f, text);
    }
    return { ok: true, lines: [], changed: true };
  }

  _cmdHelp() {
    const lines = [
      { text: '=== Git 实战 Lab 命令速查 ===', cls: 'accent' },
      { text: '基础三区:  git init | git status [-s] | git add <file|.|-A> | git restore [--staged] <file> | git rm <file>', cls: 'info' },
      { text: '提交历史:  git commit [-a] -m "msg" | git commit --amend -m "msg" | git diff [--staged] | git show <rev>', cls: 'info' },
      { text: '日志救援:  git log [--oneline --graph --all -n N] | git reflog | git reset [--soft|--mixed|--hard] <rev>', cls: 'info' },
      { text: '分支变基:  git branch [-a|-d|-D|-m] | git checkout [-b] <ref> | git switch [-c] <branch>', cls: 'info' },
      { text: '合并移植:  git merge [--no-ff|--abort|--continue] <branch> | git rebase [--abort|--continue] <target>', cls: 'info' },
      { text: '精选回滚:  git cherry-pick <rev> | git revert <rev> | git tag [-a name -m msg]', cls: 'info' },
      { text: '暂存现场:  git stash [push -m "msg" | list | pop | apply | drop]', cls: 'info' },
      { text: '远程协作:  git remote -v | git fetch | git pull [--rebase] | git push [-u] [origin] [branch] [-f]', cls: 'info' },
      { text: 'Shell工具: ls | cat <file> | touch <file> | rm <file> | echo "text" > <file> | echo "text" >> <file> | pwd | clear', cls: 'muted' },
    ];
    return { ok: true, lines, changed: false };
  }

  // ---------- Git Subcommand Router ----------

  _cmdGit(args) {
    if (args.length === 0) {
      return this._cmdHelp();
    }
    const sub = args[0];
    const rest = args.slice(1);

    if (sub === '--version' || sub === '-v') {
      return { ok: true, lines: [{ text: 'git version 2.45.0 (git-lab-engine)' }], changed: false };
    }
    if (sub === 'help' || sub === '--help' || sub === '-h') {
      return this._cmdHelp();
    }
    if (sub === 'init') {
      return this._gitInit(rest);
    }
    if (!this.initialized) {
      return {
        ok: false,
        lines: [{ text: 'fatal: not a git repository (or any of the parent directories): .git', cls: 'error' }],
        changed: false,
      };
    }

    switch (sub) {
      case 'status': return this._gitStatus(rest);
      case 'add': return this._gitAdd(rest);
      case 'restore': return this._gitRestore(rest);
      case 'rm': return this._gitRm(rest);
      case 'commit': return this._gitCommit(rest);
      case 'diff': return this._gitDiff(rest);
      case 'show': return this._gitShow(rest);
      case 'log': return this._gitLog(rest);
      case 'reflog': return this._gitReflog(rest);
      case 'branch': return this._gitBranch(rest);
      case 'checkout': return this._gitCheckout(rest);
      case 'switch': return this._gitSwitch(rest);
      case 'merge': return this._gitMerge(rest);
      case 'rebase': return this._gitRebase(rest);
      case 'cherry-pick': return this._gitCherryPick(rest);
      case 'reset': return this._gitReset(rest);
      case 'revert': return this._gitRevert(rest);
      case 'stash': return this._gitStash(rest);
      case 'tag': return this._gitTag(rest);
      case 'remote': return this._gitRemote(rest);
      case 'fetch': return this._gitFetch(rest);
      case 'pull': return this._gitPull(rest);
      case 'push': return this._gitPush(rest);
      default:
        return {
          ok: false,
          lines: [{ text: `git: '${sub}' is not a git command. See 'help'.`, cls: 'error' }],
          changed: false,
        };
    }
  }

  // ---------- Individual Git Commands ----------

  _gitInit(args) {
    let defaultBranch = 'main';
    const bIdx = args.indexOf('-b');
    if (bIdx !== -1 && args[bIdx + 1]) {
      defaultBranch = args[bIdx + 1];
    }
    if (this.initialized) {
      return {
        ok: true,
        lines: [{ text: `Reinitialized existing Git repository in ${this.cwd}/.git/`, cls: 'muted' }],
        changed: false,
      };
    }
    this.initialized = true;
    this.HEAD = { type: 'branch', ref: defaultBranch };
    this.branches = {};
    this.index = {};
    return {
      ok: true,
      lines: [{ text: `Initialized empty Git repository in ${this.cwd}/.git/ (default branch: ${defaultBranch})`, cls: 'success' }],
      changed: true,
    };
  }

  _gitStatus(args) {
    const shortMode = args.includes('-s') || args.includes('--short');
    const st = this.getStatus();
    const lines = [];

    if (shortMode) {
      const stagedMap = new Map(st.staged.map((s) => [s.file, s.status]));
      const unstagedMap = new Map(st.unstaged.map((u) => [u.file, u.status]));
      const conflictSet = new Set(st.conflicted);
      const untrackedSet = new Set(st.untracked);

      const all = [...new Set([...stagedMap.keys(), ...unstagedMap.keys(), ...conflictSet, ...untrackedSet])].sort();
      for (const f of all) {
        if (conflictSet.has(f)) {
          lines.push({ text: `UU ${f}`, cls: 'error' });
        } else if (untrackedSet.has(f)) {
          lines.push({ text: `?? ${f}`, cls: 'error' });
        } else {
          const x = stagedMap.get(f) || ' ';
          const y = unstagedMap.get(f) || ' ';
          const cls = x !== ' ' && y === ' ' ? 'success' : 'warn';
          lines.push({ text: `${x}${y} ${f}`, cls });
        }
      }
      return { ok: true, lines, changed: false };
    }

    if (st.branch) {
      lines.push({ text: `On branch ${st.branch}`, cls: 'accent' });
      const remoteKey = `origin/${st.branch}`;
      if (this.remoteBranches[remoteKey]) {
        if (st.ahead === 0 && st.behind === 0) {
          lines.push({ text: `Your branch is up to date with '${remoteKey}'.`, cls: 'muted' });
        } else if (st.ahead > 0 && st.behind === 0) {
          lines.push({ text: `Your branch is ahead of '${remoteKey}' by ${st.ahead} commit(s).`, cls: 'info' });
        } else if (st.ahead === 0 && st.behind > 0) {
          lines.push({ text: `Your branch is behind '${remoteKey}' by ${st.behind} commit(s), and can be fast-forwarded.`, cls: 'warn' });
        } else {
          lines.push({ text: `Your branch and '${remoteKey}' have diverged (${st.ahead} ahead, ${st.behind} behind).`, cls: 'warn' });
        }
      }
    } else if (st.detachedHash) {
      lines.push({ text: `HEAD detached at ${st.detachedHash.slice(0, 7)}`, cls: 'warn' });
    }

    if (!this.getHeadHash()) {
      lines.push({ text: '\nNo commits yet', cls: 'muted' });
    }

    if (this.mergeState) {
      if (Object.keys(this.conflicts).length > 0) {
        lines.push({ text: 'You have unmerged paths. (fix conflicts and run "git add" then "git commit")', cls: 'error' });
        lines.push({ text: '  (use "git merge --abort" to abort the merge)', cls: 'muted' });
      } else {
        lines.push({ text: 'All conflicts fixed but you are still merging. (use "git commit" to conclude merge)', cls: 'success' });
      }
    }

    if (this.rebaseState) {
      lines.push({ text: `interactive rebase in progress; onto ${this.rebaseState.ontoHash.slice(0, 7)}`, cls: 'warn' });
      lines.push({ text: '  (fix conflicts and run "git add" then "git rebase --continue", or "git rebase --abort")', cls: 'muted' });
    }

    if (st.conflicted.length > 0) {
      lines.push({ text: '\nUnmerged paths:', cls: 'error' });
      for (const f of st.conflicted) {
        lines.push({ text: `        both modified:   ${f}`, cls: 'error' });
      }
    }

    if (st.staged.length > 0) {
      lines.push({ text: '\nChanges to be committed:', cls: 'success' });
      const labels = { A: 'new file:  ', M: 'modified:  ', D: 'deleted:   ' };
      for (const item of st.staged) {
        lines.push({ text: `        ${labels[item.status] || 'modified:  '} ${item.file}`, cls: 'success' });
      }
    }

    if (st.unstaged.length > 0) {
      lines.push({ text: '\nChanges not staged for commit:', cls: 'warn' });
      const labels = { M: 'modified:  ', D: 'deleted:   ' };
      for (const item of st.unstaged) {
        lines.push({ text: `        ${labels[item.status] || 'modified:  '} ${item.file}`, cls: 'warn' });
      }
    }

    if (st.untracked.length > 0) {
      lines.push({ text: '\nUntracked files:', cls: 'error' });
      for (const f of st.untracked) {
        lines.push({ text: `        ${f}`, cls: 'error' });
      }
    }

    if (
      st.staged.length === 0 &&
      st.unstaged.length === 0 &&
      st.untracked.length === 0 &&
      st.conflicted.length === 0 &&
      !this.mergeState &&
      !this.rebaseState
    ) {
      lines.push({ text: 'nothing to commit, working tree clean', cls: 'muted' });
    }

    return { ok: true, lines, changed: false };
  }

  _gitAdd(args) {
    if (args.length === 0) {
      return { ok: false, lines: [{ text: 'Nothing specified, nothing added. Maybe you wanted to say "git add ."?', cls: 'warn' }], changed: false };
    }

    const stageAll = args.includes('.') || args.includes('-A') || args.includes('--all');
    const stageUpdate = args.includes('-u') || args.includes('--update');
    const lines = [];
    let changed = false;

    const stageFile = (f) => {
      const inWork = Object.prototype.hasOwnProperty.call(this.workingTree, f);
      const inIndex = Object.prototype.hasOwnProperty.call(this.index, f);
      const inConflict = Object.prototype.hasOwnProperty.call(this.conflicts, f);

      if (!inWork && !inIndex && !inConflict) {
        return false;
      }
      if (inWork) {
        if (this.index[f] !== this.workingTree[f]) {
          this.index[f] = this.workingTree[f];
          changed = true;
        }
        if (inConflict) {
          if (CONFLICT_MARKER_RE.test(this.workingTree[f])) {
            lines.push({ text: `warning: '${f}' 中仍包含冲突标记 (<<<<<<< / ======= / >>>>>>>)`, cls: 'warn' });
          }
          delete this.conflicts[f];
          changed = true;
        }
      } else {
        if (inIndex) {
          delete this.index[f];
          changed = true;
        }
        if (inConflict) {
          delete this.conflicts[f];
          changed = true;
        }
      }
      return true;
    };

    if (stageAll) {
      const files = new Set([
        ...Object.keys(this.workingTree),
        ...Object.keys(this.index),
        ...Object.keys(this.conflicts),
      ]);
      for (const f of files) stageFile(f);
      return { ok: true, lines, changed };
    }

    if (stageUpdate) {
      const files = new Set([...Object.keys(this.index), ...Object.keys(this.conflicts)]);
      for (const f of files) stageFile(f);
      return { ok: true, lines, changed };
    }

    const targets = args.filter((a) => !a.startsWith('-'));
    for (const rawFile of targets) {
      const f = normalizeFilename(rawFile);
      if (!stageFile(f)) {
        return {
          ok: false,
          lines: [{ text: `fatal: pathspec '${rawFile}' did not match any files`, cls: 'error' }],
          changed,
        };
      }
    }

    return { ok: true, lines, changed };
  }

  _gitRestore(args) {
    let staged = false;
    let sourceRev = null;
    const targets = [];

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--staged' || a === '-S') staged = true;
      else if (a.startsWith('--source=')) sourceRev = a.slice('--source='.length);
      else if (a === '--source' || a === '-s') sourceRev = args[++i];
      else if (a === '--') continue;
      else if (!a.startsWith('-')) targets.push(a);
    }

    if (targets.length === 0) {
      return { ok: false, lines: [{ text: 'fatal: you must specify path(s) to restore', cls: 'error' }], changed: false };
    }

    let sourceTree;
    if (sourceRev) {
      const h = this.resolveRev(sourceRev);
      if (!h || !this.commits[h]) {
        return { ok: false, lines: [{ text: `fatal: could not resolve ${sourceRev}`, cls: 'error' }], changed: false };
      }
      sourceTree = this.commits[h].tree;
    } else {
      sourceTree = staged ? this._getHeadTree() : this.index;
    }

    let expanded = [];
    if (targets.includes('.')) {
      expanded = [...new Set([...Object.keys(sourceTree), ...Object.keys(staged ? this.index : this.workingTree)])];
    } else {
      expanded = targets.map(normalizeFilename);
    }

    let changed = false;
    for (const f of expanded) {
      const inSource = Object.prototype.hasOwnProperty.call(sourceTree, f);
      const targetMap = staged ? this.index : this.workingTree;
      const inTarget = Object.prototype.hasOwnProperty.call(targetMap, f);

      if (!inSource && !inTarget) {
        return { ok: false, lines: [{ text: `error: pathspec '${f}' did not match any file(s) known to git`, cls: 'error' }], changed };
      }
      if (inSource) {
        if (targetMap[f] !== sourceTree[f]) {
          targetMap[f] = sourceTree[f];
          changed = true;
        }
      } else if (inTarget) {
        delete targetMap[f];
        changed = true;
      }
    }

    return { ok: true, lines: [], changed };
  }

  _gitRm(args) {
    const cached = args.includes('--cached');
    const targets = args.filter((a) => !a.startsWith('-')).map(normalizeFilename);
    if (targets.length === 0) {
      return { ok: false, lines: [{ text: 'usage: git rm [--cached] <file>...', cls: 'error' }], changed: false };
    }

    const lines = [];
    let changed = false;
    for (const f of targets) {
      const inIndex = Object.prototype.hasOwnProperty.call(this.index, f);
      const inWork = Object.prototype.hasOwnProperty.call(this.workingTree, f);
      if (!inIndex && !inWork) {
        return { ok: false, lines: [{ text: `fatal: pathspec '${f}' did not match any files`, cls: 'error' }], changed };
      }
      if (inIndex) {
        delete this.index[f];
        changed = true;
      }
      if (!cached && inWork) {
        delete this.workingTree[f];
        changed = true;
      }
      delete this.conflicts[f];
      lines.push({ text: `rm '${f}'`, cls: 'muted' });
    }
    return { ok: true, lines, changed };
  }

  _gitCommit(args) {
    let message = null;
    let stageAllTracked = false;
    let amend = false;
    let noEdit = false;
    let allowEmpty = false;

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-m' || a === '--message') {
        message = args[++i] ?? '';
      } else if (a.startsWith('-m') && a.length > 2) {
        message = a.slice(2);
      } else if (a === '-a' || a === '--all') {
        stageAllTracked = true;
      } else if (a === '-am' || a === '-ma') {
        stageAllTracked = true;
        message = args[++i] ?? '';
      } else if (a === '--amend') {
        amend = true;
      } else if (a === '--no-edit') {
        noEdit = true;
      } else if (a === '--allow-empty') {
        allowEmpty = true;
      }
    }

    // Block commit if unresolved/unstaged conflicts remain
    const conflictKeys = Object.keys(this.conflicts);
    if (conflictKeys.length > 0) {
      const unresolved = conflictKeys.filter((k) => !this.conflicts[k].resolved);
      if (unresolved.length > 0) {
        return {
          ok: false,
          lines: [
            { text: 'error: Committing is not possible because you have unmerged files.', cls: 'error' },
            { text: `hint: 请先解决冲突文件 (${unresolved.join(', ')})，再运行 git add 与 git commit。`, cls: 'warn' },
          ],
          changed: false,
        };
      }
      return {
        ok: false,
        lines: [
          { text: `error: 冲突文件已解决但尚未暂存 (${conflictKeys.join(', ')})`, cls: 'error' },
          { text: `hint: 请先运行 git add ${conflictKeys.join(' ')} 标记冲突已解决，再提交。`, cls: 'warn' },
        ],
        changed: false,
      };
    }

    if (stageAllTracked) {
      for (const f of Object.keys(this.index)) {
        if (Object.prototype.hasOwnProperty.call(this.workingTree, f)) {
          this.index[f] = this.workingTree[f];
        } else {
          delete this.index[f];
        }
      }
    }

    const headHash = this.getHeadHash();
    const headCommit = headHash ? this.commits[headHash] : null;

    if (amend) {
      if (!headCommit) {
        return { ok: false, lines: [{ text: 'fatal: You have nothing to amend.', cls: 'error' }], changed: false };
      }
      const finalMsg = message !== null ? message : headCommit.message;
      if (!finalMsg.trim()) {
        return { ok: false, lines: [{ text: 'Aborting commit due to empty commit message.', cls: 'error' }], changed: false };
      }
      const newCommit = this._createCommitObj({
        message: finalMsg.trim(),
        parents: [...headCommit.parents],
        tree: deepClone(this.index),
      });
      this.commits[newCommit.hash] = newCommit;
      this._setHeadTarget(newCommit.hash);
      this._pushReflog(newCommit.hash, 'commit (amend)', newCommit.message);
      const branchLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : 'detached HEAD';
      return {
        ok: true,
        lines: [{ text: `[${branchLabel} ${newCommit.shortHash}] ${newCommit.message}`, cls: 'success' }],
        changed: true,
      };
    }

    // Check if concluding a merge / cherry-pick / revert
    if (this.mergeState) {
      const mState = this.mergeState;
      const finalMsg = (message !== null && message.trim() !== '') ? message.trim() : mState.message;
      const parents = mState.kind === 'cherry-pick' || mState.kind === 'revert'
        ? (headHash ? [headHash] : [])
        : [headHash, mState.sourceHash].filter(Boolean);

      const newCommit = this._createCommitObj({
        message: finalMsg,
        parents,
        tree: deepClone(this.index),
      });
      this.commits[newCommit.hash] = newCommit;
      this._setHeadTarget(newCommit.hash);
      this.mergeState = null;

      const reflogAction = mState.kind === 'cherry-pick'
        ? 'cherry-pick'
        : mState.kind === 'revert'
          ? 'revert'
          : 'commit (merge)';
      this._pushReflog(newCommit.hash, reflogAction, newCommit.message);

      const branchLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : 'detached HEAD';
      return {
        ok: true,
        lines: [{ text: `[${branchLabel} ${newCommit.shortHash}] ${newCommit.message}`, cls: 'success' }],
        changed: true,
      };
    }

    // Normal commit
    if (message === null && !noEdit) {
      return {
        ok: false,
        lines: [{ text: 'error: 请使用 -m "<提交信息>" 指定提交说明', cls: 'error' }],
        changed: false,
      };
    }
    const finalMsg = String(message ?? '').trim();
    if (!finalMsg) {
      return { ok: false, lines: [{ text: 'Aborting commit due to empty commit message.', cls: 'error' }], changed: false };
    }

    const st = this.getStatus();
    if (st.staged.length === 0 && !allowEmpty) {
      return {
        ok: false,
        lines: [{ text: 'nothing to commit (use "git add" to stage changes first)', cls: 'warn' }],
        changed: false,
      };
    }

    const newCommit = this._createCommitObj({
      message: finalMsg,
      parents: headHash ? [headHash] : [],
      tree: deepClone(this.index),
    });
    this.commits[newCommit.hash] = newCommit;
    this._setHeadTarget(newCommit.hash);
    this._pushReflog(newCommit.hash, headHash ? 'commit' : 'commit (initial)', newCommit.message);

    const branchLabel = this.HEAD.type === 'branch'
      ? `${this.HEAD.ref}${!headHash ? ' (root-commit)' : ''}`
      : 'detached HEAD';
    const fileCount = st.staged.length;
    return {
      ok: true,
      lines: [
        { text: `[${branchLabel} ${newCommit.shortHash}] ${newCommit.message}`, cls: 'success' },
        { text: ` ${fileCount} file(s) changed`, cls: 'muted' },
      ],
      changed: true,
    };
  }

  _setHeadTarget(hash) {
    if (this.HEAD.type === 'branch') {
      this.branches[this.HEAD.ref] = hash;
    } else {
      this.HEAD = { type: 'detached', hash };
    }
  }

  _gitDiff(args) {
    const staged = args.includes('--staged') || args.includes('--cached');
    const statOnly = args.includes('--stat');
    const positional = args.filter((a) => !a.startsWith('-') && a !== '--');

    let leftTree;
    let rightTree;
    let filterFiles = null;

    if (!staged && positional.length >= 2 && this.resolveRev(positional[0]) && this.resolveRev(positional[1])) {
      leftTree = this._getCommit(this.resolveRev(positional[0]), true)?.tree || {};
      rightTree = this._getCommit(this.resolveRev(positional[1]), true)?.tree || {};
      if (positional.length > 2) filterFiles = positional.slice(2).map(normalizeFilename);
    } else if (!staged && positional.length >= 1 && this.resolveRev(positional[0]) && !Object.prototype.hasOwnProperty.call(this.workingTree, normalizeFilename(positional[0])) && !Object.prototype.hasOwnProperty.call(this.index, normalizeFilename(positional[0]))) {
      leftTree = this._getCommit(this.resolveRev(positional[0]), true)?.tree || {};
      rightTree = this.workingTree;
      if (positional.length > 1) filterFiles = positional.slice(1).map(normalizeFilename);
    } else {
      leftTree = staged ? this._getHeadTree() : this.index;
      rightTree = staged ? this.index : this.workingTree;
      if (positional.length > 0) filterFiles = positional.map(normalizeFilename);
    }

    const allFiles = filterFiles || [...new Set([...Object.keys(leftTree), ...Object.keys(rightTree)])].sort();
    const lines = [];

    for (const f of allFiles) {
      const before = Object.prototype.hasOwnProperty.call(leftTree, f) ? leftTree[f] : null;
      const after = Object.prototype.hasOwnProperty.call(rightTree, f) ? rightTree[f] : null;
      const diff = buildUnifiedDiff(f, before, after);
      if (diff.status === 'unchanged') continue;
      if (statOnly) {
        lines.push({ text: ` ${f} | +${diff.additions} -${diff.deletions}`, cls: 'info' });
      } else {
        for (const dl of diff.lines) {
          const cls = dl.type === 'add'
            ? 'success'
            : dl.type === 'del'
              ? 'error'
              : dl.type === 'hunk'
                ? 'info'
                : dl.type === 'meta'
                  ? 'accent'
                  : 'code';
          lines.push({ text: dl.text, cls });
        }
      }
    }

    return { ok: true, lines, changed: false };
  }

  _gitShow(args) {
    const statOnly = args.includes('--stat');
    const rev = args.find((a) => !a.startsWith('-')) || 'HEAD';
    const diff = this.getCommitDiff(rev);
    if (!diff) {
      return { ok: false, lines: [{ text: `fatal: bad object ${rev}`, cls: 'error' }], changed: false };
    }

    const lines = [
      { text: `commit ${diff.hash}`, cls: 'warn' },
      ...(diff.parents.length > 1 ? [{ text: `Merge: ${diff.parents.map((p) => p.slice(0, 7)).join(' ')}`, cls: 'info' }] : []),
      { text: `Author: ${diff.author}`, cls: 'muted' },
      { text: `Date:   ${new Date(diff.timestamp).toLocaleString()}`, cls: 'muted' },
      { text: '' },
      { text: `    ${diff.message}`, cls: 'accent' },
      { text: '' },
    ];

    for (const fd of diff.files) {
      if (statOnly) {
        lines.push({ text: ` ${fd.file} | +${fd.additions} -${fd.deletions}`, cls: 'info' });
      } else {
        for (const dl of fd.lines) {
          const cls = dl.type === 'add'
            ? 'success'
            : dl.type === 'del'
              ? 'error'
              : dl.type === 'hunk'
                ? 'info'
                : dl.type === 'meta'
                  ? 'accent'
                  : 'code';
          lines.push({ text: dl.text, cls });
        }
      }
    }
    return { ok: true, lines, changed: false };
  }

  _gitLog(args) {
    const oneline = args.includes('--oneline');
    const graph = args.includes('--graph');
    const all = args.includes('--all');
    let limit = 50;
    let targetRev = null;

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-n' && args[i + 1]) {
        limit = Math.max(1, Number(args[++i]) || 50);
      } else if (/^-\d+$/.test(a)) {
        limit = Math.max(1, Number(a.slice(1)));
      } else if (!a.startsWith('-')) {
        targetRev = a;
      }
    }

    const seeds = [];
    if (all) {
      const headH = this.getHeadHash();
      if (headH) seeds.push(headH);
      seeds.push(...Object.values(this.branches));
      seeds.push(...Object.values(this.remoteBranches));
      seeds.push(...Object.values(this.tags));
    } else if (targetRev) {
      const resolved = this.resolveRev(targetRev);
      if (!resolved) {
        return { ok: false, lines: [{ text: `fatal: ambiguous argument '${targetRev}': unknown revision`, cls: 'error' }], changed: false };
      }
      seeds.push(resolved);
    } else {
      const headH = this.getHeadHash();
      if (!headH) {
        return { ok: false, lines: [{ text: 'fatal: your current branch does not have any commits yet', cls: 'error' }], changed: false };
      }
      seeds.push(headH);
    }

    const reachable = this._collectReachable(seeds);
    const commits = [...reachable]
      .map((h) => this.commits[h])
      .filter(Boolean)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);

    // Build decoration lookup
    const decosByHash = new Map();
    const addDeco = (h, label) => {
      if (!h) return;
      if (!decosByHash.has(h)) decosByHash.set(h, []);
      decosByHash.get(h).push(label);
    };

    if (this.HEAD.type === 'branch') {
      const h = this.branches[this.HEAD.ref];
      if (h) addDeco(h, `HEAD -> ${this.HEAD.ref}`);
    } else if (this.HEAD.type === 'detached' && this.HEAD.hash) {
      addDeco(this.HEAD.hash, 'HEAD');
    }
    for (const [b, h] of Object.entries(this.branches)) {
      if (this.HEAD.type === 'branch' && this.HEAD.ref === b) continue;
      addDeco(h, b);
    }
    for (const [rb, h] of Object.entries(this.remoteBranches)) {
      addDeco(h, rb);
    }
    for (const [t, h] of Object.entries(this.tags)) {
      addDeco(h, `tag: ${t}`);
    }

    const lines = [];
    for (let idx = 0; idx < commits.length; idx++) {
      const c = commits[idx];
      const decos = decosByHash.get(c.hash);
      const decoStr = decos && decos.length ? ` (${decos.join(', ')})` : '';
      const prefix = graph ? (c.parents.length > 1 ? '*─╮ ' : '* ') : '';

      if (oneline) {
        lines.push({
          text: `${prefix}${c.shortHash}${decoStr} ${c.message}`,
          cls: decos ? 'accent' : '',
        });
      } else {
        lines.push({ text: `${prefix}commit ${c.hash}${decoStr}`, cls: 'warn' });
        if (c.parents.length > 1) {
          lines.push({ text: `${graph ? '| ' : ''}Merge: ${c.parents.map((p) => p.slice(0, 7)).join(' ')}`, cls: 'info' });
        }
        lines.push({ text: `${graph ? '| ' : ''}Author: ${c.author}`, cls: 'muted' });
        lines.push({ text: `${graph ? '| ' : ''}Date:   ${new Date(c.timestamp).toLocaleString()}`, cls: 'muted' });
        lines.push({ text: `${graph ? '| ' : ''}    ${c.message}` });
        if (idx < commits.length - 1) lines.push({ text: graph ? '|' : '' });
      }
    }

    return { ok: true, lines, changed: false };
  }

  _gitReflog(args) {
    let limit = 30;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-n' && args[i + 1]) limit = Math.max(1, Number(args[++i]) || 30);
      else if (/^-\d+$/.test(args[i])) limit = Math.max(1, Number(args[i].slice(1)));
    }
    if (this.reflog.length === 0) {
      return { ok: true, lines: [{ text: '(暂无 reflog 记录)', cls: 'muted' }], changed: false };
    }
    const lines = this.reflog.slice(0, limit).map((entry, idx) => ({
      text: `${entry.shortHash} HEAD@{${idx}}: ${entry.action}: ${entry.message}`,
      cls: idx === 0 ? 'accent' : '',
    }));
    return { ok: true, lines, changed: false };
  }

  _gitBranch(args) {
    if (args.length === 0 || args.every((a) => a === '-a' || a === '--all' || a === '-r' || a === '-v' || a === '-vv' || a === '--list')) {
      const showAll = args.includes('-a') || args.includes('--all');
      const showRemoteOnly = args.includes('-r');
      const verbose = args.includes('-v') || args.includes('-vv');
      const lines = [];

      if (!showRemoteOnly) {
        const names = Object.keys(this.branches).sort();
        for (const name of names) {
          const isCur = this.HEAD.type === 'branch' && this.HEAD.ref === name;
          const h = this.branches[name];
          const c = this.commits[h];
          const suffix = verbose && c ? ` ${c.shortHash} ${c.message}` : '';
          lines.push({
            text: `${isCur ? '* ' : '  '}${name}${suffix}`,
            cls: isCur ? 'success' : '',
          });
        }
      }
      if (showAll || showRemoteOnly) {
        for (const rb of Object.keys(this.remoteBranches).sort()) {
          const h = this.remoteBranches[rb];
          const c = this.commits[h];
          const suffix = verbose && c ? ` ${c.shortHash} ${c.message}` : '';
          lines.push({
            text: `  ${showAll ? 'remotes/' : ''}${rb}${suffix}`,
            cls: 'error',
          });
        }
      }
      return { ok: true, lines, changed: false };
    }

    // Delete branch: -d or -D
    if (args[0] === '-d' || args[0] === '-D') {
      const force = args[0] === '-D';
      const targets = args.slice(1);
      if (targets.length === 0) {
        return { ok: false, lines: [{ text: 'fatal: branch name required', cls: 'error' }], changed: false };
      }
      const lines = [];
      let changed = false;
      const headHash = this.getHeadHash();
      for (const name of targets) {
        if (!Object.prototype.hasOwnProperty.call(this.branches, name)) {
          return { ok: false, lines: [{ text: `error: branch '${name}' not found.`, cls: 'error' }], changed };
        }
        if (this.HEAD.type === 'branch' && this.HEAD.ref === name) {
          return { ok: false, lines: [{ text: `error: Cannot delete branch '${name}' checked out at '${this.cwd}'`, cls: 'error' }], changed };
        }
        const tip = this.branches[name];
        if (!force && headHash && !this.isAncestor(tip, headHash)) {
          return {
            ok: false,
            lines: [
              { text: `error: The branch '${name}' is not fully merged.`, cls: 'error' },
              { text: `If you are sure you want to delete it, run 'git branch -D ${name}'.`, cls: 'warn' },
            ],
            changed,
          };
        }
        delete this.branches[name];
        changed = true;
        lines.push({ text: `Deleted branch ${name} (was ${tip.slice(0, 7)}).`, cls: 'success' });
      }
      return { ok: true, lines, changed };
    }

    // Rename branch: -m [oldName] newName
    if (args[0] === '-m' || args[0] === '-M') {
      let oldName;
      let newName;
      if (args.length === 2) {
        if (this.HEAD.type !== 'branch') {
          return { ok: false, lines: [{ text: 'fatal: cannot rename detached HEAD', cls: 'error' }], changed: false };
        }
        oldName = this.HEAD.ref;
        newName = args[1];
      } else if (args.length >= 3) {
        oldName = args[1];
        newName = args[2];
      } else {
        return { ok: false, lines: [{ text: 'fatal: new branch name required', cls: 'error' }], changed: false };
      }
      if (!Object.prototype.hasOwnProperty.call(this.branches, oldName)) {
        return { ok: false, lines: [{ text: `error: refname ${oldName} not found`, cls: 'error' }], changed: false };
      }
      if (args[0] === '-m' && Object.prototype.hasOwnProperty.call(this.branches, newName) && oldName !== newName) {
        return { ok: false, lines: [{ text: `fatal: a branch named '${newName}' already exists`, cls: 'error' }], changed: false };
      }
      this.branches[newName] = this.branches[oldName];
      if (oldName !== newName) delete this.branches[oldName];
      if (this.HEAD.type === 'branch' && this.HEAD.ref === oldName) {
        this.HEAD.ref = newName;
      }
      return { ok: true, lines: [{ text: `Renamed branch '${oldName}' to '${newName}'.`, cls: 'success' }], changed: true };
    }

    // Create branch: git branch <name> [<startPoint>]
    const name = args[0];
    const startPoint = args[1] || 'HEAD';
    if (Object.prototype.hasOwnProperty.call(this.branches, name)) {
      return { ok: false, lines: [{ text: `fatal: a branch named '${name}' already exists`, cls: 'error' }], changed: false };
    }
    const targetHash = this.resolveRev(startPoint);
    if (!targetHash) {
      return { ok: false, lines: [{ text: `fatal: not a valid object name: '${startPoint}'`, cls: 'error' }], changed: false };
    }
    this.branches[name] = targetHash;
    return { ok: true, lines: [{ text: `Created branch '${name}' at ${targetHash.slice(0, 7)}`, cls: 'success' }], changed: true };
  }

  _hasBlockingLocalChangesForSwitch(targetTree) {
    const headTree = this._getHeadTree();
    const allFiles = new Set([
      ...Object.keys(headTree),
      ...Object.keys(this.index),
      ...Object.keys(this.workingTree),
      ...Object.keys(targetTree),
    ]);
    const blocked = [];
    for (const f of allFiles) {
      const hVal = headTree[f];
      const iVal = this.index[f];
      const wVal = this.workingTree[f];
      const tVal = targetTree[f];

      const hasLocalMod = iVal !== hVal || wVal !== hVal;
      if (hasLocalMod && tVal !== hVal && tVal !== wVal) {
        blocked.push(f);
      }
    }
    return blocked;
  }

  _switchToTree(targetTree) {
    const headTree = this._getHeadTree();
    // Preserve untracked files that don't collide with targetTree, carry clean modifications on untouched files
    const nextWork = {};
    const nextIndex = deepClone(targetTree);

    // Start from targetTree
    for (const [f, content] of Object.entries(targetTree)) {
      nextWork[f] = content;
    }

    // Preserve untracked files & local edits on files unchanged between headTree and targetTree
    for (const [f, content] of Object.entries(this.workingTree)) {
      const inHead = Object.prototype.hasOwnProperty.call(headTree, f);
      const inTarget = Object.prototype.hasOwnProperty.call(targetTree, f);
      if (!inHead && !inTarget) {
        nextWork[f] = content;
      } else if (inHead && inTarget && headTree[f] === targetTree[f] && content !== headTree[f]) {
        nextWork[f] = content;
      }
    }

    // Preserve staged edits on files unchanged between headTree and targetTree
    for (const [f, content] of Object.entries(this.index)) {
      const inHead = Object.prototype.hasOwnProperty.call(headTree, f);
      const inTarget = Object.prototype.hasOwnProperty.call(targetTree, f);
      if (!inHead && !inTarget) {
        nextIndex[f] = content;
      } else if (inHead && inTarget && headTree[f] === targetTree[f] && content !== headTree[f]) {
        nextIndex[f] = content;
      }
    }

    this.workingTree = nextWork;
    this.index = nextIndex;
  }

  _gitCheckout(args) {
    if (args.length === 0) {
      return { ok: false, lines: [{ text: 'usage: git checkout [-b <new-branch>] <branch|commit>', cls: 'error' }], changed: false };
    }

    // `git checkout -- <file>`
    const sepIdx = args.indexOf('--');
    if (sepIdx !== -1) {
      const files = args.slice(sepIdx + 1);
      return this._gitRestore(files);
    }

    if (Object.keys(this.conflicts).length > 0) {
      return { ok: false, lines: [{ text: 'error: you need to resolve your current index first', cls: 'error' }], changed: false };
    }

    let createBranch = false;
    let target = null;
    let startPoint = null;

    if (args[0] === '-b' || args[0] === '-B') {
      createBranch = true;
      target = args[1];
      startPoint = args[2] || 'HEAD';
      if (!target) {
        return { ok: false, lines: [{ text: 'error: switch `-b` requires a branch name', cls: 'error' }], changed: false };
      }
      if (args[0] === '-b' && Object.prototype.hasOwnProperty.call(this.branches, target)) {
        return { ok: false, lines: [{ text: `fatal: a branch named '${target}' already exists`, cls: 'error' }], changed: false };
      }
      const startHash = this.resolveRev(startPoint);
      if (!startHash) {
        return { ok: false, lines: [{ text: `fatal: '${startPoint}' is not a commit`, cls: 'error' }], changed: false };
      }
      const targetTree = this.commits[startHash]?.tree || {};
      const blocked = this._hasBlockingLocalChangesForSwitch(targetTree);
      if (blocked.length > 0) {
        return {
          ok: false,
          lines: [
            { text: `error: Your local changes to the following files would be overwritten by checkout: ${blocked.join(', ')}`, cls: 'error' },
            { text: 'Please commit your changes or stash them before you switch branches.', cls: 'warn' },
          ],
          changed: false,
        };
      }
      const prevLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : (this.HEAD.hash?.slice(0, 7) || 'HEAD');
      this._switchToTree(targetTree);
      this.branches[target] = startHash;
      this.HEAD = { type: 'branch', ref: target };
      this._pushReflog(startHash, 'checkout', `moving from ${prevLabel} to ${target}`);
      return {
        ok: true,
        lines: [{ text: `Switched to a new branch '${target}'`, cls: 'success' }],
        changed: true,
      };
    }

    target = args[0];

    // Check local branch
    if (Object.prototype.hasOwnProperty.call(this.branches, target)) {
      const targetHash = this.branches[target];
      const targetTree = this.commits[targetHash]?.tree || {};
      const blocked = this._hasBlockingLocalChangesForSwitch(targetTree);
      if (blocked.length > 0) {
        return {
          ok: false,
          lines: [
            { text: `error: Your local changes to the following files would be overwritten by checkout: ${blocked.join(', ')}`, cls: 'error' },
            { text: 'Please commit your changes or stash them before you switch branches.', cls: 'warn' },
          ],
          changed: false,
        };
      }
      const prevLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : (this.HEAD.hash?.slice(0, 7) || 'HEAD');
      this._switchToTree(targetTree);
      this.HEAD = { type: 'branch', ref: target };
      this._pushReflog(targetHash, 'checkout', `moving from ${prevLabel} to ${target}`);
      return {
        ok: true,
        lines: [{ text: `Switched to branch '${target}'`, cls: 'success' }],
        changed: true,
      };
    }

    // DWIM remote tracking branch checkout (`git checkout feature` when `origin/feature` exists)
    if (!target.startsWith('origin/') && Object.prototype.hasOwnProperty.call(this.remoteBranches, `origin/${target}`)) {
      const targetHash = this.remoteBranches[`origin/${target}`];
      const targetTree = this.commits[targetHash]?.tree || {};
      const blocked = this._hasBlockingLocalChangesForSwitch(targetTree);
      if (blocked.length > 0) {
        return {
          ok: false,
          lines: [
            { text: `error: Your local changes would be overwritten by checkout: ${blocked.join(', ')}`, cls: 'error' },
            { text: 'Please commit your changes or stash them before you switch branches.', cls: 'warn' },
          ],
          changed: false,
        };
      }
      const prevLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : (this.HEAD.hash?.slice(0, 7) || 'HEAD');
      this._switchToTree(targetTree);
      this.branches[target] = targetHash;
      this.HEAD = { type: 'branch', ref: target };
      this._pushReflog(targetHash, 'checkout', `moving from ${prevLabel} to ${target}`);
      return {
        ok: true,
        lines: [
          { text: `branch '${target}' set up to track 'origin/${target}'.`, cls: 'info' },
          { text: `Switched to a new branch '${target}'`, cls: 'success' },
        ],
        changed: true,
      };
    }

    // Detached HEAD checkout (tag, commit hash, remote ref, HEAD~N)
    const targetHash = this.resolveRev(target);
    if (targetHash && this.commits[targetHash]) {
      const targetTree = this.commits[targetHash].tree;
      const blocked = this._hasBlockingLocalChangesForSwitch(targetTree);
      if (blocked.length > 0) {
        return {
          ok: false,
          lines: [
            { text: `error: Your local changes would be overwritten by checkout: ${blocked.join(', ')}`, cls: 'error' },
            { text: 'Please commit your changes or stash them before you switch.', cls: 'warn' },
          ],
          changed: false,
        };
      }
      const prevLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : (this.HEAD.hash?.slice(0, 7) || 'HEAD');
      this._switchToTree(targetTree);
      this.HEAD = { type: 'detached', hash: targetHash };
      this._pushReflog(targetHash, 'checkout', `moving from ${prevLabel} to ${target}`);
      return {
        ok: true,
        lines: [
          { text: `Note: switching to '${target}'. You are in 'detached HEAD' state.`, cls: 'warn' },
          { text: `HEAD is now at ${targetHash.slice(0, 7)} ${this.commits[targetHash].message}`, cls: 'info' },
        ],
        changed: true,
      };
    }

    return {
      ok: false,
      lines: [{ text: `error: pathspec '${target}' did not match any file(s) or branch known to git`, cls: 'error' }],
      changed: false,
    };
  }

  _gitSwitch(args) {
    if (args.length === 0) {
      return { ok: false, lines: [{ text: 'fatal: missing branch or commit argument', cls: 'error' }], changed: false };
    }
    if (args[0] === '-c' || args[0] === '-C') {
      return this._gitCheckout([args[0] === '-c' ? '-b' : '-B', ...args.slice(1)]);
    }
    if (args[0] === '--detach' || args[0] === '-d') {
      return this._gitCheckout(args.slice(1));
    }
    const target = args[0];
    if (!Object.prototype.hasOwnProperty.call(this.branches, target) && !Object.prototype.hasOwnProperty.call(this.remoteBranches, `origin/${target}`)) {
      return {
        ok: false,
        lines: [{ text: `fatal: invalid reference: ${target} (use -c to create a new branch, or --detach for a commit)`, cls: 'error' }],
        changed: false,
      };
    }
    return this._gitCheckout([target]);
  }

  _threeWayMergeTrees(baseTree, oursTree, theirsTree, oursLabel, theirsLabel) {
    const allFiles = new Set([
      ...Object.keys(baseTree || {}),
      ...Object.keys(oursTree || {}),
      ...Object.keys(theirsTree || {}),
    ]);

    const mergedTree = {};
    const mergedIndex = {};
    const newConflicts = {};

    for (const f of [...allFiles].sort()) {
      const b = Object.prototype.hasOwnProperty.call(baseTree || {}, f) ? baseTree[f] : null;
      const o = Object.prototype.hasOwnProperty.call(oursTree || {}, f) ? oursTree[f] : null;
      const t = Object.prototype.hasOwnProperty.call(theirsTree || {}, f) ? theirsTree[f] : null;

      const res = mergeFileContent(b, o, t, oursLabel, theirsLabel);
      if (res.hasConflict) {
        mergedTree[f] = res.content;
        if (o !== null) mergedIndex[f] = o;
        newConflicts[f] = {
          base: b,
          ours: o,
          theirs: t,
          oursLabel,
          theirsLabel,
          resolved: false,
        };
      } else if (res.content !== null) {
        mergedTree[f] = res.content;
        mergedIndex[f] = res.content;
      }
    }

    return { mergedTree, mergedIndex, conflicts: newConflicts };
  }

  _gitMerge(args) {
    if (args.includes('--abort')) {
      if (!this.mergeState) {
        return { ok: false, lines: [{ text: 'fatal: There is no merge to abort (MERGE_HEAD missing).', cls: 'error' }], changed: false };
      }
      const headTree = this._getHeadTree();
      this.workingTree = deepClone(headTree);
      this.index = deepClone(headTree);
      this.conflicts = {};
      this.mergeState = null;
      return { ok: true, lines: [{ text: 'Merge aborted. Working tree restored to HEAD.', cls: 'warn' }], changed: true };
    }

    if (args.includes('--continue')) {
      if (!this.mergeState) {
        return { ok: false, lines: [{ text: 'fatal: There is no merge in progress (MERGE_HEAD missing).', cls: 'error' }], changed: false };
      }
      return this._gitCommit([]);
    }

    if (this.mergeState || this.rebaseState) {
      return { ok: false, lines: [{ text: 'error: Merging is not possible because an operation is already in progress.', cls: 'error' }], changed: false };
    }

    const st = this.getStatus();
    if (st.staged.length > 0 || st.unstaged.length > 0) {
      return {
        ok: false,
        lines: [{ text: 'error: Your local changes would be overwritten by merge. Please commit or stash them first.', cls: 'error' }],
        changed: false,
      };
    }

    let noFf = false;
    let ffOnly = false;
    let customMsg = null;
    let targetRef = null;

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--no-ff') noFf = true;
      else if (a === '--ff-only') ffOnly = true;
      else if (a === '-m') customMsg = args[++i] ?? '';
      else if (!a.startsWith('-')) targetRef = a;
    }

    if (!targetRef) {
      return { ok: false, lines: [{ text: 'usage: git merge [--no-ff|--abort|--continue] <branch>', cls: 'error' }], changed: false };
    }

    const headHash = this.getHeadHash();
    const targetHash = this.resolveRev(targetRef);
    if (!targetHash || !this.commits[targetHash]) {
      return { ok: false, lines: [{ text: `merge: ${targetRef} - not something we can merge`, cls: 'error' }], changed: false };
    }

    if (!headHash) {
      return { ok: false, lines: [{ text: 'fatal: cannot merge into an unborn branch', cls: 'error' }], changed: false };
    }

    if (this.isAncestor(targetHash, headHash)) {
      return { ok: true, lines: [{ text: 'Already up to date.', cls: 'muted' }], changed: false };
    }

    this.ORIG_HEAD = headHash;

    // Fast-forward merge
    if (this.isAncestor(headHash, targetHash) && !noFf) {
      const targetTree = this.commits[targetHash].tree;
      this._setHeadTarget(targetHash);
      this.workingTree = deepClone(targetTree);
      this.index = deepClone(targetTree);
      this._pushReflog(targetHash, `merge ${targetRef}`, 'Fast-forward');
      return {
        ok: true,
        lines: [
          { text: `Updating ${headHash.slice(0, 7)}..${targetHash.slice(0, 7)}`, cls: 'info' },
          { text: 'Fast-forward', cls: 'success' },
        ],
        changed: true,
      };
    }

    if (ffOnly) {
      return { ok: false, lines: [{ text: 'fatal: Not possible to fast-forward, aborting.', cls: 'error' }], changed: false };
    }

    // 3-way merge using LCA
    const lcaHash = this.findLCA(headHash, targetHash);
    const baseTree = lcaHash && this.commits[lcaHash] ? this.commits[lcaHash].tree : {};
    const oursTree = this.commits[headHash].tree;
    const theirsTree = this.commits[targetHash].tree;

    const { mergedTree, mergedIndex, conflicts } = this._threeWayMergeTrees(
      baseTree,
      oursTree,
      theirsTree,
      'HEAD',
      targetRef
    );

    const defaultMsg = customMsg || `Merge branch '${targetRef}'${this.HEAD.type === 'branch' && this.HEAD.ref !== 'main' ? ` into ${this.HEAD.ref}` : ''}`;
    const conflictFiles = Object.keys(conflicts);

    if (conflictFiles.length > 0) {
      this.workingTree = mergedTree;
      this.index = mergedIndex;
      this.conflicts = conflicts;
      this.mergeState = {
        kind: 'merge',
        branch: targetRef,
        theirsLabel: targetRef,
        sourceRef: targetRef,
        sourceHash: targetHash,
        targetHead: headHash,
        message: defaultMsg,
      };
      const lines = conflictFiles.map((f) => ({
        text: `CONFLICT (content): Merge conflict in ${f}`,
        cls: 'error',
      }));
      lines.push({ text: 'Automatic merge failed; fix conflicts and then commit the result.', cls: 'warn' });
      return { ok: false, lines, changed: true };
    }

    // Clean 3-way merge commit
    this.workingTree = mergedTree;
    this.index = mergedIndex;
    const mergeCommit = this._createCommitObj({
      message: defaultMsg,
      parents: [headHash, targetHash],
      tree: mergedIndex,
    });
    this.commits[mergeCommit.hash] = mergeCommit;
    this._setHeadTarget(mergeCommit.hash);
    this._pushReflog(mergeCommit.hash, `merge ${targetRef}`, `Merge made by the 'ort' strategy.`);

    return {
      ok: true,
      lines: [
        { text: "Merge made by the 'ort' strategy.", cls: 'success' },
        { text: `[${this.HEAD.type === 'branch' ? this.HEAD.ref : 'HEAD'} ${mergeCommit.shortHash}] ${mergeCommit.message}`, cls: 'info' },
      ],
      changed: true,
    };
  }

  _gitRebase(args) {
    if (args.includes('--abort')) {
      if (!this.rebaseState) {
        return { ok: false, lines: [{ text: 'fatal: No rebase in progress?', cls: 'error' }], changed: false };
      }
      const { origBranch, origHead } = this.rebaseState;
      if (origBranch) {
        this.branches[origBranch] = origHead;
        this.HEAD = { type: 'branch', ref: origBranch };
      } else {
        this.HEAD = { type: 'detached', hash: origHead };
      }
      const origTree = this.commits[origHead]?.tree || {};
      this.workingTree = deepClone(origTree);
      this.index = deepClone(origTree);
      this.conflicts = {};
      this.rebaseState = null;
      return { ok: true, lines: [{ text: `Rebase aborted. Restored to ${origHead.slice(0, 7)}.`, cls: 'warn' }], changed: true };
    }

    if (args.includes('--continue')) {
      if (!this.rebaseState) {
        return { ok: false, lines: [{ text: 'fatal: No rebase in progress?', cls: 'error' }], changed: false };
      }
      const conflictKeys = Object.keys(this.conflicts);
      if (conflictKeys.length > 0) {
        return {
          ok: false,
          lines: [
            { text: `error: 请先解决冲突并运行 git add (${conflictKeys.join(', ')}) 后再执行 git rebase --continue`, cls: 'error' },
          ],
          changed: false,
        };
      }
      const curCommit = this.commits[this.rebaseState.currentCommit];
      const currentTip = this.getHeadHash();
      const replayed = this._createCommitObj({
        message: curCommit.message,
        parents: currentTip ? [currentTip] : [],
        tree: deepClone(this.index),
        author: curCommit.author,
      });
      this.commits[replayed.hash] = replayed;
      this.HEAD = { type: 'detached', hash: replayed.hash };
      this.rebaseState.appliedCommits.push(replayed.hash);
      this.rebaseState.currentCommit = null;
      return this._continueRebaseLoop([{ text: `[detached HEAD ${replayed.shortHash}] ${replayed.message}`, cls: 'info' }]);
    }

    if (args.includes('--skip')) {
      if (!this.rebaseState) {
        return { ok: false, lines: [{ text: 'fatal: No rebase in progress?', cls: 'error' }], changed: false };
      }
      const tipTree = this._getHeadTree();
      this.workingTree = deepClone(tipTree);
      this.index = deepClone(tipTree);
      this.conflicts = {};
      this.rebaseState.currentCommit = null;
      return this._continueRebaseLoop([{ text: 'Skipped current commit.', cls: 'warn' }]);
    }

    if (this.mergeState || this.rebaseState) {
      return { ok: false, lines: [{ text: 'fatal: An operation is already in progress.', cls: 'error' }], changed: false };
    }

    const st = this.getStatus();
    if (st.staged.length > 0 || st.unstaged.length > 0) {
      return {
        ok: false,
        lines: [{ text: 'error: cannot rebase: You have unstaged or staged changes. Please commit or stash them.', cls: 'error' }],
        changed: false,
      };
    }

    const targetRef = args.find((a) => !a.startsWith('-'));
    if (!targetRef) {
      return { ok: false, lines: [{ text: 'usage: git rebase [--abort|--continue] <upstream>', cls: 'error' }], changed: false };
    }

    const ontoHash = this.resolveRev(targetRef);
    const headHash = this.getHeadHash();
    if (!ontoHash || !this.commits[ontoHash]) {
      return { ok: false, lines: [{ text: `fatal: invalid upstream '${targetRef}'`, cls: 'error' }], changed: false };
    }
    if (!headHash) {
      return { ok: false, lines: [{ text: 'fatal: cannot rebase an unborn branch', cls: 'error' }], changed: false };
    }

    const origBranch = this.HEAD.type === 'branch' ? this.HEAD.ref : null;

    if (this.isAncestor(ontoHash, headHash)) {
      return { ok: true, lines: [{ text: `Current branch ${origBranch || 'HEAD'} is up to date.`, cls: 'muted' }], changed: false };
    }

    this.ORIG_HEAD = headHash;

    // Fast-forward rebase
    if (this.isAncestor(headHash, ontoHash)) {
      const ontoTree = this.commits[ontoHash].tree;
      this._setHeadTarget(ontoHash);
      this.workingTree = deepClone(ontoTree);
      this.index = deepClone(ontoTree);
      this._pushReflog(ontoHash, 'rebase (finish)', `returning to refs/heads/${origBranch || 'HEAD'}`);
      return {
        ok: true,
        lines: [{ text: `Fast-forwarded ${origBranch || 'HEAD'} to ${targetRef}.`, cls: 'success' }],
        changed: true,
      };
    }

    const todo = this._getCommitsToReplay(ontoHash, headHash);
    const ontoTree = this.commits[ontoHash].tree;
    this.HEAD = { type: 'detached', hash: ontoHash };
    this.workingTree = deepClone(ontoTree);
    this.index = deepClone(ontoTree);

    this.rebaseState = {
      ontoHash,
      ontoRef: targetRef,
      ontoBranch: targetRef,
      onto: targetRef,
      origBranch,
      origHead: headHash,
      todo,
      currentCommit: null,
      appliedCommits: [],
    };

    return this._continueRebaseLoop([]);
  }

  _continueRebaseLoop(prefixLines) {
    const lines = [...prefixLines];
    const state = this.rebaseState;

    while (state.todo.length > 0) {
      const nextHash = state.todo.shift();
      const commit = this.commits[nextHash];
      if (!commit) continue;

      const parentHash = commit.parents[0] || null;
      const baseTree = parentHash && this.commits[parentHash] ? this.commits[parentHash].tree : {};
      const currentTip = this.getHeadHash();
      const oursTree = this.commits[currentTip]?.tree || {};
      const theirsTree = commit.tree;

      const { mergedTree, mergedIndex, conflicts } = this._threeWayMergeTrees(
        baseTree,
        oursTree,
        theirsTree,
        'HEAD',
        `${commit.shortHash} (${commit.message})`
      );

      if (Object.keys(conflicts).length > 0) {
        this.workingTree = mergedTree;
        this.index = mergedIndex;
        this.conflicts = conflicts;
        state.currentCommit = nextHash;
        for (const f of Object.keys(conflicts)) {
          lines.push({ text: `CONFLICT (content): Merge conflict in ${f}`, cls: 'error' });
        }
        lines.push({ text: `error: could not apply ${commit.shortHash}... ${commit.message}`, cls: 'error' });
        lines.push({ text: 'hint: Resolve all conflicts manually, mark them as resolved with "git add", then run "git rebase --continue".', cls: 'warn' });
        return { ok: false, lines, changed: true };
      }

      // Skip empty patch (commit already applied in upstream)
      if (JSON.stringify(mergedIndex) === JSON.stringify(oursTree)) {
        lines.push({ text: `dropping ${commit.shortHash} ${commit.message} -- patch contents already upstream`, cls: 'muted' });
        continue;
      }

      const replayed = this._createCommitObj({
        message: commit.message,
        parents: [currentTip],
        tree: mergedIndex,
        author: commit.author,
      });
      this.commits[replayed.hash] = replayed;
      this.HEAD = { type: 'detached', hash: replayed.hash };
      this.workingTree = mergedTree;
      this.index = mergedIndex;
      state.appliedCommits.push(replayed.hash);
    }

    // Rebase completed!
    const finalTip = this.getHeadHash();
    if (state.origBranch) {
      this.branches[state.origBranch] = finalTip;
      this.HEAD = { type: 'branch', ref: state.origBranch };
    }
    this.rebaseState = null;
    this._pushReflog(finalTip, 'rebase (finish)', `returning to refs/heads/${state.origBranch || 'HEAD'}`);
    lines.push({
      text: `Successfully rebased and updated ${state.origBranch ? `refs/heads/${state.origBranch}` : 'HEAD'}.`,
      cls: 'success',
    });
    return { ok: true, lines, changed: true };
  }

  _gitCherryPick(args) {
    if (args.includes('--abort')) {
      if (!this.mergeState || this.mergeState.kind !== 'cherry-pick') {
        return { ok: false, lines: [{ text: 'error: no cherry-pick in progress', cls: 'error' }], changed: false };
      }
      const headTree = this._getHeadTree();
      this.workingTree = deepClone(headTree);
      this.index = deepClone(headTree);
      this.conflicts = {};
      this.mergeState = null;
      return { ok: true, lines: [{ text: 'Cherry-pick aborted.', cls: 'warn' }], changed: true };
    }

    if (args.includes('--continue')) {
      if (!this.mergeState || this.mergeState.kind !== 'cherry-pick') {
        return { ok: false, lines: [{ text: 'error: no cherry-pick in progress', cls: 'error' }], changed: false };
      }
      return this._gitCommit([]);
    }

    if (this.mergeState || this.rebaseState) {
      return { ok: false, lines: [{ text: 'error: an operation is already in progress', cls: 'error' }], changed: false };
    }

    const targets = args.filter((a) => !a.startsWith('-'));
    if (targets.length === 0) {
      return { ok: false, lines: [{ text: 'usage: git cherry-pick <commit>...', cls: 'error' }], changed: false };
    }

    const lines = [];
    let changed = false;

    for (const rev of targets) {
      const targetHash = this.resolveRev(rev);
      const commit = targetHash ? this.commits[targetHash] : null;
      if (!commit) {
        return { ok: false, lines: [...lines, { text: `fatal: bad revision '${rev}'`, cls: 'error' }], changed };
      }

      const headHash = this.getHeadHash();
      const parentHash = commit.parents[0] || null;
      const baseTree = parentHash && this.commits[parentHash] ? this.commits[parentHash].tree : {};
      const oursTree = headHash && this.commits[headHash] ? this.commits[headHash].tree : {};
      const theirsTree = commit.tree;

      const { mergedTree, mergedIndex, conflicts } = this._threeWayMergeTrees(
        baseTree,
        oursTree,
        theirsTree,
        'HEAD',
        `${commit.shortHash} (${commit.message})`
      );

      if (Object.keys(conflicts).length > 0) {
        this.workingTree = mergedTree;
        this.index = mergedIndex;
        this.conflicts = conflicts;
        this.mergeState = {
          kind: 'cherry-pick',
          branch: rev,
          theirsLabel: rev,
          sourceRef: rev,
          sourceHash: targetHash,
          targetHead: headHash,
          message: commit.message,
        };
        for (const f of Object.keys(conflicts)) {
          lines.push({ text: `CONFLICT (content): Merge conflict in ${f}`, cls: 'error' });
        }
        lines.push({ text: `error: could not apply ${commit.shortHash}... ${commit.message}`, cls: 'error' });
        lines.push({ text: 'hint: fix conflicts, run "git add", then "git cherry-pick --continue" or "git commit".', cls: 'warn' });
        return { ok: false, lines, changed: true };
      }

      this.workingTree = mergedTree;
      this.index = mergedIndex;
      const picked = this._createCommitObj({
        message: commit.message,
        parents: headHash ? [headHash] : [],
        tree: mergedIndex,
        author: commit.author,
      });
      this.commits[picked.hash] = picked;
      this._setHeadTarget(picked.hash);
      this._pushReflog(picked.hash, 'cherry-pick', picked.message);
      changed = true;

      const branchLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : 'detached HEAD';
      lines.push({ text: `[${branchLabel} ${picked.shortHash}] ${picked.message}`, cls: 'success' });
    }

    return { ok: true, lines, changed };
  }

  _gitReset(args) {
    let mode = 'mixed';
    const positional = [];

    for (const a of args) {
      if (a === '--soft') mode = 'soft';
      else if (a === '--mixed') mode = 'mixed';
      else if (a === '--hard') mode = 'hard';
      else if (a === '--') continue;
      else if (!a.startsWith('-')) positional.push(a);
    }

    // Handle `git reset HEAD <file>` or `git reset <file>` (unstage)
    if (positional.length === 2 && positional[0] === 'HEAD') {
      return this._gitRestore(['--staged', positional[1]]);
    }
    if (
      positional.length === 1 &&
      !args.includes('--soft') &&
      !args.includes('--hard') &&
      !args.includes('--mixed') &&
      !this.resolveRev(positional[0]) &&
      (Object.prototype.hasOwnProperty.call(this.index, normalizeFilename(positional[0])) ||
        Object.prototype.hasOwnProperty.call(this._getHeadTree(), normalizeFilename(positional[0])))
    ) {
      return this._gitRestore(['--staged', positional[0]]);
    }

    const rev = positional[0] || 'HEAD';
    const targetHash = this.resolveRev(rev);
    if (!targetHash || !this.commits[targetHash]) {
      return { ok: false, lines: [{ text: `fatal: ambiguous argument '${rev}': unknown revision`, cls: 'error' }], changed: false };
    }

    const prevHead = this.getHeadHash();
    this.ORIG_HEAD = prevHead;
    const targetCommit = this.commits[targetHash];
    this._setHeadTarget(targetHash);

    if (mode === 'mixed') {
      this.index = deepClone(targetCommit.tree);
      this.conflicts = {};
      this.mergeState = null;
    } else if (mode === 'hard') {
      this.index = deepClone(targetCommit.tree);
      this.workingTree = deepClone(targetCommit.tree);
      this.conflicts = {};
      this.mergeState = null;
      this.rebaseState = null;
    }

    this._pushReflog(targetHash, 'reset', `moving to ${rev}`);

    const lines = [];
    if (mode === 'hard') {
      lines.push({ text: `HEAD is now at ${targetCommit.shortHash} ${targetCommit.message}`, cls: 'warn' });
    } else {
      lines.push({ text: `HEAD reset (${mode}) to ${targetCommit.shortHash} ${targetCommit.message}`, cls: 'info' });
    }
    return { ok: true, lines, changed: true };
  }

  _gitRevert(args) {
    if (args.includes('--abort')) {
      if (!this.mergeState || this.mergeState.kind !== 'revert') {
        return { ok: false, lines: [{ text: 'error: no revert in progress', cls: 'error' }], changed: false };
      }
      const headTree = this._getHeadTree();
      this.workingTree = deepClone(headTree);
      this.index = deepClone(headTree);
      this.conflicts = {};
      this.mergeState = null;
      return { ok: true, lines: [{ text: 'Revert aborted.', cls: 'warn' }], changed: true };
    }

    if (args.includes('--continue')) {
      if (!this.mergeState || this.mergeState.kind !== 'revert') {
        return { ok: false, lines: [{ text: 'error: no revert in progress', cls: 'error' }], changed: false };
      }
      return this._gitCommit([]);
    }

    const noCommit = args.includes('--no-commit') || args.includes('-n');
    const rev = args.find((a) => !a.startsWith('-'));
    if (!rev) {
      return { ok: false, lines: [{ text: 'usage: git revert <commit>', cls: 'error' }], changed: false };
    }

    const targetHash = this.resolveRev(rev);
    const commit = targetHash ? this.commits[targetHash] : null;
    if (!commit) {
      return { ok: false, lines: [{ text: `fatal: bad revision '${rev}'`, cls: 'error' }], changed: false };
    }

    const headHash = this.getHeadHash();
    const parentHash = commit.parents[0] || null;
    const parentTree = parentHash && this.commits[parentHash] ? this.commits[parentHash].tree : {};
    const oursTree = headHash && this.commits[headHash] ? this.commits[headHash].tree : {};

    // Inverse patch: base = commit.tree, ours = HEAD.tree, theirs = parent.tree
    const { mergedTree, mergedIndex, conflicts } = this._threeWayMergeTrees(
      commit.tree,
      oursTree,
      parentTree,
      'HEAD',
      `parent of ${commit.shortHash} (${commit.message})`
    );

    const revertMsg = `Revert "${commit.message}"`;

    if (Object.keys(conflicts).length > 0) {
      this.workingTree = mergedTree;
      this.index = mergedIndex;
      this.conflicts = conflicts;
      this.mergeState = {
        kind: 'revert',
        branch: rev,
        theirsLabel: rev,
        sourceRef: rev,
        sourceHash: targetHash,
        targetHead: headHash,
        message: revertMsg,
      };
      const lines = Object.keys(conflicts).map((f) => ({ text: `CONFLICT (content): Merge conflict in ${f}`, cls: 'error' }));
      lines.push({ text: 'error: could not revert cleanly; fix conflicts, git add, and git revert --continue.', cls: 'warn' });
      return { ok: false, lines, changed: true };
    }

    this.workingTree = mergedTree;
    this.index = mergedIndex;
    if (noCommit) {
      return { ok: true, lines: [{ text: `Reverted changes from ${commit.shortHash} into index (not committed).`, cls: 'info' }], changed: true };
    }

    const revertCommit = this._createCommitObj({
      message: revertMsg,
      parents: headHash ? [headHash] : [],
      tree: mergedIndex,
    });
    this.commits[revertCommit.hash] = revertCommit;
    this._setHeadTarget(revertCommit.hash);
    this._pushReflog(revertCommit.hash, 'revert', revertMsg);

    const branchLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : 'detached HEAD';
    return {
      ok: true,
      lines: [{ text: `[${branchLabel} ${revertCommit.shortHash}] ${revertCommit.message}`, cls: 'success' }],
      changed: true,
    };
  }

  _parseStashIndex(ref) {
    if (!ref) return 0;
    const m = ref.match(/^stash@\{(\d+)\}$/);
    if (m) return Number(m[1]);
    if (/^\d+$/.test(ref)) return Number(ref);
    return -1;
  }

  _gitStash(args) {
    const sub = args[0] && !args[0].startsWith('-') ? args[0] : 'push';

    if (sub === 'list') {
      if (this.stashes.length === 0) {
        return { ok: true, lines: [{ text: '(stash 栈为空)', cls: 'muted' }], changed: false };
      }
      const lines = this.stashes.map((s, idx) => ({
        text: `stash@{${idx}}: On ${s.branch}: ${s.message}`,
        cls: idx === 0 ? 'accent' : '',
      }));
      return { ok: true, lines, changed: false };
    }

    if (sub === 'clear') {
      this.stashes = [];
      return { ok: true, lines: [{ text: 'Cleared all stash entries.', cls: 'muted' }], changed: true };
    }

    if (sub === 'drop') {
      const idx = this._parseStashIndex(args[1]);
      if (idx < 0 || idx >= this.stashes.length) {
        return { ok: false, lines: [{ text: `error: stash@{${idx}} is not a valid reference`, cls: 'error' }], changed: false };
      }
      const [removed] = this.stashes.splice(idx, 1);
      return { ok: true, lines: [{ text: `Dropped stash@{${idx}} (${removed.id})`, cls: 'warn' }], changed: true };
    }

    if (sub === 'apply' || sub === 'pop') {
      const idx = this._parseStashIndex(args[1]);
      if (this.stashes.length === 0 || idx < 0 || idx >= this.stashes.length) {
        return { ok: false, lines: [{ text: 'error: No stash entries found.', cls: 'error' }], changed: false };
      }
      const entry = this.stashes[idx];
      const baseTree = entry.headHash && this.commits[entry.headHash] ? this.commits[entry.headHash].tree : {};
      const { mergedTree, conflicts } = this._threeWayMergeTrees(
        baseTree,
        this.workingTree,
        entry.workingTree,
        'Updated upstream',
        'Stashed changes'
      );

      this.workingTree = mergedTree;
      // Restore staged changes if base matches cleanly
      const headTree = this._getHeadTree();
      for (const [f, content] of Object.entries(entry.index)) {
        if (baseTree[f] !== content && !conflicts[f]) {
          this.index[f] = content;
        }
      }
      for (const f of Object.keys(baseTree)) {
        if (!Object.prototype.hasOwnProperty.call(entry.index, f) && Object.prototype.hasOwnProperty.call(headTree, f) && !conflicts[f]) {
          delete this.index[f];
        }
      }

      if (Object.keys(conflicts).length > 0) {
        this.conflicts = { ...this.conflicts, ...conflicts };
        const lines = Object.keys(conflicts).map((f) => ({ text: `CONFLICT (content): Merge conflict in ${f}`, cls: 'error' }));
        lines.push({ text: 'The stash entry is kept in case you need it again.', cls: 'warn' });
        return { ok: false, lines, changed: true };
      }

      const lines = [{ text: `Applied stash@{${idx}} (On ${entry.branch}: ${entry.message})`, cls: 'success' }];
      if (sub === 'pop') {
        this.stashes.splice(idx, 1);
        lines.push({ text: `Dropped stash@{${idx}} (${entry.id})`, cls: 'muted' });
      }
      return { ok: true, lines, changed: true };
    }

    // push / save
    const rest = (sub === 'push' || sub === 'save') ? args.slice(1) : args;
    let includeUntracked = rest.includes('-u') || rest.includes('--include-untracked');
    let customMsg = '';
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '-m' || rest[i] === '--message') {
        customMsg = rest[++i] || '';
      } else if (sub === 'save' && !rest[i].startsWith('-')) {
        customMsg = rest.slice(i).join(' ');
        break;
      }
    }

    const st = this.getStatus();
    const hasTrackedChanges = st.staged.length > 0 || st.unstaged.length > 0;
    const hasUntracked = st.untracked.length > 0;
    if (!hasTrackedChanges && (!includeUntracked || !hasUntracked)) {
      if (hasUntracked && !hasTrackedChanges) {
        return {
          ok: true,
          lines: [{ text: 'No local tracked changes to save (use "git stash -u" to include untracked files)', cls: 'muted' }],
          changed: false,
        };
      }
      return { ok: true, lines: [{ text: 'No local changes to save', cls: 'muted' }], changed: false };
    }

    const headHash = this.getHeadHash();
    const headCommit = headHash ? this.commits[headHash] : null;
    const headTree = headCommit ? headCommit.tree : {};
    const branchLabel = this.HEAD.type === 'branch' ? this.HEAD.ref : '(no branch)';

    const savedWork = deepClone(this.workingTree);
    const savedIndex = deepClone(this.index);
    const entryId = computeHexHash(`stash:${this._seq++}:${Date.now()}`).slice(0, 7);
    const msg = customMsg || `WIP on ${branchLabel}: ${headCommit ? `${headCommit.shortHash} ${headCommit.message}` : 'initial'}`;

    this.stashes.unshift({
      id: entryId,
      message: msg,
      branch: branchLabel,
      workingTree: savedWork,
      index: savedIndex,
      headHash,
      timestamp: this._nextTimestamp(),
    });

    // Reset tracked files (and untracked if -u) back to HEAD
    const nextWork = deepClone(headTree);
    if (!includeUntracked) {
      for (const f of st.untracked) {
        nextWork[f] = this.workingTree[f];
      }
    }
    this.workingTree = nextWork;
    this.index = deepClone(headTree);

    return {
      ok: true,
      lines: [{ text: `Saved working directory and index state On ${branchLabel}: ${msg}`, cls: 'success' }],
      changed: true,
    };
  }

  _gitTag(args) {
    if (args.length === 0 || args[0] === '-l' || args[0] === '--list') {
      const names = Object.keys(this.tags).sort();
      if (names.length === 0) return { ok: true, lines: [], changed: false };
      return { ok: true, lines: names.map((n) => ({ text: n, cls: 'info' })), changed: false };
    }

    if (args[0] === '-d') {
      const name = args[1];
      if (!name || !Object.prototype.hasOwnProperty.call(this.tags, name)) {
        return { ok: false, lines: [{ text: `error: tag '${name || ''}' not found.`, cls: 'error' }], changed: false };
      }
      const oldHash = this.tags[name];
      delete this.tags[name];
      return { ok: true, lines: [{ text: `Deleted tag '${name}' (was ${oldHash.slice(0, 7)})`, cls: 'warn' }], changed: true };
    }

    let tagName = null;
    let targetRev = 'HEAD';
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-a') {
        tagName = args[++i];
      } else if (a === '-m') {
        i++; // skip annotation message
      } else if (!a.startsWith('-')) {
        if (!tagName) tagName = a;
        else targetRev = a;
      }
    }

    if (!tagName) {
      return { ok: false, lines: [{ text: 'usage: git tag [-a <name> -m <msg>] [<commit>]', cls: 'error' }], changed: false };
    }
    if (Object.prototype.hasOwnProperty.call(this.tags, tagName)) {
      return { ok: false, lines: [{ text: `fatal: tag '${tagName}' already exists`, cls: 'error' }], changed: false };
    }
    const targetHash = this.resolveRev(targetRev);
    if (!targetHash) {
      return { ok: false, lines: [{ text: `fatal: Failed to resolve '${targetRev}' as a valid ref.`, cls: 'error' }], changed: false };
    }
    this.tags[tagName] = targetHash;
    return { ok: true, lines: [{ text: `Created tag '${tagName}' at ${targetHash.slice(0, 7)}`, cls: 'success' }], changed: true };
  }

  _gitRemote(args) {
    const verbose = args.includes('-v') || args.includes('--verbose');
    if (verbose) {
      return {
        ok: true,
        lines: [
          { text: `origin\t${REMOTE_URL} (fetch)`, cls: 'info' },
          { text: `origin\t${REMOTE_URL} (push)`, cls: 'info' },
        ],
        changed: false,
      };
    }
    return { ok: true, lines: [{ text: 'origin', cls: 'info' }], changed: false };
  }

  _gitFetch(args) {
    const remoteName = args.find((a) => !a.startsWith('-')) || 'origin';
    if (remoteName !== 'origin') {
      return { ok: false, lines: [{ text: `fatal: '${remoteName}' does not appear to be a git repository`, cls: 'error' }], changed: false };
    }

    const lines = [];
    let changed = false;

    for (const [bName, rHash] of Object.entries(this.remoteRefs)) {
      const copied = this._copyReachableCommits(this.remoteCommits, this.commits, rHash);
      const trackKey = `origin/${bName}`;
      const oldTracked = this.remoteBranches[trackKey];
      if (oldTracked !== rHash || copied > 0) {
        if (!changed) {
          lines.push({ text: `From ${REMOTE_URL}`, cls: 'info' });
        }
        this.remoteBranches[trackKey] = rHash;
        changed = true;
        if (!oldTracked) {
          lines.push({ text: ` * [new branch]      ${bName} -> ${trackKey}`, cls: 'success' });
        } else {
          lines.push({ text: `   ${oldTracked.slice(0, 7)}..${rHash.slice(0, 7)}  ${bName} -> ${trackKey}`, cls: 'success' });
        }
      }
    }

    if (!changed) {
      lines.push({ text: 'Already up to date (remote origin has no new commits).', cls: 'muted' });
    }
    return { ok: true, lines, changed };
  }

  _gitPull(args) {
    const useRebase = args.includes('--rebase') || args.includes('-r');
    const positional = args.filter((a) => !a.startsWith('-'));
    const remoteName = positional[0] || 'origin';
    const explicitBranch = positional[1] || null;

    if (this.HEAD.type !== 'branch' && !explicitBranch) {
      return { ok: false, lines: [{ text: 'You are not currently on a branch. Please specify which branch you want to pull.', cls: 'error' }], changed: false };
    }

    const branchName = explicitBranch || this.HEAD.ref;
    const fetchRes = this._gitFetch([remoteName]);
    if (!fetchRes.ok) return fetchRes;

    const remoteTrack = `${remoteName}/${branchName}`;
    if (!this.remoteBranches[remoteTrack]) {
      return {
        ok: false,
        lines: [...fetchRes.lines, { text: `fatal: couldn't find remote ref ${branchName}`, cls: 'error' }],
        changed: fetchRes.changed,
      };
    }

    const integrateRes = useRebase
      ? this._gitRebase([remoteTrack])
      : this._gitMerge([remoteTrack]);

    return {
      ok: integrateRes.ok,
      lines: [...fetchRes.lines, ...integrateRes.lines],
      changed: fetchRes.changed || integrateRes.changed,
    };
  }

  _gitPush(args) {
    const force = args.includes('--force') || args.includes('-f');
    const positional = args.filter((a) => !a.startsWith('-'));
    let remoteName = 'origin';
    let branchName = null;

    if (positional.length === 1) {
      if (positional[0] === 'origin') {
        remoteName = 'origin';
      } else {
        branchName = positional[0];
      }
    } else if (positional.length >= 2) {
      remoteName = positional[0];
      branchName = positional[1];
    }

    if (remoteName !== 'origin') {
      return { ok: false, lines: [{ text: `fatal: '${remoteName}' does not appear to be a git repository`, cls: 'error' }], changed: false };
    }

    if (!branchName) {
      if (this.HEAD.type !== 'branch') {
        return { ok: false, lines: [{ text: 'fatal: You are not currently on a branch (detached HEAD).', cls: 'error' }], changed: false };
      }
      branchName = this.HEAD.ref;
    }

    const localHash = this.branches[branchName];
    if (!localHash) {
      return { ok: false, lines: [{ text: `error: src refspec ${branchName} does not match any`, cls: 'error' }], changed: false };
    }

    const remoteHash = this.remoteRefs[branchName] || null;
    if (remoteHash === localHash) {
      this.remoteBranches[`origin/${branchName}`] = localHash;
      return { ok: true, lines: [{ text: 'Everything up-to-date', cls: 'muted' }], changed: false };
    }

    // Reject non-fast-forward unless --force / -f
    if (remoteHash && !force && !this.isAncestor(remoteHash, localHash, true)) {
      return {
        ok: false,
        lines: [
          { text: `To ${REMOTE_URL}`, cls: 'error' },
          { text: ` ! [rejected]        ${branchName} -> ${branchName} (non-fast-forward)`, cls: 'error' },
          { text: `error: failed to push some refs to '${REMOTE_URL}'`, cls: 'error' },
          { text: 'hint: Updates were rejected because the remote contains work that you do not have locally.', cls: 'warn' },
          { text: 'hint: 请先执行 git fetch + git pull --rebase (或 git pull) 同步远端提交后再推送。', cls: 'warn' },
        ],
        changed: false,
      };
    }

    this._copyReachableCommits(this.commits, this.remoteCommits, localHash);
    this.remoteRefs[branchName] = localHash;
    this.remoteBranches[`origin/${branchName}`] = localHash;

    const tagLine = !remoteHash
      ? ` * [new branch]      ${branchName} -> ${branchName}`
      : force && !this.isAncestor(remoteHash, localHash, true)
        ? ` + ${remoteHash.slice(0, 7)}...${localHash.slice(0, 7)} ${branchName} -> ${branchName} (forced update)`
        : `   ${remoteHash.slice(0, 7)}..${localHash.slice(0, 7)}  ${branchName} -> ${branchName}`;

    return {
      ok: true,
      lines: [
        { text: `To ${REMOTE_URL}`, cls: 'info' },
        { text: tagLine, cls: 'success' },
      ],
      changed: true,
    };
  }
}

/**
 * Create a rich demo repository with multiple branches, tags, and a synced remote `origin`.
 */
export function createDemoRepo() {
  const baseTime = Date.now() - 30 * 60 * 1000;
  const repo = new GitRepository({ initialized: true, _lastTimestamp: baseTime });

  repo.writeFile(
    'README.md',
    '# CloudShop 服务\n\n这是一个用于练习 Git 工作流的示例项目。\n\n## 模块\n- `src/app.js` 主入口\n- `src/config.js` 运行配置\n'
  );
  repo.writeFile(
    'src/config.js',
    'export const CONFIG = {\n  appName: "CloudShop",\n  port: 8080,\n  logLevel: "info",\n};\n'
  );
  repo.writeFile(
    'src/app.js',
    'import { CONFIG } from "./config.js";\n\nexport function startServer() {\n  return `${CONFIG.appName} listening on :${CONFIG.port}`;\n}\n'
  );
  repo.exec('git add .');
  repo.exec('git commit -m "chore: initialize CloudShop project"');
  repo.exec('git tag v1.0.0');

  repo.writeFile(
    'src/app.js',
    'import { CONFIG } from "./config.js";\n\nexport function healthCheck() {\n  return { status: "ok", app: CONFIG.appName };\n}\n\nexport function startServer() {\n  return `${CONFIG.appName} listening on :${CONFIG.port}`;\n}\n'
  );
  repo.exec('git add src/app.js');
  repo.exec('git commit -m "feat: add /health endpoint"');
  repo.syncRemoteFromLocal('main');

  // Create a feature branch with 1 commit
  repo.exec('git checkout -b feature/auth');
  repo.writeFile(
    'src/auth.js',
    'export function verifyToken(token) {\n  return typeof token === "string" && token.startsWith("Bearer ");\n}\n'
  );
  repo.exec('git add src/auth.js');
  repo.exec('git commit -m "feat(auth): add bearer token verification"');

  // Switch back to main
  repo.exec('git checkout main');
  return repo;
}
