/**
 * 综合 Lab 练习站 — Zero-Dependency Production Build Pipeline
 *
 * Outputs:
 *   - dist/site/                   Static deployable website copy
 *   - dist/lab-standalone.html     Single-file 100% self-contained offline website (file:// compatible)
 *   - dist/启动综合Lab练习站.bat    Windows one-click desktop launcher
 *   - dist/build-manifest.json     Artifact inventory with byte sizes & SHA-256 checksums
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PUBLIC_JS_DIR = path.join(PUBLIC_DIR, 'js');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_SITE_DIR = path.join(DIST_DIR, 'site');
const STANDALONE_HTML_PATH = path.join(DIST_DIR, 'lab-standalone.html');
const MANIFEST_PATH = path.join(DIST_DIR, 'build-manifest.json');
const LAUNCHER_NAME = '启动综合Lab练习站.bat';
const LAUNCHER_SRC_PATH = path.join(ROOT_DIR, LAUNCHER_NAME);
const LAUNCHER_DIST_PATH = path.join(DIST_DIR, LAUNCHER_NAME);

const TOPOLOGICAL_MODULES = [
  'shared/terminal-ui.js',
  'git/git-engine.js',
  'git/git-missions.js',
  'git/git-graph.js',
  'git/git-lab-ui.js',
  'gpu/gpu-engine.js',
  'gpu/gpu-missions.js',
  'gpu/gpu-charts.js',
  'gpu/gpu-lab-ui.js',
  'app.js',
];

const INLINE_STYLESHEETS = [
  { href: './styles/main.css', relPath: 'styles/main.css' },
  { href: './styles/git-lab.css', relPath: 'styles/git-lab.css' },
  { href: './styles/gpu-lab.css', relPath: 'styles/gpu-lab.css' },
];

const EXPECTED_EXPORTS = Object.freeze({
  'shared/terminal-ui.js': ['createTerminal', 'escapeHtml'],
  'git/git-engine.js': ['GitRepository', 'createDemoRepo'],
  'git/git-missions.js': ['GIT_MISSIONS', 'evaluateMission'],
  'git/git-graph.js': ['renderCommitGraph'],
  'git/git-lab-ui.js': ['mountGitLab'],
  'gpu/gpu-engine.js': [
    'GpuTrainingSimulator',
    'GPU_PROFILES',
    'MODEL_PROFILES',
    'DEFAULT_CONFIG',
    'sanitizeConfig',
    'buildTrainPy',
  ],
  'gpu/gpu-missions.js': ['GPU_MISSIONS', 'generateTrainPy', 'parseTrainPyConfig', 'evaluateGpuMission'],
  'gpu/gpu-charts.js': ['renderLineChart', 'renderVramBreakdown', 'renderStepProfiler'],
  'gpu/gpu-lab-ui.js': ['mountGpuLab'],
});

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'instanceof',
  'typeof',
  'void',
  'delete',
  'new',
  'of',
  'await',
  'yield',
  'else',
  'do',
]);

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '?',
  '!',
  '~',
  '+',
  '-',
  '*',
  '/',
  '%',
  '=',
  '<',
  '>',
  '&',
  '|',
  '^',
]);

function toPosixPath(p) {
  return p.split(path.sep).join('/');
}

function collectFilesRecursive(dir, filterFn = () => true) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, filterFn));
    } else if (entry.isFile() && filterFn(full)) {
      results.push(full);
    }
  }
  results.sort((a, b) => a.localeCompare(b));
  return results;
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isWhitespace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

/**
 * Tokenize JS source into code/string/template/comment/regex segments while tracking
 * brace depth cleanly (including nested `${ ... }` template expressions).
 */
