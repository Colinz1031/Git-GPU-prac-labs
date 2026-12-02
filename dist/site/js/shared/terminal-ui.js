/**
 * Reusable Interactive Terminal UI Component
 * Zero-dependency ES Module matching `.term-*` classes in `public/styles/main.css`.
 */

const MAX_OUTPUT_LINES = 1500;
const MAX_HISTORY_ENTRIES = 200;
const HTML_TAG_RE = /<\/?[a-z][^>]*>/i;

/**
 * Safely escape plain text for HTML insertion.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function addClasses(el, cls) {
  if (!cls) return;
  const parts = String(cls).trim().split(/\s+/);
  for (const part of parts) {
    if (part) el.classList.add(part);
  }
}

function applyPromptContent(el, htmlOrText) {
  const value = String(htmlOrText ?? '$ ');
  if (HTML_TAG_RE.test(value)) {
    el.innerHTML = value;
  } else {
    el.textContent = value;
  }
}

function computeCommonPrefix(strings) {
  if (!strings.length) return '';
  let prefix = strings[0];
  for (let i = 1; i < strings.length; i += 1) {
    const current = strings[i];
    let j = 0;
    const limit = Math.min(prefix.length, current.length);
    while (j < limit && prefix[j] === current[j]) {
      j += 1;
    }
    prefix = prefix.slice(0, j);
    if (!prefix) break;
  }
  return prefix;
}

function resolveCandidate(baseInput, candidate) {
  const cand = String(candidate ?? '');
  if (!cand) return baseInput;

  const lowerBase = baseInput.toLowerCase();
  const lowerCand = cand.toLowerCase();

  if (!baseInput.trim() || lowerCand.startsWith(lowerBase)) {
    return cand;
  }

  const lastSpace = baseInput.lastIndexOf(' ');
  if (lastSpace !== -1) {
    const prefix = baseInput.slice(0, lastSpace + 1);
    const lastToken = baseInput.slice(lastSpace + 1);
    if (!lastToken || lowerCand.startsWith(lastToken.toLowerCase())) {
      return prefix + cand;
    }
  }

  return cand;
}

/**
 * Create an interactive terminal mounted inside `container`.
 *
 * @param {HTMLElement} container
 * @param {object} [options]
 * @param {() => string} [options.promptFn]
 * @param {(cmd: string) => any} [options.onCommand]
 * @param {(input: string) => string[]} [options.onAutocomplete]
 * @param {() => void} [options.onInterrupt]
 * @param {Array<string | { text?: string, html?: string, cls?: string }>} [options.welcomeLines]
 * @param {string} [options.placeholder]
 */