function scanJsTokens(source) {
  const tokens = [];
  const len = source.length;
  let i = 0;
  let braceDepth = 0;
  // Stack of braceDepth values where template `${` expressions began
  const templateBraceStack = [];
  let lastSigType = 'punct';
  let lastSigValue = ';';

  function canStartRegex() {
    if (lastSigType === 'keyword') {
      return REGEX_PRECEDING_KEYWORDS.has(lastSigValue);
    }
    if (lastSigType === 'punct') {
      return REGEX_PRECEDING_PUNCT.has(lastSigValue);
    }
    return false;
  }

  function scanTemplateChunk(startIndex, isStart) {
    let pos = startIndex + 1;
    while (pos < len) {
      const ch = source[pos];
      if (ch === '\\') {
        pos += 2;
        continue;
      }
      if (ch === '`') {
        pos += 1;
        tokens.push({
          type: 'template',
          value: source.slice(startIndex, pos),
          start: startIndex,
          end: pos,
          braceDepth,
        });
        lastSigType = 'literal';
        lastSigValue = '`';
        return pos;
      }
      if (ch === '$' && source[pos + 1] === '{') {
        pos += 2;
        tokens.push({
          type: 'template',
          value: source.slice(startIndex, pos),
          start: startIndex,
          end: pos,
          braceDepth,
        });
        templateBraceStack.push(braceDepth);
        braceDepth += 1;
        lastSigType = 'punct';
        lastSigValue = '{';
        return pos;
      }
      pos += 1;
    }
    throw new Error(`Unterminated template literal starting at offset ${isStart ? startIndex : startIndex - 1}`);
  }

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Whitespace
    if (isWhitespace(ch)) {
      const start = i;
      while (i < len && isWhitespace(source[i])) i += 1;
      tokens.push({ type: 'ws', value: source.slice(start, i), start, end: i, braceDepth });
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      tokens.push({ type: 'comment', value: source.slice(start, i), start, end: i, braceDepth });
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      if (i >= len) throw new Error(`Unterminated block comment at offset ${start}`);
      i += 2;
      tokens.push({ type: 'comment', value: source.slice(start, i), start, end: i, braceDepth });
      continue;
    }

    // Single / Double quoted string
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ type: 'string', value: source.slice(start, i), start, end: i, braceDepth });
      lastSigType = 'literal';
      lastSigValue = quote;
      continue;
    }

    // Template literal start
    if (ch === '`') {
      i = scanTemplateChunk(i, true);
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      const start = i;
      i += 1;
      let inClass = false;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '[') {
          inClass = true;
        } else if (c === ']') {
          inClass = false;
        } else if (c === '/' && !inClass) {
          i += 1;
          break;
        }
        i += 1;
      }
      while (i < len && isIdentPart(source[i])) i += 1;
      tokens.push({ type: 'regex', value: source.slice(start, i), start, end: i, braceDepth });
      lastSigType = 'literal';
      lastSigValue = '/';
      continue;
    }

    // Numbers
    if ((ch >= '0' && ch <= '9') || (ch === '.' && next >= '0' && next <= '9')) {
      const start = i;
      i += 1;
      while (i < len && (isIdentPart(source[i]) || source[i] === '.')) i += 1;
      tokens.push({ type: 'number', value: source.slice(start, i), start, end: i, braceDepth });
      lastSigType = 'literal';
      lastSigValue = '0';
      continue;
    }

    // Identifiers / Keywords
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isIdentPart(source[i])) i += 1;
      const word = source.slice(start, i);
      const isKw = REGEX_PRECEDING_KEYWORDS.has(word) || word === 'import' || word === 'export';
      tokens.push({ type: 'ident', value: word, start, end: i, braceDepth });
      lastSigType = isKw ? 'keyword' : 'ident';
      lastSigValue = word;
      continue;
    }

    // Braces & Template continuation
    if (ch === '{') {
      tokens.push({ type: 'punct', value: '{', start: i, end: i + 1, braceDepth });
      braceDepth += 1;
      lastSigType = 'punct';
      lastSigValue = '{';
      i += 1;
      continue;
    }

    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      if (templateBraceStack.length > 0 && templateBraceStack[templateBraceStack.length - 1] === braceDepth) {
        templateBraceStack.pop();
        i = scanTemplateChunk(i, false);
        continue;
      }
      tokens.push({ type: 'punct', value: '}', start: i, end: i + 1, braceDepth });
      lastSigType = 'punct';
      lastSigValue = '}';
      i += 1;
      continue;
    }

    // Multi-char operators that affect regex detection (`++`, `--`)
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      tokens.push({ type: 'punct', value: ch + next, start: i, end: i + 2, braceDepth });
      lastSigType = 'punct';
      lastSigValue = ch + next;
      i += 2;
      continue;
    }

    // Single-char punctuator
    tokens.push({ type: 'punct', value: ch, start: i, end: i + 1, braceDepth });
    lastSigType = 'punct';
    lastSigValue = ch;
    i += 1;
  }

  return tokens;
}

function nextSigIndex(tokens, idx) {
  let j = idx;
  while (j < tokens.length && (tokens[j].type === 'ws' || tokens[j].type === 'comment')) {
    j += 1;
  }
  return j;
}

function prevSigToken(tokens, idx) {
  let j = idx - 1;
  while (j >= 0 && (tokens[j].type === 'ws' || tokens[j].type === 'comment')) {
    j -= 1;
  }
  return j >= 0 ? tokens[j] : null;
}

function unquoteJsString(raw) {
  const quote = raw[0];
  if ((quote !== '\'' && quote !== '"') || raw[raw.length - 1] !== quote) {
    throw new Error(`Expected quoted string literal, got: ${raw}`);
  }
  return raw.slice(1, -1);
}

function parseNamedList(tokens, openBraceIdx) {
  const items = [];
  let idx = nextSigIndex(tokens, openBraceIdx + 1);
  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (tok.type === 'punct' && tok.value === '}') {
      return { items, closeBraceIdx: idx };
    }
    if (tok.type !== 'ident') {
      throw new Error(`Unexpected token "${tok.value}" inside import/export braces`);
    }
    const imported = tok.value;
    let local = imported;
    let nextIdx = nextSigIndex(tokens, idx + 1);
    if (nextIdx < tokens.length && tokens[nextIdx].type === 'ident' && tokens[nextIdx].value === 'as') {
      const aliasIdx = nextSigIndex(tokens, nextIdx + 1);
      if (aliasIdx >= tokens.length || tokens[aliasIdx].type !== 'ident') {
        throw new Error(`Expected alias identifier after "as"`);
      }
      local = tokens[aliasIdx].value;
      nextIdx = nextSigIndex(tokens, aliasIdx + 1);
    }
    items.push({ imported, local });
    if (nextIdx < tokens.length && tokens[nextIdx].type === 'punct' && tokens[nextIdx].value === ',') {
      idx = nextSigIndex(tokens, nextIdx + 1);
    } else {
      idx = nextIdx;
    }
  }
  throw new Error('Unterminated named import/export list');
}

function formatDestructureBinding(items) {
  return items
    .map(({ imported, local }) => (imported === local ? imported : `${imported}: ${local}`))
    .join(', ');
}

function consumeOptionalSemicolon(tokens, idx) {
  const next = nextSigIndex(tokens, idx);
  if (next < tokens.length && tokens[next].type === 'punct' && tokens[next].value === ';') {
    return next + 1;
  }
  return idx;
}

/**
 * Transform an ES Module source file into the body of a synchronous registry factory
 * `(function (__exports, __require, __dynamicImport) { ... })`.
 */