export function createTerminal(container, options = {}) {
  if (!container) {
    throw new Error('createTerminal requires a valid DOM container element.');
  }

  const {
    promptFn = () => '$ ',
    onCommand = () => '',
    onAutocomplete = () => [],
    onInterrupt = () => {},
    welcomeLines = [],
    placeholder = '输入命令并按回车...',
  } = options;

  let destroyed = false;
  let liveLineEl = null;
  let promptUpdatedManually = false;
  let currentPromptValue = typeof promptFn === 'function' ? promptFn() : String(promptFn ?? '$ ');

  // History state
  const history = [];
  let historyIndex = 0;
  let draftInput = '';

  // Autocomplete state
  let acState = {
    active: false,
    baseInput: '',
    candidates: [],
    resolved: [],
    index: -1,
  };

  // Build DOM structure matching `.term-*` classes in main.css
  container.innerHTML = '';

  const rootEl = document.createElement('div');
  rootEl.className = 'term-root';

  const outputEl = document.createElement('div');
  outputEl.className = 'term-output';
  outputEl.setAttribute('role', 'log');
  outputEl.setAttribute('aria-live', 'polite');

  const suggestionsEl = document.createElement('div');
  suggestionsEl.className = 'term-suggestions';
  suggestionsEl.hidden = true;

  const inputRowEl = document.createElement('div');
  inputRowEl.className = 'term-input-row';

  const promptEl = document.createElement('span');
  promptEl.className = 'term-prompt';
  applyPromptContent(promptEl, currentPromptValue);

  const inputWrapEl = document.createElement('div');
  inputWrapEl.className = 'term-input-wrap';

  const inputEl = document.createElement('input');
  inputEl.type = 'text';
  inputEl.className = 'term-input';
  inputEl.placeholder = placeholder;
  inputEl.autocomplete = 'off';
  inputEl.autocorrect = 'off';
  inputEl.autocapitalize = 'off';
  inputEl.spellcheck = false;
  inputEl.setAttribute('aria-label', '终端命令输入');

  const inlineHintEl = document.createElement('span');
  inlineHintEl.className = 'term-inline-hint';
  inlineHintEl.textContent = 'Tab 补全 · ↑↓ 历史';

  inputWrapEl.appendChild(inputEl);
  inputWrapEl.appendChild(inlineHintEl);
  inputRowEl.appendChild(promptEl);
  inputRowEl.appendChild(inputWrapEl);

  rootEl.appendChild(outputEl);
  rootEl.appendChild(suggestionsEl);
  rootEl.appendChild(inputRowEl);
  container.appendChild(rootEl);

  function scrollToBottom() {
    if (destroyed) return;
    outputEl.scrollTop = outputEl.scrollHeight;
  }

  function trimOutputIfNeeded() {
    while (outputEl.childElementCount > MAX_OUTPUT_LINES) {
      const first = outputEl.firstElementChild;
      if (!first || first === liveLineEl) break;
      outputEl.removeChild(first);
    }
  }

  function updateInlineHint() {
    if (acState.active && acState.candidates.length > 0) {
      inlineHintEl.textContent = `Tab 切换 (${acState.index >= 0 ? acState.index + 1 : 0}/${acState.candidates.length})`;
      inlineHintEl.style.display = '';
      return;
    }
    if (inputEl.value.length > 0) {
      inlineHintEl.style.display = 'none';
    } else {
      inlineHintEl.textContent = 'Tab 补全 · ↑↓ 历史';
      inlineHintEl.style.display = '';
    }
  }

  function hideSuggestions() {
    acState = {
      active: false,
      baseInput: '',
      candidates: [],
      resolved: [],
      index: -1,
    };
    suggestionsEl.innerHTML = '';
    suggestionsEl.hidden = true;
    updateInlineHint();
  }

  function renderSuggestions() {
    if (!acState.active || acState.candidates.length === 0) {
      suggestionsEl.hidden = true;
      suggestionsEl.innerHTML = '';
      updateInlineHint();
      return;
    }

    suggestionsEl.innerHTML = '';

    const label = document.createElement('span');
    label.className = 'term-suggestions-label';
    label.textContent = `补全候选 (${acState.candidates.length}):`;
    suggestionsEl.appendChild(label);

    acState.candidates.forEach((cand, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'term-suggestion-item';
      if (idx === acState.index) {
        btn.classList.add('active');
      }
      btn.textContent = cand;
      btn.dataset.acIndex = String(idx);
      suggestionsEl.appendChild(btn);
    });

    suggestionsEl.hidden = false;
    updateInlineHint();
  }

  function setInputValue(val) {
    inputEl.value = val;
    const len = val.length;
    try {
      inputEl.setSelectionRange(len, len);
    } catch {
      // Ignore if input is not focusable/visible yet
    }
    updateInlineHint();
  }

  function appendLine(cls = '') {
    const lineEl = document.createElement('div');
    lineEl.className = 'term-line';
    addClasses(lineEl, cls);
    outputEl.appendChild(lineEl);
    trimOutputIfNeeded();
    return lineEl;
  }

  function print(text = '', cls = '') {
    if (destroyed) return null;
    const lineEl = appendLine(cls);
    lineEl.textContent = String(text ?? '');
    scrollToBottom();
    return lineEl;
  }

  function printHTML(html = '', cls = '') {
    if (destroyed) return null;
    const lineEl = appendLine(cls);
    lineEl.innerHTML = String(html ?? '');
    scrollToBottom();
    return lineEl;
  }

  function startLiveLine(text = '', cls = '') {
    if (destroyed) return null;
    if (liveLineEl) {
      liveLineEl.classList.remove('is-live');
    }
    const lineEl = appendLine('live is-live');
    addClasses(lineEl, cls);
    lineEl.textContent = String(text ?? '');
    liveLineEl = lineEl;
    scrollToBottom();
    return lineEl;
  }

  function updateLastLine(text = '', cls) {
    if (destroyed) return null;
    let target = liveLineEl && liveLineEl.parentNode === outputEl ? liveLineEl : outputEl.lastElementChild;
    if (!target) {
      return startLiveLine(text, cls || '');
    }
    if (cls !== undefined) {
      const isLive = target === liveLineEl;
      target.className = isLive ? 'term-line live is-live' : 'term-line';
      addClasses(target, cls);
    }
    target.textContent = String(text ?? '');
    scrollToBottom();
    return target;
  }

  function endLiveLine(finalText, cls) {
    if (destroyed) return;
    if (liveLineEl && liveLineEl.parentNode === outputEl) {
      if (finalText !== undefined) {
        liveLineEl.textContent = String(finalText);
      }
      if (cls !== undefined) {
        liveLineEl.className = 'term-line';
        addClasses(liveLineEl, cls);
      } else {
        liveLineEl.classList.remove('is-live');
      }
    }
    liveLineEl = null;
    scrollToBottom();
  }

  function clear() {
    if (destroyed) return;
    outputEl.innerHTML = '';
    liveLineEl = null;
  }

  function setPrompt(htmlOrText) {
    if (destroyed) return;
    promptUpdatedManually = true;
    currentPromptValue = String(htmlOrText ?? '$ ');
    applyPromptContent(promptEl, currentPromptValue);
  }

  function refreshPromptFromFn() {
    if (destroyed || typeof promptFn !== 'function') return;
    try {
      const next = promptFn();
      if (next !== undefined && next !== null) {
        currentPromptValue = String(next);
        applyPromptContent(promptEl, currentPromptValue);
      }
    } catch {
      // Keep previous prompt if promptFn throws
    }
  }

  function echoCommandLine(cmdText, suffixHtml = '') {
    const lineEl = appendLine('cmd');
    const echoPromptEl = document.createElement('span');
    echoPromptEl.className = 'term-echo-prompt';
    applyPromptContent(echoPromptEl, currentPromptValue);

    const echoCmdEl = document.createElement('span');
    echoCmdEl.className = 'term-echo-cmd';
    echoCmdEl.textContent = cmdText;

    lineEl.appendChild(echoPromptEl);
    lineEl.appendChild(echoCmdEl);

    if (suffixHtml) {
      const suffixSpan = document.createElement('span');
      suffixSpan.innerHTML = suffixHtml;
      lineEl.appendChild(suffixSpan);
    }

    scrollToBottom();
  }

  function renderLineEntries(entries, defaultCls = '') {
    for (const item of entries) {
      if (typeof item === 'string') {
        print(item, defaultCls);
      } else if (item && typeof item === 'object') {
        const itemCls = item.cls || item.className || defaultCls;
        if (item.html !== undefined) {
          printHTML(item.html, itemCls);
        } else if (item.text !== undefined) {
          print(item.text, itemCls);
        }
      }
    }
  }

  function renderCommandResult(result) {
    if (destroyed || result === undefined || result === null || result === '') return;

    if (typeof result === 'string') {
      print(result);
      return;
    }

    if (Array.isArray(result)) {
      renderLineEntries(result);
      return;
    }

    if (typeof result === 'object') {
      if (result.clear) {
        clear();
      }
      const cls = result.cls || result.className || (result.ok === false ? 'error' : '');
      if (Array.isArray(result.lines)) {
        renderLineEntries(result.lines, cls);
      } else if (result.html !== undefined && result.html !== '') {
        printHTML(result.html, cls);
      } else if (typeof result.output === 'string' && result.output !== '') {
        print(result.output, cls);
      } else if (typeof result.text === 'string' && result.text !== '') {
        print(result.text, cls);
      } else if (typeof result.error === 'string' && result.error !== '') {
        print(result.error, 'error');
      }
    }
  }

  function runCommand(cmd) {
    if (destroyed) return Promise.resolve();
    const raw = String(cmd ?? '');
    const trimmed = raw.trim();

    hideSuggestions();
    echoCommandLine(raw);

    if (!trimmed) {
      refreshPromptFromFn();
      return Promise.resolve('');
    }

    if (history.length === 0 || history[history.length - 1] !== trimmed) {
      history.push(trimmed);
      if (history.length > MAX_HISTORY_ENTRIES) {
        history.shift();
      }
    }
    historyIndex = history.length;
    draftInput = '';

    promptUpdatedManually = false;

    try {
      const outcome = onCommand(trimmed);
      if (outcome && typeof outcome.then === 'function') {
        return outcome
          .then((resolved) => {
            renderCommandResult(resolved);
            if (!promptUpdatedManually) {
              refreshPromptFromFn();
            }
            return resolved;
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            print(`命令执行出错: ${msg}`, 'error');
            if (!promptUpdatedManually) {
              refreshPromptFromFn();
            }
          });
      }
      renderCommandResult(outcome);
      if (!promptUpdatedManually) {
        refreshPromptFromFn();
      }
      return Promise.resolve(outcome);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      print(`命令执行出错: ${msg}`, 'error');
      if (!promptUpdatedManually) {
        refreshPromptFromFn();
      }
      return Promise.resolve();
    }
  }

  function handleAutocomplete(reverse = false) {
    if (acState.active && acState.resolved.length > 0) {
      const count = acState.resolved.length;
      if (reverse) {
        acState.index = acState.index <= 0 ? count - 1 : acState.index - 1;
      } else {
        acState.index = (acState.index + 1) % count;
      }
      setInputValue(acState.resolved[acState.index]);
      renderSuggestions();
      return;
    }

    const currentInput = inputEl.value;
    let rawMatches = [];
    try {
      const res = typeof onAutocomplete === 'function' ? onAutocomplete(currentInput) : [];
      if (Array.isArray(res)) {
        rawMatches = res
          .map((item) => String(item ?? '').trim())
          .filter(Boolean);
      }
    } catch {
      rawMatches = [];
    }

    // Deduplicate while preserving order
    const seen = new Set();
    const candidates = [];
    for (const m of rawMatches) {
      if (!seen.has(m)) {
        seen.add(m);
        candidates.push(m);
      }
    }

    if (candidates.length === 0) {
      hideSuggestions();
      return;
    }

    const resolved = candidates.map((cand) => resolveCandidate(currentInput, cand));

    if (resolved.length === 1) {
      setInputValue(resolved[0]);
      hideSuggestions();
      return;
    }

    const commonPrefix = computeCommonPrefix(resolved);
    acState = {
      active: true,
      baseInput: currentInput,
      candidates,
      resolved,
      index: -1,
    };

    if (commonPrefix.length > currentInput.length) {
      setInputValue(commonPrefix);
      renderSuggestions();
    } else {
      acState.index = reverse ? resolved.length - 1 : 0;
      setInputValue(resolved[acState.index]);
      renderSuggestions();
    }
  }

  function hasActiveSelection() {
    if (inputEl.selectionStart !== inputEl.selectionEnd) {
      return true;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString()) {
      return false;
    }
    return rootEl.contains(sel.anchorNode) || rootEl.contains(sel.focusNode);
  }

  // Event Handlers
  function onKeyDown(e) {
    if (destroyed) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      const val = inputEl.value;
      setInputValue('');
      runCommand(val);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      handleAutocomplete(e.shiftKey);
      return;
    }

    if (e.key === 'Escape') {
      if (acState.active) {
        e.preventDefault();
        hideSuggestions();
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      hideSuggestions();
      if (history.length === 0) return;
      if (historyIndex === history.length) {
        draftInput = inputEl.value;
      }
      if (historyIndex > 0) {
        historyIndex -= 1;
        setInputValue(history[historyIndex]);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      hideSuggestions();
      if (historyIndex < history.length) {
        historyIndex += 1;
        setInputValue(historyIndex === history.length ? draftInput : history[historyIndex]);
      }
      return;
    }

    if (e.ctrlKey && !e.altKey && !e.metaKey) {
      const keyLower = e.key.toLowerCase();
      if (keyLower === 'c') {
        if (hasActiveSelection()) {
          return;
        }
        e.preventDefault();
        hideSuggestions();
        echoCommandLine(inputEl.value, '<span style="color:#f87171;">^C</span>');
        setInputValue('');
        historyIndex = history.length;
        draftInput = '';
        try {
          onInterrupt();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          print(`中断回调出错: ${msg}`, 'error');
        }
        refreshPromptFromFn();
        return;
      }

      if (keyLower === 'l') {
        e.preventDefault();
        clear();
        focus();
      }
    }
  }

  function onInput() {
    if (acState.active) {
      hideSuggestions();
    } else {
      updateInlineHint();
    }
  }

  function onSuggestionsClick(e) {
    const btn = e.target.closest('.term-suggestion-item');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = Number(btn.dataset.acIndex);
    if (Number.isInteger(idx) && acState.resolved[idx] !== undefined) {
      setInputValue(acState.resolved[idx]);
    }
    hideSuggestions();
    focus();
  }

  function onRootClick(e) {
    if (e.target.closest('.term-suggestion-item')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().length > 0) {
      return;
    }
    focus();
  }

  function focus() {
    if (destroyed) return;
    inputEl.focus();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    inputEl.removeEventListener('keydown', onKeyDown);
    inputEl.removeEventListener('input', onInput);
    suggestionsEl.removeEventListener('click', onSuggestionsClick);
    rootEl.removeEventListener('click', onRootClick);
    liveLineEl = null;
    container.innerHTML = '';
  }

  inputEl.addEventListener('keydown', onKeyDown);
  inputEl.addEventListener('input', onInput);
  suggestionsEl.addEventListener('click', onSuggestionsClick);
  rootEl.addEventListener('click', onRootClick);

  // Print welcome lines if provided
  if (Array.isArray(welcomeLines)) {
    for (const line of welcomeLines) {
      if (typeof line === 'string') {
        print(line, 'muted');
      } else if (line && typeof line === 'object') {
        if (line.html !== undefined) {
          printHTML(line.html, line.cls || line.className || '');
        } else {
          print(line.text ?? '', line.cls || line.className || 'muted');
        }
      }
    }
  }

  updateInlineHint();

  return {
    print,
    printHTML,
    startLiveLine,
    updateLastLine,
    endLiveLine,
    clear,
    setPrompt,
    runCommand,
    focus,
    destroy,
  };
}