function transformModuleSource(moduleId, source) {
  const tokens = scanJsTokens(source);
  const edits = [];
  const exportedBindings = [];
  let tempCounter = 0;

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];

    // Dynamic import(...) anywhere in code (not after `.`)
    if (tok.type === 'ident' && tok.value === 'import') {
      const prev = prevSigToken(tokens, i);
      const nextIdx = nextSigIndex(tokens, i + 1);
      const nextTok = tokens[nextIdx];

      if (nextTok && nextTok.type === 'punct' && nextTok.value === '(' && prev?.value !== '.') {
        edits.push({ start: tok.start, end: tok.end, text: '__dynamicImport' });
        i += 1;
        continue;
      }

      // Static top-level import statement
      if (tok.braceDepth === 0 && prev?.value !== '.') {
        const stmtStart = tok.start;
        let cur = nextIdx;

        // Side-effect import: import './foo.js';
        if (tokens[cur]?.type === 'string') {
          const spec = unquoteJsString(tokens[cur].value);
          const after = consumeOptionalSemicolon(tokens, cur + 1);
          const stmtEnd = tokens[after - 1].end;
          edits.push({ start: stmtStart, end: stmtEnd, text: `__require(${JSON.stringify(spec)});` });
          i = after;
          continue;
        }

        let defaultIdent = null;
        let namespaceIdent = null;
        let namedItems = null;

        // Optional default import identifier
        if (tokens[cur]?.type === 'ident') {
          defaultIdent = tokens[cur].value;
          cur = nextSigIndex(tokens, cur + 1);
          if (tokens[cur]?.type === 'punct' && tokens[cur].value === ',') {
            cur = nextSigIndex(tokens, cur + 1);
          }
        }

        // Optional namespace import `* as ns`
        if (tokens[cur]?.type === 'punct' && tokens[cur].value === '*') {
          cur = nextSigIndex(tokens, cur + 1);
          if (tokens[cur]?.type !== 'ident' || tokens[cur].value !== 'as') {
            throw new Error(`[${moduleId}] Expected "as" after "import *"`);
          }
          cur = nextSigIndex(tokens, cur + 1);
          if (tokens[cur]?.type !== 'ident') {
            throw new Error(`[${moduleId}] Expected identifier after "import * as"`);
          }
          namespaceIdent = tokens[cur].value;
          cur = nextSigIndex(tokens, cur + 1);
        }

        // Optional named import `{ a, b as c }`
        if (tokens[cur]?.type === 'punct' && tokens[cur].value === '{') {
          const parsed = parseNamedList(tokens, cur);
          namedItems = parsed.items;
          cur = nextSigIndex(tokens, parsed.closeBraceIdx + 1);
        }

        if (tokens[cur]?.type !== 'ident' || tokens[cur].value !== 'from') {
          throw new Error(`[${moduleId}] Expected "from" in import statement near offset ${stmtStart}`);
        }
        cur = nextSigIndex(tokens, cur + 1);
        if (tokens[cur]?.type !== 'string') {
          throw new Error(`[${moduleId}] Expected module specifier string after "from"`);
        }
        const spec = unquoteJsString(tokens[cur].value);
        const after = consumeOptionalSemicolon(tokens, cur + 1);
        const stmtEnd = tokens[after - 1].end;

        const lines = [];
        if (defaultIdent && !namespaceIdent && !namedItems) {
          lines.push(`const ${defaultIdent} = __require(${JSON.stringify(spec)}).default;`);
        } else if (!defaultIdent && namespaceIdent && !namedItems) {
          lines.push(`const ${namespaceIdent} = __require(${JSON.stringify(spec)});`);
        } else if (!defaultIdent && !namespaceIdent && namedItems) {
          lines.push(`const { ${formatDestructureBinding(namedItems)} } = __require(${JSON.stringify(spec)});`);
        } else {
          tempCounter += 1;
          const tmp = `__imp_${tempCounter}`;
          lines.push(`const ${tmp} = __require(${JSON.stringify(spec)});`);
          if (defaultIdent) lines.push(`const ${defaultIdent} = ${tmp}.default;`);
          if (namespaceIdent) lines.push(`const ${namespaceIdent} = ${tmp};`);
          if (namedItems) lines.push(`const { ${formatDestructureBinding(namedItems)} } = ${tmp};`);
        }

        edits.push({ start: stmtStart, end: stmtEnd, text: lines.join(' ') });
        i = after;
        continue;
      }
    }

    // Static top-level export statement
    if (tok.type === 'ident' && tok.value === 'export' && tok.braceDepth === 0) {
      const prev = prevSigToken(tokens, i);
      if (prev?.value === '.') {
        i += 1;
        continue;
      }

      const nextIdx = nextSigIndex(tokens, i + 1);
      const nextTok = tokens[nextIdx];
      if (!nextTok) {
        throw new Error(`[${moduleId}] Unexpected end of file after "export"`);
      }

      // export default ...
      if (nextTok.type === 'ident' && nextTok.value === 'default') {
        edits.push({ start: tok.start, end: nextTok.end, text: '__exports.default =' });
        i = nextIdx + 1;
        continue;
      }

      // export async function name / export function [*] name
      if (
        nextTok.type === 'ident' &&
        (nextTok.value === 'function' || nextTok.value === 'async')
      ) {
        let fnIdx = nextIdx;
        if (nextTok.value === 'async') {
          fnIdx = nextSigIndex(tokens, nextIdx + 1);
        }
        if (tokens[fnIdx]?.type !== 'ident' || tokens[fnIdx].value !== 'function') {
          throw new Error(`[${moduleId}] Expected "function" after "export async"`);
        }
        let nameIdx = nextSigIndex(tokens, fnIdx + 1);
        if (tokens[nameIdx]?.type === 'punct' && tokens[nameIdx].value === '*') {
          nameIdx = nextSigIndex(tokens, nameIdx + 1);
        }
        if (tokens[nameIdx]?.type !== 'ident') {
          throw new Error(`[${moduleId}] Expected function name after "export function"`);
        }
        const fnName = tokens[nameIdx].value;
        exportedBindings.push({ local: fnName, exported: fnName });
        edits.push({ start: tok.start, end: nextTok.start, text: '' });
        i = nameIdx + 1;
        continue;
      }

      // export class Name
      if (nextTok.type === 'ident' && nextTok.value === 'class') {
        const nameIdx = nextSigIndex(tokens, nextIdx + 1);
        if (tokens[nameIdx]?.type !== 'ident') {
          throw new Error(`[${moduleId}] Expected class name after "export class"`);
        }
        const className = tokens[nameIdx].value;
        exportedBindings.push({ local: className, exported: className });
        edits.push({ start: tok.start, end: nextTok.start, text: '' });
        i = nameIdx + 1;
        continue;
      }

      // export const / let / var Name = ...
      if (
        nextTok.type === 'ident' &&
        (nextTok.value === 'const' || nextTok.value === 'let' || nextTok.value === 'var')
      ) {
        const nameIdx = nextSigIndex(tokens, nextIdx + 1);
        if (tokens[nameIdx]?.type !== 'ident') {
          throw new Error(`[${moduleId}] Expected identifier after "export ${nextTok.value}"`);
        }
        const varName = tokens[nameIdx].value;
        exportedBindings.push({ local: varName, exported: varName });
        edits.push({ start: tok.start, end: nextTok.start, text: '' });
        i = nameIdx + 1;
        continue;
      }

      // export { a, b as c } [from 'spec'];
      if (nextTok.type === 'punct' && nextTok.value === '{') {
        const parsed = parseNamedList(tokens, nextIdx);
        let cur = nextSigIndex(tokens, parsed.closeBraceIdx + 1);
        if (tokens[cur]?.type === 'ident' && tokens[cur].value === 'from') {
          cur = nextSigIndex(tokens, cur + 1);
          if (tokens[cur]?.type !== 'string') {
            throw new Error(`[${moduleId}] Expected specifier string after "export { ... } from"`);
          }
          const spec = unquoteJsString(tokens[cur].value);
          const after = consumeOptionalSemicolon(tokens, cur + 1);
          const stmtEnd = tokens[after - 1].end;
          tempCounter += 1;
          const tmp = `__reexp_${tempCounter}`;
          const assigns = parsed.items
            .map(({ imported, local }) => `__exports.${local} = ${tmp}.${imported};`)
            .join(' ');
          edits.push({
            start: tok.start,
            end: stmtEnd,
            text: `const ${tmp} = __require(${JSON.stringify(spec)}); ${assigns}`,
          });
          i = after;
          continue;
        }

        const after = consumeOptionalSemicolon(tokens, parsed.closeBraceIdx + 1);
        const stmtEnd = tokens[after - 1].end;
        for (const { imported, local } of parsed.items) {
          exportedBindings.push({ local: imported, exported: local });
        }
        edits.push({ start: tok.start, end: stmtEnd, text: '' });
        i = after;
        continue;
      }

      // export * from 'spec';
      if (nextTok.type === 'punct' && nextTok.value === '*') {
        let cur = nextSigIndex(tokens, nextIdx + 1);
        if (tokens[cur]?.type !== 'ident' || tokens[cur].value !== 'from') {
          throw new Error(`[${moduleId}] Expected "from" after "export *"`);
        }
        cur = nextSigIndex(tokens, cur + 1);
        if (tokens[cur]?.type !== 'string') {
          throw new Error(`[${moduleId}] Expected specifier string after "export * from"`);
        }
        const spec = unquoteJsString(tokens[cur].value);
        const after = consumeOptionalSemicolon(tokens, cur + 1);
        const stmtEnd = tokens[after - 1].end;
        edits.push({
          start: tok.start,
          end: stmtEnd,
          text: `Object.assign(__exports, __require(${JSON.stringify(spec)}));`,
        });
        i = after;
        continue;
      }

      throw new Error(`[${moduleId}] Unsupported export syntax near offset ${tok.start}`);
    }

    i += 1;
  }

  // Apply edits from start to end
  let transformed = '';
  let cursor = 0;
  for (const edit of edits) {
    transformed += source.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  transformed += source.slice(cursor);

  if (exportedBindings.length > 0) {
    const exportLines = exportedBindings.map(
      ({ local, exported }) => `  __exports.${exported} = ${local};`,
    );
    transformed += `\n\n  // Module exports\n${exportLines.join('\n')}\n`;
  }

  return transformed;
}

/**
 * Lexer check: ensure zero raw `import` / `export` statements leaked outside strings/comments.
 */
function assertNoLeakedEsmSyntax(bundledJs) {
  const tokens = scanJsTokens(bundledJs);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.type !== 'ident') continue;
    if (tok.value !== 'import' && tok.value !== 'export') continue;
    const prev = prevSigToken(tokens, i);
    // Allow property accesses like `obj.export` or object keys `{ export: ... }`
    if (prev?.value === '.') continue;
    const nextIdx = nextSigIndex(tokens, i + 1);
    const nextTok = tokens[nextIdx];
    if (nextTok?.type === 'punct' && nextTok.value === ':') continue;
    throw new Error(
      `Leaked ES module keyword "${tok.value}" found in standalone bundle at offset ${tok.start}`,
    );
  }
}

function validateAllJsSyntax() {
  const serverPath = path.join(ROOT_DIR, 'server.mjs');
  const publicJsFiles = collectFilesRecursive(PUBLIC_JS_DIR, (f) => f.endsWith('.js'));
  const toCheck = [serverPath, ...publicJsFiles];

  for (const filePath of toCheck) {
    try {
      execFileSync(process.execPath, ['--check', filePath], { stdio: 'pipe' });
    } catch (err) {
      const stderr = err?.stderr ? String(err.stderr) : String(err);
      throw new Error(`Syntax check failed for ${path.relative(ROOT_DIR, filePath)}:\n${stderr}`);
    }
  }

  // Verify TOPOLOGICAL_MODULES covers every JS file under public/js/
  const discoveredIds = new Set(
    publicJsFiles.map((f) => toPosixPath(path.relative(PUBLIC_JS_DIR, f))),
  );
  const expectedIds = new Set(TOPOLOGICAL_MODULES);
  for (const id of discoveredIds) {
    if (!expectedIds.has(id)) {
      throw new Error(`Module "${id}" exists in public/js/ but is missing from TOPOLOGICAL_MODULES`);
    }
  }
  for (const id of expectedIds) {
    if (!discoveredIds.has(id)) {
      throw new Error(`Module "${id}" listed in TOPOLOGICAL_MODULES was not found in public/js/`);
    }
  }

  return toCheck.length;
}

function buildStandaloneBundleJs() {
  const chunks = [];
  chunks.push(`/* 综合 Lab 练习站 — Self-Contained Offline Bundle (file:// compatible) */`);
  chunks.push(`(function (globalObj) {`);
  chunks.push(`  'use strict';`);
  chunks.push(`  const __LAB_MODULES__ = Object.create(null);`);
  chunks.push(`  if (globalObj) {`);
  chunks.push(`    globalObj.__LAB_MODULES__ = __LAB_MODULES__;`);
  chunks.push(`  }`);
  chunks.push(``);
  chunks.push(`  function __labResolveModule(fromId, specifier) {`);
  chunks.push(`    const clean = String(specifier || '').split(/[?#]/)[0];`);
  chunks.push(`    if (clean in __LAB_MODULES__) return clean;`);
  chunks.push(`    const baseParts = String(fromId || '').split('/');`);
  chunks.push(`    baseParts.pop();`);
  chunks.push(`    for (const part of clean.split('/')) {`);
  chunks.push(`      if (!part || part === '.') continue;`);
  chunks.push(`      if (part === '..') baseParts.pop();`);
  chunks.push(`      else baseParts.push(part);`);
  chunks.push(`    }`);
  chunks.push(`    return baseParts.join('/');`);
  chunks.push(`  }`);
  chunks.push(``);
  chunks.push(`  function __labRequire(fromId, specifier) {`);
  chunks.push(`    const resolved = __labResolveModule(fromId, specifier);`);
  chunks.push(`    if (!(resolved in __LAB_MODULES__)) {`);
  chunks.push(`      throw new Error('Standalone bundle missing module: ' + resolved + ' (from ' + fromId + ')');`);
  chunks.push(`    }`);
  chunks.push(`    return __LAB_MODULES__[resolved];`);
  chunks.push(`  }`);
  chunks.push(``);
  chunks.push(`  function __labDynamicImport(fromId, specifier) {`);
  chunks.push(`    try {`);
  chunks.push(`      return Promise.resolve(__labRequire(fromId, specifier));`);
  chunks.push(`    } catch (err) {`);
  chunks.push(`      return Promise.reject(err);`);
  chunks.push(`    }`);
  chunks.push(`  }`);
  chunks.push(``);
  chunks.push(`  function __labDefine(id, factory) {`);
  chunks.push(`    const exports = {};`);
  chunks.push(`    __LAB_MODULES__[id] = exports;`);
  chunks.push(`    factory(`);
  chunks.push(`      exports,`);
  chunks.push(`      function (spec) { return __labRequire(id, spec); },`);
  chunks.push(`      function (spec) { return __labDynamicImport(id, spec); }`);
  chunks.push(`    );`);
  chunks.push(`  }`);
  chunks.push(``);

  for (const moduleId of TOPOLOGICAL_MODULES) {
    const absPath = path.join(PUBLIC_JS_DIR, ...moduleId.split('/'));
    const rawSource = fs.readFileSync(absPath, 'utf8');
    const transformed = transformModuleSource(moduleId, rawSource);

    chunks.push(`  // ===== Module: ${moduleId} =====`);
    if (moduleId === 'app.js') {
      // Guard DOM bootstrap when smoke-tested in headless Node vm without a DOM,
      // while running immediately in all browser environments (including file://).
      chunks.push(`  __labDefine(${JSON.stringify(moduleId)}, function (__exports, __require, __dynamicImport) {`);
      chunks.push(`    if (typeof document === 'undefined') {`);
      chunks.push(`      __exports.__skippedDomBootstrap = true;`);
      chunks.push(`      return;`);
      chunks.push(`    }`);
      chunks.push(transformed);
      chunks.push(`  });`);
    } else {
      chunks.push(`  __labDefine(${JSON.stringify(moduleId)}, function (__exports, __require, __dynamicImport) {`);
      chunks.push(transformed);
      chunks.push(`  });`);
    }
    chunks.push(``);
  }

  chunks.push(`})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);`);

  // Escape any closing </script tags inside JS strings/comments for HTML safety
  const rawBundle = chunks.join('\n');
  const safeBundle = rawBundle.replace(/<\/(script)/gi, '<\\/$1');
  return safeBundle;
}

function selfVerifyBundle(bundledJs) {
  // 1. Ensure no closing </script tag appears anywhere in the inline script
  if (/<\/script/i.test(bundledJs)) {
    throw new Error('Standalone bundle contains an unescaped </script sequence');
  }

  // 2. Lexer check: zero leaked raw import / export statements
  assertNoLeakedEsmSyntax(bundledJs);

  // 3. Parse as classic script via V8 vm.Script (fails immediately on syntax or leaked ESM)
  const script = new vm.Script(bundledJs, { filename: 'lab-standalone.bundle.js' });

  // 4. Execute in an isolated Node vm context (no DOM) to verify every registered module
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Date,
    Math,
    JSON,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    RegExp,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Symbol,
    Intl,
    encodeURIComponent,
    decodeURIComponent,
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  script.runInContext(ctx, { timeout: 5000 });

  const registry = sandbox.__LAB_MODULES__;
  if (!registry || typeof registry !== 'object') {
    throw new Error('Standalone bundle did not initialize __LAB_MODULES__');
  }

  for (const moduleId of TOPOLOGICAL_MODULES) {
    if (!(moduleId in registry)) {
      throw new Error(`Standalone bundle failed to register module: ${moduleId}`);
    }
  }

  for (const [moduleId, exportNames] of Object.entries(EXPECTED_EXPORTS)) {
    const mod = registry[moduleId];
    for (const exportName of exportNames) {
      if (!(exportName in mod) || mod[exportName] === undefined) {
        throw new Error(`Standalone bundle module "${moduleId}" missing export "${exportName}"`);
      }
    }
  }

  // 5. Real runtime smoke check on bundled engines inside the VM
  const { GitRepository } = registry['git/git-engine.js'];
  const { GIT_MISSIONS } = registry['git/git-missions.js'];
  const { GpuTrainingSimulator } = registry['gpu/gpu-engine.js'];
  const { GPU_MISSIONS } = registry['gpu/gpu-missions.js'];

  if (!Array.isArray(GIT_MISSIONS) || GIT_MISSIONS.length < 10) {
    throw new Error(`Expected >= 10 GIT_MISSIONS, got ${GIT_MISSIONS?.length}`);
  }
  if (!Array.isArray(GPU_MISSIONS) || GPU_MISSIONS.length < 5) {
    throw new Error(`Expected >= 5 GPU_MISSIONS, got ${GPU_MISSIONS?.length}`);
  }

  const repo = new GitRepository();
  const statusRes = repo.exec('git status');
  if (!statusRes || statusRes.ok !== true || !Array.isArray(statusRes.lines)) {
    throw new Error('Bundled GitRepository smoke test failed');
  }

  const sim = new GpuTrainingSimulator();
  const snap = sim.getSnapshot();
  if (!snap || typeof snap.memory?.totalGB !== 'number') {
    throw new Error('Bundled GpuTrainingSimulator smoke test failed');
  }
}

function buildStandaloneHtml(bundledJs) {
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');

  // Replace each stylesheet link with an inline <style> block
  for (const { href, relPath } of INLINE_STYLESHEETS) {
    const cssPath = path.join(PUBLIC_DIR, ...relPath.split('/'));
    const cssContent = fs.readFileSync(cssPath, 'utf8').replace(/<\/(style)/gi, '<\\/$1');
    const escapedHref = href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp(`<link\\s+rel="stylesheet"\\s+href="${escapedHref}"\\s*\\/?>`, 'i');
    if (!linkRe.test(html)) {
      throw new Error(`Could not find stylesheet link "${href}" in public/index.html`);
    }
    html = html.replace(
      linkRe,
      () => `<style data-inline-source="${relPath}">\n${cssContent}\n  </style>`,
    );
  }

  // Replace the module entry script with our classic inline <script> bundle
  const scriptRe = /<script\s+type="module"\s+src="\.\/js\/app\.js"\s*><\/script>/i;
  if (!scriptRe.test(html)) {
    throw new Error('Could not find <script type="module" src="./js/app.js"></script> in public/index.html');
  }
  html = html.replace(scriptRe, () => `<script>\n${bundledJs}\n  </script>`);

  // Sanity-check the resulting standalone HTML is 100% self-contained
  if (/<link\s+[^>]*rel=["']stylesheet["']/i.test(html)) {
    throw new Error('Standalone HTML still contains an external stylesheet <link>');
  }
  if (/<script\s+[^>]*\bsrc=/i.test(html)) {
    throw new Error('Standalone HTML still contains an external <script src=...>');
  }
  if (/<script\s+[^>]*type=["']module["']/i.test(html)) {
    throw new Error('Standalone HTML must not use <script type="module"> for file:// compatibility');
  }

  return html;
}

function copyLauncherWithCrlf() {
  if (!fs.existsSync(LAUNCHER_SRC_PATH)) {
    throw new Error(`Desktop launcher not found at ${LAUNCHER_SRC_PATH}`);
  }
  const raw = fs.readFileSync(LAUNCHER_SRC_PATH, 'utf8');
  const normalized = raw.replace(/\r?\n/g, '\r\n');
  if (normalized !== raw) {
    fs.writeFileSync(LAUNCHER_SRC_PATH, normalized, 'utf8');
  }
  fs.writeFileSync(LAUNCHER_DIST_PATH, normalized, 'utf8');
}

function generateManifest(pkg) {
  const allDistFiles = collectFilesRecursive(DIST_DIR, (f) => path.resolve(f) !== path.resolve(MANIFEST_PATH));
  const files = allDistFiles.map((absPath) => {
    const buf = fs.readFileSync(absPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      path: toPosixPath(path.relative(DIST_DIR, absPath)),
      bytes: buf.byteLength,
      sha256,
    };
  });

  files.sort((a, b) => a.path.localeCompare(b.path));

  const manifest = {
    name: pkg.name,
    version: pkg.version,
    builtAt: new Date().toISOString(),
    files,
  };

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function main() {
  const startTime = Date.now();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));

  // 1. Validate syntax across server.mjs and public/js/**/*.js
  const checkedCount = validateAllJsSyntax();

  // 2. Clean dist/ and copy static site to dist/site/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_SITE_DIR, { recursive: true });
  fs.cpSync(PUBLIC_DIR, DIST_SITE_DIR, { recursive: true });

  // 3. Bundle & self-verify standalone offline HTML
  const bundledJs = buildStandaloneBundleJs();
  selfVerifyBundle(bundledJs);
  const standaloneHtml = buildStandaloneHtml(bundledJs);
  fs.writeFileSync(STANDALONE_HTML_PATH, standaloneHtml, 'utf8');

  // 4. Copy Windows desktop launcher to dist/
  copyLauncherWithCrlf();

  // 5. Generate dist/build-manifest.json
  const manifest = generateManifest(pkg);

  const elapsedMs = Date.now() - startTime;
  const standaloneBytes = Buffer.byteLength(standaloneHtml, 'utf8');
  const totalBytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0);

  console.log(`[build] ${pkg.name} v${pkg.version} — production build succeeded in ${elapsedMs} ms`);
  console.log(`[build] Syntax validated: ${checkedCount} JS/MJS files (0 errors)`);
  console.log(`[build] Standalone bundle verified: ${TOPOLOGICAL_MODULES.length} modules registered & smoke-tested`);
  console.log(`[build] Artifacts written to dist/ (${manifest.files.length} files, ${formatSize(totalBytes)} total):`);
  console.log(`        - dist/site/                    (static deployable site)`);
  console.log(`        - dist/lab-standalone.html      (${formatSize(standaloneBytes)}, single-file offline)`);
  console.log(`        - dist/${LAUNCHER_NAME}  (Windows desktop launcher)`);
  console.log(`        - dist/build-manifest.json      (SHA-256 manifest)`);
}

try {
  main();
} catch (err) {
  console.error(`[build] FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
