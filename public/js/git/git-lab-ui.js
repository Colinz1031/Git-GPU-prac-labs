/**
 * Git 实战 Lab — Interactive 3-Pane IDE Git Workbench UI
 * Zero external dependencies. Pure ES Module.
 *
 * Imports:
 * - createTerminal from ../shared/terminal-ui.js
 * - GIT_MISSIONS, evaluateMission from ./git-missions.js
 * - renderCommitGraph from ./git-graph.js
 */

import { createTerminal } from '../shared/terminal-ui.js';
import { GIT_MISSIONS, evaluateMission } from './git-missions.js';
import { renderCommitGraph } from './git-graph.js';

const LOCAL_STORAGE_FALLBACK_KEY = 'git_lab_completed_v1';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineCode(str) {
  return escapeHtml(str).replace(/`([^`]+)`/g, '<code>$1</code>');
}

function quoteArg(arg) {
  const s = String(arg ?? '');
  if (!s) return '""';
  if (/[\s"'$`\\]/.test(s)) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

function difficultyClass(diff) {
  const s = String(diff ?? '').toLowerCase();
  if (s.includes('入门') || s.includes('easy') || s.includes('基础')) return 'is-easy';
  if (s.includes('进阶') || s.includes('medium') || s.includes('中级')) return 'is-medium';
  if (s.includes('挑战') || s.includes('hard') || s.includes('高级') || s.includes('困难')) return 'is-hard';
  if (s.includes('实战') || s.includes('expert')) return 'is-expert';
  if (s.includes('沙盒') || s.includes('sandbox') || s.includes('自由')) return 'is-sandbox';
  return 'is-medium';
}

function formatCommitTime(ts) {
  if (!ts) return '';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  if (Number.isNaN(d.getTime())) return String(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const CONFLICT_MARKER_RE = /^<<<<<<< |^=======$|^>>>>>>> /m;

function hasConflictMarkers(text) {
  if (typeof text !== 'string') return false;
  return CONFLICT_MARKER_RE.test(text);
}

function normalizeDiffLines(diffResult) {
  if (!diffResult) return [];
  if (Array.isArray(diffResult)) return diffResult;
  if (Array.isArray(diffResult.lines)) return diffResult.lines;
  return [];
}

function isAddedStatus(status) {
  return status === 'A' || status === 'added';
}

function isDeletedStatus(status) {
  return status === 'D' || status === 'deleted';
}

function renderUnifiedDiffTable(diffOrLines, emptyText = '当前文件没有差异。') {
  const lines = normalizeDiffLines(diffOrLines);
  if (lines.length === 0) {
    return `<div class="git-editor-empty"><span>${escapeHtml(emptyText)}</span></div>`;
  }

  let oldCursor = 0;
  let newCursor = 0;

  const rowsHtml = lines
    .map((entry) => {
      const rawType = entry?.type || 'ctx';
      const rawLine = String(entry?.text ?? entry?.line ?? '');
      let sign = ' ';
      let rowCls = 'is-ctx';
      let oldNum = entry?.oldLine ?? entry?.oldNum;
      let newNum = entry?.newLine ?? entry?.newNum;

      if (rawType === 'hdr' || rawType === 'hunk' || rawType === 'meta') {
        rowCls = 'is-hdr';
        const m = rawLine.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (m) {
          oldCursor = Number(m[1]) - 1;
          newCursor = Number(m[2]) - 1;
        }
        return `<tr class="git-diff-row ${rowCls}"><td class="git-diff-ln"></td><td class="git-diff-ln"></td><td class="git-diff-sign"></td><td class="git-diff-code">${escapeHtml(rawLine)}</td></tr>`;
      }

      if (rawType === 'add') {
        sign = '+';
        rowCls = 'is-add';
        if (newNum === undefined || newNum === null) {
          newCursor += 1;
          newNum = newCursor;
        } else {
          newCursor = newNum;
        }
        oldNum = '';
      } else if (rawType === 'del') {
        sign = '-';
        rowCls = 'is-del';
        if (oldNum === undefined || oldNum === null) {
          oldCursor += 1;
          oldNum = oldCursor;
        } else {
          oldCursor = oldNum;
        }
        newNum = '';
      } else {
        if (oldNum === undefined || oldNum === null) {
          oldCursor += 1;
          oldNum = oldCursor;
        } else {
          oldCursor = oldNum;
        }
        if (newNum === undefined || newNum === null) {
          newCursor += 1;
          newNum = newCursor;
        } else {
          newCursor = newNum;
        }
      }

      const displayLine =
        (rawType === 'add' && rawLine.startsWith('+')) ||
        (rawType === 'del' && rawLine.startsWith('-')) ||
        ((rawType === 'ctx' || rawType === 'context') && rawLine.startsWith(' '))
          ? rawLine.slice(1)
          : rawLine;

      return `<tr class="git-diff-row ${rowCls}"><td class="git-diff-ln">${oldNum ?? ''}</td><td class="git-diff-ln">${newNum ?? ''}</td><td class="git-diff-sign">${sign}</td><td class="git-diff-code">${escapeHtml(displayLine)}</td></tr>`;
    })
    .join('');

  return `<table class="git-diff-table"><tbody>${rowsHtml}</tbody></table>`;
}

function renderMarkerPreview(content) {
  const lines = String(content ?? '').split('\n');
  let zone = 'normal';
  const html = lines
    .map((line) => {
      let cls = '';
      if (line.startsWith('<<<<<<<')) {
        cls = 'is-marker-ours';
        zone = 'ours';
      } else if (line.startsWith('=======')) {
        cls = 'is-marker-sep';
        zone = 'theirs';
      } else if (line.startsWith('>>>>>>>')) {
        cls = 'is-marker-theirs';
        zone = 'normal';
      } else if (zone === 'ours') {
        cls = 'is-in-ours';
      } else if (zone === 'theirs') {
        cls = 'is-in-theirs';
      }
      return `<div class="git-conflict-marker-line ${cls}">${escapeHtml(line || ' ')}</div>`;
    })
    .join('');
  return `<div class="git-conflict-marker-preview">${html}</div>`;
}

function buildLineNumbers(text) {
  const count = Math.max(1, String(text ?? '').split('\n').length);
  const nums = new Array(count);
  for (let i = 0; i < count; i += 1) {
    nums[i] = String(i + 1);
  }
  return nums.join('\n');
}

function loadFallbackCompletedIds() {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => id && id !== 'sandbox') : [];
  } catch {
    return [];
  }
}

function saveFallbackCompletedIds(ids) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_FALLBACK_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Mount the interactive Git Workbench into `container`.
 * @param {HTMLElement} container
 * @param {{ onProgressChange?: (payload: { lab: string, completedIds: string[], total: number }) => void, initialCompletedIds?: string[] }} [ctx]
 * @returns {{ refresh: () => void, destroy: () => void }}
 */
export function mountGitLab(container, ctx = {}) {
  if (!container) {
    throw new Error('mountGitLab requires a valid DOM container element.');
  }

  const onProgressChange = typeof ctx?.onProgressChange === 'function' ? ctx.onProgressChange : null;
  const missions = Array.isArray(GIT_MISSIONS) ? GIT_MISSIONS : [];
  const gradedMissions = missions.filter((m) => m.id !== 'sandbox');
  const totalGraded = gradedMissions.length || 10;

  // Initialize completed mission IDs from App Shell context (or fallback storage)
  const initialIds = Array.isArray(ctx?.initialCompletedIds)
    ? ctx.initialCompletedIds
    : loadFallbackCompletedIds();
  const completedSet = new Set(
    initialIds.filter((id) => id && id !== 'sandbox' && missions.some((m) => m.id === id))
  );

  // Workbench UI State
  let destroyed = false;
  let activeLeftTab = 'missions'; // 'missions' | 'scm'
  let activeRightView = 'editor'; // 'editor' | 'diff' | 'conflict'
  let diffMode = 'unstaged'; // 'unstaged' | 'staged'
  let activeMissionIdx = 0;
  let repo = null;
  let snapshot = null;
  let activeFile = null;
  let editorDrafts = new Map(); // filename -> unsaved string
  let selectedCommitHash = null;
  let hintsExpanded = false;
  let revealedHintCount = 1;
  let isCreatingFile = false;
  let lastConflictCount = 0;
  let missionJustCompletedId = null;
  let toastTimer = null;
  let terminal = null;

  // Pick first unsolved mission on initial launch for smoother UX
  const firstUnsolvedIdx = missions.findIndex((m) => m.id !== 'sandbox' && !completedSet.has(m.id));
  if (firstUnsolvedIdx !== -1) {
    activeMissionIdx = firstUnsolvedIdx;
  }

  // Render static 3-pane workbench skeleton
  container.innerHTML = `
    <div class="git-lab-shell" data-git-lab>
      <!-- LEFT RAIL: Missions & Source Control -->
      <aside class="git-left-rail" aria-label="任务与源代码管理">
        <div class="git-rail-tabs" role="tablist">
          <button type="button" class="git-rail-tab is-active" role="tab" data-left-tab="missions" aria-selected="true">
            <span>关卡任务</span>
            <span class="git-count-pill is-accent" data-missions-count>0/${totalGraded}</span>
          </button>
          <button type="button" class="git-rail-tab" role="tab" data-left-tab="scm" aria-selected="false">
            <span>源代码管理</span>
            <span class="git-count-pill" data-scm-count>0</span>
          </button>
        </div>

        <!-- Tab Panel 1: Missions -->
        <div class="git-rail-panel" data-left-panel="missions">
          <div class="git-missions-progress-bar">
            <span class="git-missions-progress-label">通关进度</span>
            <div class="progress-track" style="flex:1;">
              <div class="progress-fill progress-fill-purple" data-missions-bar style="width:0%;"></div>
            </div>
            <span class="git-missions-progress-num" data-missions-ratio>0/${totalGraded}</span>
          </div>
          <div class="git-mission-list" data-mission-list></div>
          <div class="git-mission-detail" data-mission-detail></div>
          <div class="git-mission-footer">
            <button type="button" class="btn btn-secondary" data-action="reset-mission" title="重置当前关卡到初始状态">
              ↺ 重置本关
            </button>
            <button type="button" class="btn btn-primary" data-action="next-mission" title="进入下一关">
              下一关 →
            </button>
          </div>
        </div>

        <!-- Tab Panel 2: Source Control -->
        <div class="git-rail-panel" data-left-panel="scm" hidden>
          <div class="git-scm-body" data-scm-body></div>
        </div>
      </aside>

      <!-- CENTER COLUMN: Commit Graph + Interactive Terminal -->
      <section class="git-center-col" aria-label="提交图谱与交互终端">
        <!-- Center-Top: Status Bar + Banner + SVG DAG + Commit Diff Drawer -->
        <div class="git-graph-pane">
          <div class="git-status-bar" data-status-bar></div>
          <div class="git-op-banner" data-op-banner hidden></div>
          <div class="git-graph-host" data-graph-host></div>
          <div class="git-commit-drawer" data-commit-drawer hidden></div>
        </div>

        <!-- Center-Bottom: Quick Command Chips + Terminal -->
        <div class="git-terminal-pane">
          <div class="git-pane-header">
            <div class="git-pane-title">
              <span>❯_</span>
              <span>Git 交互终端</span>
              <span class="badge badge-muted" style="font-size:10.5px;padding:1px 6px;">zsh</span>
            </div>
            <div class="git-pane-actions">
              <button type="button" class="git-icon-btn" data-action="term-help" title="查看支持的 Git 与 Shell 命令">帮助 Help</button>
              <button type="button" class="git-icon-btn" data-action="term-clear" title="清屏 (Ctrl+L)">清屏 Clear</button>
            </div>
          </div>
          <div class="git-quick-chips" data-quick-chips></div>
          <div class="git-terminal-host" data-terminal-host></div>
        </div>
      </section>

      <!-- RIGHT PANE: Working Tree Files + Editor / Live Diff / Conflict Resolver -->
      <aside class="git-right-pane" aria-label="工作区文件、实时 Diff 与冲突解决器">
        <div class="git-file-tabs-bar" data-file-tabs></div>
        <div class="git-right-views-bar">
          <div class="git-view-tabs" role="tablist">
            <button type="button" class="git-view-tab is-active" data-right-view="editor">代码编辑器</button>
            <button type="button" class="git-view-tab" data-right-view="diff">
              <span>实时 Diff</span>
              <span class="git-count-pill" data-diff-pill hidden>0</span>
            </button>
            <button type="button" class="git-view-tab" data-right-view="conflict">
              <span>冲突解决器</span>
              <span class="git-count-pill is-red" data-conflict-pill hidden>0</span>
            </button>
          </div>
        </div>
        <div class="git-right-content" data-right-content></div>
      </aside>

      <div class="git-lab-toast" data-toast role="status" aria-live="polite"></div>
    </div>
  `;

  const root = container.querySelector('[data-git-lab]');
  const els = {
    leftTabs: Array.from(root.querySelectorAll('[data-left-tab]')),
    leftPanels: Array.from(root.querySelectorAll('[data-left-panel]')),
    missionsCount: root.querySelector('[data-missions-count]'),
    missionsBar: root.querySelector('[data-missions-bar]'),
    missionsRatio: root.querySelector('[data-missions-ratio]'),
    scmCount: root.querySelector('[data-scm-count]'),
    missionList: root.querySelector('[data-mission-list]'),
    missionDetail: root.querySelector('[data-mission-detail]'),
    resetMissionBtn: root.querySelector('[data-action="reset-mission"]'),
    nextMissionBtn: root.querySelector('[data-action="next-mission"]'),
    scmBody: root.querySelector('[data-scm-body]'),
    statusBar: root.querySelector('[data-status-bar]'),
    opBanner: root.querySelector('[data-op-banner]'),
    graphHost: root.querySelector('[data-graph-host]'),
    commitDrawer: root.querySelector('[data-commit-drawer]'),
    quickChips: root.querySelector('[data-quick-chips]'),
    terminalHost: root.querySelector('[data-terminal-host]'),
    termHelpBtn: root.querySelector('[data-action="term-help"]'),
    termClearBtn: root.querySelector('[data-action="term-clear"]'),
    fileTabs: root.querySelector('[data-file-tabs]'),
    rightViewTabs: Array.from(root.querySelectorAll('[data-right-view]')),
    diffPill: root.querySelector('[data-diff-pill]'),
    conflictPill: root.querySelector('[data-conflict-pill]'),
    rightContent: root.querySelector('[data-right-content]'),
    toast: root.querySelector('[data-toast]'),
  };

  function currentMission() {
    return missions[activeMissionIdx] || missions[0] || null;
  }

  function showToast(msg, variant = '') {
    if (destroyed || !els.toast) return;
    els.toast.textContent = msg;
    els.toast.className = `git-lab-toast is-visible${variant ? ` is-${variant}` : ''}`;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (!destroyed && els.toast) {
        els.toast.classList.remove('is-visible');
      }
      toastTimer = null;
    }, 2400);
  }

  function notifyProgress() {
    const completedIds = Array.from(completedSet).filter((id) => id !== 'sandbox');
    saveFallbackCompletedIds(completedIds);
    if (onProgressChange) {
      try {
        onProgressChange({
          lab: 'git',
          completedIds,
          total: totalGraded,
        });
      } catch {
        // Ignore callback errors
      }
    }
  }

  function buildPromptHtml() {
    if (!repo || typeof repo.getPromptInfo !== 'function') {
      return '<span class="git-prompt-user">user@git-lab</span> <span class="git-prompt-path">~/project</span> <span class="git-prompt-dollar">$</span>';
    }
    const info = repo.getPromptInfo() || {};
    const snap = snapshot || repo.getSnapshot?.();
    const isInit = snap ? snap.initialized !== false : true;
    const cwd = snap?.cwd || '~/project';

    let branchPart = '';
    if (isInit) {
      const label = info.detached
        ? `(${escapeHtml(info.branch || 'HEAD')})`
        : escapeHtml(info.branch || 'main');

      const stateTags = [];
      if (info.merging) stateTags.push('MERGING');
      if (info.rebasing) stateTags.push('REBASING');
      const stateSuffix = stateTags.length
        ? `<span class="git-prompt-state">|${stateTags.join('|')}</span>`
        : '';

      const flags = [];
      if (info.staged) flags.push('<span class="git-prompt-staged">+</span>');
      if (info.dirty) flags.push('<span class="git-prompt-dirty">*</span>');
      const flagSuffix = flags.length ? ` ${flags.join('')}` : '';

      branchPart = ` <span class="git-prompt-branch${info.detached ? ' is-detached' : ''}">(${label}${stateSuffix}${flagSuffix})</span>`;
    }

    return `<span class="git-prompt-user">user@git-lab</span> <span class="git-prompt-path">${escapeHtml(cwd)}</span>${branchPart} <span class="git-prompt-dollar">$</span>`;
  }

  function getAvailableFiles(snap) {
    const set = new Set(Object.keys(snap?.workingTree || {}));
    for (const f of snap?.status?.conflicted || []) set.add(f);
    for (const f of Object.keys(snap?.conflicts || {})) {
      if (snap.workingTree && f in snap.workingTree) set.add(f);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function ensureActiveFile(snap) {
    const files = getAvailableFiles(snap);
    if (activeFile && files.includes(activeFile)) return;
    const conflicted = snap?.status?.conflicted || [];
    if (conflicted.length > 0 && files.includes(conflicted[0])) {
      activeFile = conflicted[0];
      return;
    }
    activeFile = files[0] || null;
  }

  function setLeftTab(tabName) {
    activeLeftTab = tabName === 'scm' ? 'scm' : 'missions';
    for (const btn of els.leftTabs) {
      const isAct = btn.dataset.leftTab === activeLeftTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    }
    for (const panel of els.leftPanels) {
      panel.hidden = panel.dataset.leftPanel !== activeLeftTab;
    }
  }

  function setRightView(viewName) {
    if (!['editor', 'diff', 'conflict'].includes(viewName)) return;
    activeRightView = viewName;
    for (const btn of els.rightViewTabs) {
      btn.classList.toggle('is-active', btn.dataset.rightView === activeRightView);
    }
    renderRightContent();
  }

  function loadMission(index, { announce = true } = {}) {
    if (missions.length === 0) return;
    activeMissionIdx = Math.max(0, Math.min(index, missions.length - 1));
    const mission = currentMission();
    if (!mission) return;

    repo = mission.createRepo();
    snapshot = repo.getSnapshot();
    editorDrafts = new Map();
    selectedCommitHash = null;
    hintsExpanded = false;
    revealedHintCount = 1;
    isCreatingFile = false;
    missionJustCompletedId = null;
    lastConflictCount = snapshot?.status?.conflicted?.length || 0;
    activeFile = null;
    ensureActiveFile(snapshot);

    if (lastConflictCount > 0) {
      activeRightView = 'conflict';
    } else if (activeRightView === 'conflict') {
      activeRightView = 'editor';
    }

    if (terminal) {
      terminal.clear();
      if (announce) {
        const prefix = mission.id === 'sandbox' ? '自由沙盒' : `关卡 ${mission.number ?? activeMissionIdx + 1}`;
        terminal.print(`━━━ [${prefix}] ${mission.title} ━━━`, 'accent');
        if (mission.summary) {
          terminal.print(mission.summary, 'muted');
        }
        terminal.print('提示：直接输入 Git / Shell 命令，按 Tab 自动补全，或点击上方快捷命令芯片。', 'dim');
      }
      terminal.setPrompt(buildPromptHtml());
    }

    renderAll();
  }

  function executeCommandInTerminal(cmd) {
    const trimmed = String(cmd ?? '').trim();
    if (!trimmed) return;
    if (terminal) {
      terminal.runCommand(trimmed);
      terminal.focus();
    } else if (repo) {
      repo.exec(trimmed);
      syncAfterRepoChange({ autoSwitchConflict: true });
    }
  }

  function handleTerminalCommand(cmd) {
    if (!repo) return;
    const result = repo.exec(cmd);
    if (result?.clear) {
      terminal?.clear();
    }
    if (Array.isArray(result?.lines)) {
      for (const line of result.lines) {
        if (typeof line === 'string') {
          terminal?.print(line);
        } else if (line && typeof line === 'object') {
          terminal?.print(line.text ?? '', line.cls || '');
        }
      }
    }
    syncAfterRepoChange({ autoSwitchConflict: true, clearDraftsOnChange: Boolean(result?.changed) });
  }

  function syncAfterRepoChange({ autoSwitchConflict = false, clearDraftsOnChange = false } = {}) {
    if (!repo || destroyed) return;
    const prevSnap = snapshot;
    snapshot = repo.getSnapshot();

    if (clearDraftsOnChange) {
      // Drop drafts whose underlying file changed from CLI operations (checkout/reset/merge/etc.)
      for (const [fname] of editorDrafts) {
        const prevContent = prevSnap?.workingTree?.[fname];
        const nextContent = snapshot?.workingTree?.[fname];
        if (prevContent !== nextContent) {
          editorDrafts.delete(fname);
        }
      }
    }

    // Validate selected commit still exists in local or remote commits
    if (selectedCommitHash) {
      const exists =
        Boolean(snapshot?.commits?.[selectedCommitHash]) ||
        Boolean(snapshot?.remoteCommits?.[selectedCommitHash]);
      if (!exists) selectedCommitHash = null;
    }

    // Detect newly triggered merge/rebase conflicts -> auto-open Conflict Resolver
    const conflictedFiles = snapshot?.status?.conflicted || [];
    const unresolvedConflicts = conflictedFiles.filter((f) => {
      const c = snapshot?.conflicts?.[f];
      return !c || !c.resolved;
    });
    if (autoSwitchConflict && unresolvedConflicts.length > 0 && lastConflictCount === 0) {
      activeFile = unresolvedConflicts[0];
      activeRightView = 'conflict';
      showToast(`检测到 ${unresolvedConflicts.length} 个合并冲突，已自动打开冲突解决器`, 'warn');
    }
    lastConflictCount = unresolvedConflicts.length;

    ensureActiveFile(snapshot);

    // Evaluate mission objectives
    const mission = currentMission();
    if (mission && mission.id !== 'sandbox') {
      const evalRes = evaluateMission(mission, repo);
      if (evalRes?.completed) {
        const isNewlySolved = !completedSet.has(mission.id);
        completedSet.add(mission.id);
        if (isNewlySolved || missionJustCompletedId !== mission.id) {
          missionJustCompletedId = mission.id;
          notifyProgress();
          showToast(`恭喜通关「${mission.title}」！`, 'success');
          terminal?.print(`✓ 关卡「${mission.title}」所有目标已达成！可点击左下角「下一关」继续挑战。`, 'success');
        }
      }
    }

    terminal?.setPrompt(buildPromptHtml());
    renderAll();
  }

  // ---------- Render Functions ----------

  function renderAll() {
    if (destroyed || !snapshot) return;
    renderProgressBadges();
    renderMissionList();
    renderMissionDetail();
    renderScmPanel();
    renderStatusBar();
    renderOpBanner();
    renderGraph();
    renderCommitDrawer();
    renderQuickChips();
    renderFileTabs();
    renderRightViewTabs();
    renderRightContent();
  }

  function renderProgressBadges() {
    const solvedCount = Math.min(completedSet.size, totalGraded);
    const pct = totalGraded > 0 ? Math.round((solvedCount / totalGraded) * 100) : 0;
    if (els.missionsCount) els.missionsCount.textContent = `${solvedCount}/${totalGraded}`;
    if (els.missionsRatio) els.missionsRatio.textContent = `${solvedCount}/${totalGraded}`;
    if (els.missionsBar) els.missionsBar.style.width = `${pct}%`;

    const st = snapshot?.status || {};
    const changeCount =
      (st.staged?.length || 0) +
      (st.unstaged?.length || 0) +
      (st.untracked?.length || 0) +
      (st.conflicted?.length || 0);
    if (els.scmCount) {
      els.scmCount.textContent = String(changeCount);
      els.scmCount.className = `git-count-pill${
        (st.conflicted?.length || 0) > 0
          ? ' is-red'
          : changeCount > 0
            ? ' is-amber'
            : ''
      }`;
    }
  }

  function renderMissionList() {
    if (!els.missionList) return;
    els.missionList.innerHTML = missions
      .map((m, idx) => {
        const isSandbox = m.id === 'sandbox';
        const isSolved = !isSandbox && completedSet.has(m.id);
        const isActive = idx === activeMissionIdx;
        const numLabel = isSandbox ? '∞' : isSolved ? '✓' : String(m.number ?? idx + 1).padStart(2, '0');
        const diffCls = difficultyClass(isSandbox ? 'sandbox' : m.difficulty);

        return `
          <button
            type="button"
            class="git-mission-item${isActive ? ' is-active' : ''}${isSolved ? ' is-solved' : ''}"
            data-select-mission="${idx}"
          >
            <span class="git-mission-num">${escapeHtml(numLabel)}</span>
            <span class="git-mission-item-body">
              <span class="git-mission-item-title">${escapeHtml(m.title)}</span>
              <span class="git-mission-item-meta">
                <span>${escapeHtml(m.category || (isSandbox ? '沙盒' : '实战'))}</span>
                <span class="git-diff-tag ${diffCls}">${escapeHtml(m.difficulty || (isSandbox ? '自由' : '实战'))}</span>
              </span>
            </span>
          </button>
        `;
      })
      .join('');
  }

  function renderMissionDetail() {
    if (!els.missionDetail) return;
    const mission = currentMission();
    if (!mission) {
      els.missionDetail.innerHTML = '';
      return;
    }

    const isSandbox = mission.id === 'sandbox';
    const evalRes = isSandbox
      ? { completed: false, results: [] }
      : evaluateMission(mission, repo) || { completed: false, results: [] };
    const isSolved = !isSandbox && (evalRes.completed || completedSet.has(mission.id));
    const hasNext = activeMissionIdx < missions.length - 1;

    if (els.nextMissionBtn) {
      els.nextMissionBtn.disabled = !hasNext;
      els.nextMissionBtn.textContent = hasNext ? '下一关 →' : '已是最后一关';
    }

    const diffCls = difficultyClass(isSandbox ? 'sandbox' : mission.difficulty);
    const passedCount = evalRes.results.filter((r) => r.passed).length;
    const totalObj = evalRes.results.length;

    const completeBannerHtml =
      !isSandbox && evalRes.completed
        ? `
          <div class="git-mission-complete-banner">
            <span>✓ 已完成全部目标！</span>
            ${
              hasNext
                ? `<button type="button" class="git-icon-btn git-icon-btn--success" data-action="next-mission-inline">进入下一关 →</button>`
                : ''
            }
          </div>
        `
        : '';

    const objectivesHtml = isSandbox
      ? `
        <div class="git-section-label"><span>沙盒说明</span></div>
        <div class="git-objective-item">
          <span class="git-objective-icon">∞</span>
          <span>所有 Git 命令、分支合并、Rebase、Reflog 与模拟远端 <code>origin</code> 已完全解锁，可自由演练任意工作流。</span>
        </div>
      `
      : `
        <div class="git-section-label">
          <span>通关目标</span>
          <span class="mono">${passedCount}/${totalObj}</span>
        </div>
        <ul class="git-objectives-list">
          ${evalRes.results
            .map(
              (obj) => `
              <li class="git-objective-item${obj.passed ? ' is-passed' : ''}">
                <span class="git-objective-icon">${obj.passed ? '✓' : ''}</span>
                <span>${escapeHtml(obj.text)}</span>
              </li>
            `
            )
            .join('')}
        </ul>
      `;

    const hints = Array.isArray(mission.hints) ? mission.hints : [];
    const shownHints = hints.slice(0, Math.min(revealedHintCount, hints.length));
    const hintsHtml =
      hints.length > 0
        ? `
          <div class="git-hints-box">
            <button type="button" class="git-hints-toggle" data-action="toggle-hints">
              <span>💡 思路提示 (${hintsExpanded ? `${shownHints.length}/${hints.length}` : `共 ${hints.length} 条`})</span>
              <span>${hintsExpanded ? '收起 ▲' : '展开 ▼'}</span>
            </button>
            ${
              hintsExpanded
                ? `
                  <div class="git-hints-body">
                    ${shownHints
                      .map(
                        (h, i) => `
                        <div class="git-hint-row">
                          <span class="git-hint-idx">#${i + 1}</span>
                          <span>${formatInlineCode(h)}</span>
                        </div>
                      `
                      )
                      .join('')}
                    ${
                      shownHints.length < hints.length
                        ? `<button type="button" class="git-icon-btn git-icon-btn--warn" style="align-self:flex-start;margin-top:4px;" data-action="more-hint">显示下一条提示 (${shownHints.length}/${hints.length})</button>`
                        : ''
                    }
                  </div>
                `
                : ''
            }
          </div>
        `
        : '';

    els.missionDetail.innerHTML = `
      <div class="git-mission-detail-head">
        <div class="git-mission-detail-badges">
          <span class="badge badge-purple">${escapeHtml(mission.category || 'Git 实战')}</span>
          <span class="git-diff-tag ${diffCls}">${escapeHtml(mission.difficulty || '实战')}</span>
          ${isSolved ? '<span class="badge badge-green">已通关</span>' : ''}
        </div>
        <h3 class="git-mission-detail-title">${escapeHtml(mission.title)}</h3>
      </div>

      ${completeBannerHtml}

      <p class="git-mission-scenario">${formatInlineCode(mission.scenario || mission.summary || '')}</p>

      ${objectivesHtml}

      ${hintsHtml}
    `;
  }

  function renderScmPanel() {
    if (!els.scmBody) return;
    const prevCommitInput = els.scmBody.querySelector('[data-scm-commit-msg]');
    const preservedMsg = prevCommitInput ? prevCommitInput.value : '';

    const st = snapshot?.status || {};
    const conflicted = Array.from(
      new Set([...(st.conflicted || []), ...Object.keys(snapshot?.conflicts || {})])
    );
    const staged = st.staged || [];
    const unstaged = st.unstaged || [];
    const untracked = st.untracked || [];
    const stashes = snapshot?.stashes || [];
    const reflog = (snapshot?.reflog || []).slice(0, 12);

    const statusBadge = (status) => {
      if (isAddedStatus(status)) return '<span class="git-scm-status is-added" title="新增">A</span>';
      if (isDeletedStatus(status)) return '<span class="git-scm-status is-deleted" title="已删除">D</span>';
      return '<span class="git-scm-status is-modified" title="已修改">M</span>';
    };

    const conflictSection =
      conflicted.length > 0
        ? `
          <div class="git-scm-section is-conflict">
            <div class="git-scm-section-head">
              <span>⚠ 合并冲突 (Merge Conflicts)</span>
              <span class="git-count-pill is-red">${conflicted.length}</span>
            </div>
            <div class="git-scm-list">
              ${conflicted
                .map((file) => {
                  const isResolved = Boolean(snapshot?.conflicts?.[file]?.resolved);
                  return `
                    <div class="git-scm-row" data-scm-open="${escapeHtml(file)}" data-scm-view="conflict">
                      <div class="git-scm-row-left">
                        <span class="git-scm-status ${isResolved ? 'is-resolved' : 'is-conflict'}" title="${isResolved ? '已解决待暂存' : '存在未解决冲突'}">${isResolved ? '✓' : '!'}</span>
                        <span class="git-scm-file">${escapeHtml(file)}</span>
                      </div>
                      <div class="git-scm-row-actions">
                        <button type="button" class="git-mini-act is-stage" data-scm-cmd="git add ${escapeHtml(quoteArg(file))}" title="暂存已解决的冲突文件 (git add)">+</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const stagedSection = `
      <div class="git-scm-section">
        <div class="git-scm-section-head">
          <span>暂存的更改 (Staged)</span>
          <div class="git-pane-actions">
            ${
              staged.length > 0
                ? `<button type="button" class="git-mini-act is-unstage" data-scm-cmd="git restore --staged ." title="取消全部暂存">−</button>`
                : ''
            }
            <span class="git-count-pill ${staged.length ? 'is-green' : ''}">${staged.length}</span>
          </div>
        </div>
        <div class="git-scm-list">
          ${
            staged.length === 0
              ? '<div class="git-scm-empty">暂无已暂存更改</div>'
              : staged
                  .map(
                    (item) => `
                    <div class="git-scm-row" data-scm-open="${escapeHtml(item.file)}" data-scm-view="diff-staged">
                      <div class="git-scm-row-left">
                        ${statusBadge(item.status)}
                        <span class="git-scm-file">${escapeHtml(item.file)}</span>
                      </div>
                      <div class="git-scm-row-actions">
                        <button type="button" class="git-mini-act is-unstage" data-scm-cmd="git restore --staged ${escapeHtml(quoteArg(item.file))}" title="取消暂存 (git restore --staged)">−</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>
      </div>
    `;

    const unstagedSection = `
      <div class="git-scm-section">
        <div class="git-scm-section-head">
          <span>更改 (Changes)</span>
          <div class="git-pane-actions">
            ${
              unstaged.length > 0
                ? `<button type="button" class="git-mini-act is-stage" data-scm-cmd="git add -u" title="暂存所有已跟踪修改">+</button>`
                : ''
            }
            <span class="git-count-pill ${unstaged.length ? 'is-amber' : ''}">${unstaged.length}</span>
          </div>
        </div>
        <div class="git-scm-list">
          ${
            unstaged.length === 0
              ? '<div class="git-scm-empty">工作区已跟踪文件无未暂存改动</div>'
              : unstaged
                  .map(
                    (item) => `
                    <div class="git-scm-row" data-scm-open="${escapeHtml(item.file)}" data-scm-view="diff-unstaged">
                      <div class="git-scm-row-left">
                        ${statusBadge(item.status)}
                        <span class="git-scm-file">${escapeHtml(item.file)}</span>
                      </div>
                      <div class="git-scm-row-actions">
                        <button type="button" class="git-mini-act is-danger" data-scm-cmd="git restore ${escapeHtml(quoteArg(item.file))}" title="撤销工作区修改 (git restore)">↺</button>
                        <button type="button" class="git-mini-act is-stage" data-scm-cmd="git add ${escapeHtml(quoteArg(item.file))}" title="暂存更改 (git add)">+</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>
      </div>
    `;

    const untrackedSection = `
      <div class="git-scm-section">
        <div class="git-scm-section-head">
          <span>未跟踪文件 (Untracked)</span>
          <span class="git-count-pill ${untracked.length ? 'is-accent' : ''}">${untracked.length}</span>
        </div>
        <div class="git-scm-list">
          ${
            untracked.length === 0
              ? '<div class="git-scm-empty">无未跟踪的新文件</div>'
              : untracked
                  .map(
                    (file) => `
                    <div class="git-scm-row" data-scm-open="${escapeHtml(file)}" data-scm-view="editor">
                      <div class="git-scm-row-left">
                        <span class="git-scm-status is-untracked" title="未跟踪">U</span>
                        <span class="git-scm-file">${escapeHtml(file)}</span>
                      </div>
                      <div class="git-scm-row-actions">
                        <button type="button" class="git-mini-act is-stage" data-scm-cmd="git add ${escapeHtml(quoteArg(file))}" title="暂存新文件 (git add)">+</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')
          }
        </div>
      </div>
    `;

    const stashSection = `
      <div class="git-scm-section">
        <div class="git-scm-section-head">
          <span>暂存栈 (Stashes)</span>
          <div class="git-pane-actions">
            <button type="button" class="git-mini-act" data-scm-cmd="git stash" title="暂存当前现场 (git stash)">Stash</button>
            <span class="git-count-pill">${stashes.length}</span>
          </div>
        </div>
        <div class="git-scm-list">
          ${
            stashes.length === 0
              ? '<div class="git-scm-empty">暂无 Stash 记录</div>'
              : stashes
                  .map((item, idx) => {
                    const ref = `stash@{${idx}}`;
                    return `
                      <div class="git-stash-row">
                        <div class="git-stash-info">
                          <span class="git-stash-id">${ref}${item.branch ? ` · ${escapeHtml(item.branch)}` : ''}</span>
                          <span class="git-stash-msg" title="${escapeHtml(item.message || '')}">${escapeHtml(item.message || 'WIP')}</span>
                        </div>
                        <div class="git-scm-row-actions">
                          <button type="button" class="git-mini-act" data-scm-cmd="git stash apply ${ref}" title="保留并应用此 Stash">Apply</button>
                          <button type="button" class="git-mini-act is-stage" data-scm-cmd="git stash pop ${ref}" title="弹出并应用此 Stash">Pop</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    const reflogSection = `
      <div class="git-scm-section">
        <div class="git-scm-section-head">
          <span>Reflog 快速记录</span>
          <button type="button" class="git-mini-act" data-scm-cmd="git reflog" title="在终端运行 git reflog">终端查看</button>
        </div>
        <div class="git-scm-list">
          ${
            reflog.length === 0
              ? '<div class="git-scm-empty">暂无 Reflog 记录</div>'
              : reflog
                  .map((entry, idx) => {
                    const shortHash = entry.shortHash || String(entry.hash || '').slice(0, 7);
                    const fullHash = entry.hash || shortHash;
                    return `
                      <div class="git-reflog-row" data-inspect-commit="${escapeHtml(fullHash)}" title="点击在提交抽屉中查看 ${escapeHtml(shortHash)}">
                        <div class="git-reflog-info">
                          <span class="git-reflog-head">HEAD@{${idx}} · ${escapeHtml(entry.action || 'commit')}</span>
                          <span class="git-reflog-msg">${escapeHtml(entry.message || '')}</span>
                        </div>
                        <code class="git-reflog-hash">${escapeHtml(shortHash)}</code>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    els.scmBody.innerHTML = `
      <div class="git-scm-commit-box">
        <textarea
          class="git-scm-commit-input"
          rows="2"
          data-scm-commit-msg
          placeholder="输入提交信息 (git commit -m &quot;...&quot;)..."
        >${escapeHtml(preservedMsg)}</textarea>
        <div class="git-scm-commit-actions">
          <button type="button" class="btn btn-primary" style="flex:1;" data-action="scm-commit">✓ 提交 (Commit)</button>
          <button type="button" class="btn btn-secondary" data-scm-cmd="git add -A" title="暂存所有改动 (git add -A)">全部暂存</button>
        </div>
      </div>
      ${conflictSection}
      ${stagedSection}
      ${unstagedSection}
      ${untrackedSection}
      ${stashSection}
      ${reflogSection}
    `;
  }

  function renderStatusBar() {
    if (!els.statusBar) return;
    const isInit = snapshot?.initialized !== false;
    const head = snapshot?.HEAD;
    const st = snapshot?.status || {};

    let branchChipHtml = '';
    if (!isInit) {
      branchChipHtml = `<span class="git-branch-chip is-uninit">未初始化仓库</span>`;
    } else if (head?.type === 'detached') {
      const dh = String(st.detachedHash || head.hash || '').slice(0, 7);
      branchChipHtml = `<span class="git-branch-chip is-detached" title="游离 HEAD 状态">⚠ HEAD @ ${escapeHtml(dh || 'detached')}</span>`;
    } else {
      const bName = st.branch || head?.ref || 'main';
      branchChipHtml = `<span class="git-branch-chip" title="当前所在分支">⎇ ${escapeHtml(bName)}</span>`;
    }

    const hasRemote =
      Object.keys(snapshot?.remoteBranches || {}).length > 0 ||
      Object.keys(snapshot?.remoteRefs || {}).length > 0;
    const ahead = Number(st.ahead || 0);
    const behind = Number(st.behind || 0);

    let remoteChipHtml = '';
    if (isInit && hasRemote) {
      const syncParts = [];
      if (ahead > 0) syncParts.push(`<span class="git-sync-ahead" title="本地领先远端 ${ahead} 个提交">↑${ahead}</span>`);
      if (behind > 0) syncParts.push(`<span class="git-sync-behind" title="本地落后远端 ${behind} 个提交">↓${behind}</span>`);
      if (syncParts.length === 0) syncParts.push('<span class="git-sync-clean">已同步</span>');
      remoteChipHtml = `<span class="git-remote-chip"><span>origin</span>${syncParts.join(' ')}</span>`;
    }

    const stagedN = st.staged?.length || 0;
    const dirtyN = (st.unstaged?.length || 0) + (st.untracked?.length || 0);
    const conflictN = st.conflicted?.length || 0;

    els.statusBar.innerHTML = `
      <div class="git-status-left">
        ${branchChipHtml}
        ${remoteChipHtml}
        ${stagedN > 0 ? `<span class="git-tree-stat has-staged" title="已暂存文件">暂存 +${stagedN}</span>` : ''}
        ${dirtyN > 0 ? `<span class="git-tree-stat has-dirty" title="未暂存/未跟踪文件">改动 ~${dirtyN}</span>` : ''}
        ${conflictN > 0 ? `<span class="git-tree-stat has-conflict" title="合并冲突文件">冲突 !${conflictN}</span>` : ''}
      </div>
      <div class="git-status-right">
        ${
          hasRemote
            ? `<button type="button" class="git-icon-btn" data-quick-run="git fetch" title="从远端拉取最新提交元信息">↓ fetch</button>`
            : ''
        }
        <button type="button" class="git-icon-btn" data-quick-run="git status" title="查看工作区状态">status</button>
        <button type="button" class="git-icon-btn" data-quick-run="git log --oneline --graph --all" title="在终端打印提交图">log</button>
      </div>
    `;
  }

  function renderOpBanner() {
    if (!els.opBanner) return;
    const mergeState = snapshot?.mergeState;
    const rebaseState = snapshot?.rebaseState;
    const allConflictFiles = Array.from(
      new Set([...(snapshot?.status?.conflicted || []), ...Object.keys(snapshot?.conflicts || {})])
    );
    const unresolvedCount = allConflictFiles.filter((f) => !snapshot?.conflicts?.[f]?.resolved).length;
    const totalConflictFiles = allConflictFiles.length;

    if (mergeState) {
      const kind = mergeState.kind || 'merge';
      const target =
        mergeState.sourceRef ||
        mergeState.branch ||
        mergeState.theirsLabel ||
        mergeState.target ||
        '分支';
      const cmdPrefix =
        kind === 'cherry-pick'
          ? 'git cherry-pick'
          : kind === 'revert'
            ? 'git revert'
            : 'git merge';
      const verb =
        kind === 'cherry-pick'
          ? '正在 Cherry-Pick'
          : kind === 'revert'
            ? '正在 Revert'
            : '正在合并';
      els.opBanner.hidden = false;
      els.opBanner.innerHTML = `
        <div class="git-op-banner-text">
          <span>⚠ ${verb} <code>${escapeHtml(target)}</code></span>
          <span>${
            unresolvedCount > 0
              ? `（仍有 ${unresolvedCount} 个未解决冲突）`
              : totalConflictFiles > 0
                ? '（冲突已解决，请 git add 后点击继续）'
                : '（已就绪，可执行继续/提交）'
          }</span>
        </div>
        <div class="git-op-banner-actions">
          ${
            totalConflictFiles > 0
              ? `<button type="button" class="git-icon-btn git-icon-btn--warn" data-action="open-conflict-view">打开冲突解决器</button>`
              : ''
          }
          <button type="button" class="git-icon-btn git-icon-btn--success" data-quick-run="${cmdPrefix} --continue">继续 --continue</button>
          <button type="button" class="git-icon-btn git-icon-btn--danger" data-quick-run="${cmdPrefix} --abort">中止 --abort</button>
        </div>
      `;
      return;
    }

    if (rebaseState) {
      const onto =
        rebaseState.ontoRef ||
        rebaseState.ontoBranch ||
        rebaseState.onto ||
        rebaseState.target ||
        '目标分支';
      const remaining = Array.isArray(rebaseState.todo)
        ? rebaseState.todo.length
        : Array.isArray(rebaseState.remaining)
          ? rebaseState.remaining.length
          : null;
      els.opBanner.hidden = false;
      els.opBanner.innerHTML = `
        <div class="git-op-banner-text">
          <span>⚠ 正在 Rebase 到 <code>${escapeHtml(onto)}</code></span>
          <span>${remaining !== null ? `（剩余 ${remaining} 个提交` : '（'}${
            unresolvedCount > 0
              ? `${remaining !== null ? '，' : ''}${unresolvedCount} 个冲突待解决`
              : totalConflictFiles > 0
                ? `${remaining !== null ? '，' : ''}冲突已解决待 git add`
                : ''
          }）</span>
        </div>
        <div class="git-op-banner-actions">
          ${
            totalConflictFiles > 0
              ? `<button type="button" class="git-icon-btn git-icon-btn--warn" data-action="open-conflict-view">打开冲突解决器</button>`
              : ''
          }
          <button type="button" class="git-icon-btn git-icon-btn--success" data-quick-run="git rebase --continue">继续 --continue</button>
          <button type="button" class="git-icon-btn git-icon-btn--danger" data-quick-run="git rebase --abort">中止 --abort</button>
        </div>
      `;
      return;
    }

    els.opBanner.hidden = true;
    els.opBanner.innerHTML = '';
  }

  function renderGraph() {
    if (!els.graphHost) return;
    renderCommitGraph(els.graphHost, snapshot, {
      selectedHash: selectedCommitHash,
      onSelectCommit: (hash) => {
        selectedCommitHash = selectedCommitHash === hash ? null : hash;
        renderGraph();
        renderCommitDrawer();
      },
    });
  }

  function renderCommitDrawer() {
    if (!els.commitDrawer) return;
    if (!selectedCommitHash || !repo) {
      els.commitDrawer.hidden = true;
      els.commitDrawer.innerHTML = '';
      return;
    }

    let detail = null;
    try {
      detail = typeof repo.getCommitDiff === 'function' ? repo.getCommitDiff(selectedCommitHash) : null;
    } catch {
      detail = null;
    }

    const commit =
      detail?.commit ||
      (detail?.hash ? detail : null) ||
      snapshot?.commits?.[selectedCommitHash] ||
      snapshot?.remoteCommits?.[selectedCommitHash];

    if (!commit) {
      els.commitDrawer.hidden = true;
      els.commitDrawer.innerHTML = '';
      return;
    }

    const shortHash = commit.shortHash || String(commit.hash || selectedCommitHash).slice(0, 7);
    const parents = Array.isArray(commit.parents) ? commit.parents : [];
    const files = Array.isArray(detail?.files) ? detail.files : [];

    const parentsHtml =
      parents.length > 0
        ? `<span>父提交: ${parents
            .map(
              (p) =>
                `<button type="button" class="git-parent-link" data-inspect-commit="${escapeHtml(p)}">${escapeHtml(String(p).slice(0, 7))}</button>`
            )
            .join(' ')}</span>`
        : '<span>根提交 (Root)</span>';

    const filesHtml =
      files.length === 0
        ? '<div class="git-scm-empty">此提交没有文件变更内容（或属于未拉取的远端提交）。</div>'
        : files
            .map((f) => {
              const badge = isAddedStatus(f.status)
                ? '<span class="badge badge-green" style="font-size:10px;padding:0 5px;">新增</span>'
                : isDeletedStatus(f.status)
                  ? '<span class="badge badge-red" style="font-size:10px;padding:0 5px;">删除</span>'
                  : '<span class="badge badge-amber" style="font-size:10px;padding:0 5px;">修改</span>';
              const statHint =
                typeof f.additions === 'number' || typeof f.deletions === 'number'
                  ? `<span class="mono" style="font-size:10.5px;margin-right:6px;"><span style="color:#4ade80;">+${f.additions || 0}</span> <span style="color:#f87171;">-${f.deletions || 0}</span></span>`
                  : '';
              return `
                <div class="git-commit-file-card">
                  <div class="git-commit-file-head">
                    <span>${escapeHtml(f.file || f.path || '')}</span>
                    <span>${statHint}${badge}</span>
                  </div>
                  ${renderUnifiedDiffTable(f.lines, '文件内容无差异')}
                </div>
              `;
            })
            .join('');

    els.commitDrawer.hidden = false;
    els.commitDrawer.innerHTML = `
      <div class="git-commit-drawer-head">
        <div class="git-commit-drawer-title">
          <code class="git-graph-hash">${escapeHtml(shortHash)}</code>
          <span class="git-commit-drawer-msg" title="${escapeHtml(commit.message || '')}">${escapeHtml(commit.message || '(无提交说明)')}</span>
        </div>
        <div class="git-pane-actions">
          <button type="button" class="git-icon-btn" data-quick-run="git show ${escapeHtml(shortHash)}" title="在终端运行 git show">git show</button>
          <button type="button" class="git-icon-btn" data-action="close-commit-drawer" title="关闭提交详情">✕</button>
        </div>
      </div>
      <div class="git-commit-drawer-meta">
        <span>作者: ${escapeHtml(commit.author || 'Dev')}</span>
        ${commit.timestamp ? `<span>时间: ${escapeHtml(formatCommitTime(commit.timestamp))}</span>` : ''}
        ${parentsHtml}
        <span>变更文件: ${files.length}</span>
      </div>
      <div class="git-commit-drawer-body">
        ${filesHtml}
      </div>
    `;
  }

  function renderQuickChips() {
    if (!els.quickChips) return;
    const mission = currentMission();
    const cmds = Array.isArray(mission?.quickCommands) ? mission.quickCommands : [];
    if (cmds.length === 0) {
      els.quickChips.innerHTML = '<span class="git-quick-chips-label">快捷命令:</span>';
      return;
    }
    els.quickChips.innerHTML = `
      <span class="git-quick-chips-label">快捷命令:</span>
      ${cmds
        .map(
          (c) =>
            `<button type="button" class="git-quick-chip" data-quick-run="${escapeHtml(c)}" title="点击在终端执行: ${escapeHtml(c)}">${escapeHtml(c)}</button>`
        )
        .join('')}
    `;
  }

  function getFileStatusMeta(filename) {
    const st = snapshot?.status || {};
    if (snapshot?.conflicts?.[filename]?.resolved) {
      return { code: '✓', cls: 'is-added', label: '冲突已解决 (待 git add)' };
    }
    if ((st.conflicted || []).includes(filename) || (snapshot?.conflicts && filename in snapshot.conflicts)) {
      return { code: '!', cls: 'is-conflict', label: '合并冲突' };
    }
    if ((st.untracked || []).includes(filename)) {
      return { code: 'U', cls: 'is-untracked', label: '未跟踪' };
    }
    if ((st.unstaged || []).some((x) => x.file === filename)) {
      return { code: 'M', cls: 'is-modified', label: '已修改 (未暂存)' };
    }
    const stagedItem = (st.staged || []).find((x) => x.file === filename);
    if (stagedItem) {
      return isAddedStatus(stagedItem.status)
        ? { code: 'A', cls: 'is-added', label: '已暂存 (新增)' }
        : { code: 'S', cls: 'is-added', label: '已暂存' };
    }
    return null;
  }

  function renderFileTabs() {
    if (!els.fileTabs) return;
    const files = getAvailableFiles(snapshot);
    const tabsHtml = files
      .map((file) => {
        const isAct = file === activeFile;
        const meta = getFileStatusMeta(file);
        const isConflict = meta?.cls === 'is-conflict';
        const isUnsaved = editorDrafts.has(file);
        return `
          <button
            type="button"
            class="git-file-tab${isAct ? ' is-active' : ''}${isConflict ? ' is-conflict' : ''}"
            data-select-file="${escapeHtml(file)}"
            title="${escapeHtml(file)}${meta ? ` · ${meta.label}` : ''}"
          >
            <span>${escapeHtml(file)}</span>
            ${isUnsaved ? '<span class="git-file-tab-flag is-unsaved" title="未保存更改">●</span>' : ''}
            ${meta ? `<span class="git-file-tab-flag ${meta.cls}">${meta.code}</span>` : ''}
          </button>
        `;
      })
      .join('');

    const creatorHtml = isCreatingFile
      ? `
        <form class="git-new-file-inline" data-new-file-form>
          <input
            type="text"
            class="git-new-file-input"
            data-new-file-input
            placeholder="例如 utils.js"
            autocomplete="off"
            spellcheck="false"
          />
          <button type="submit" class="git-icon-btn git-icon-btn--accent">创建</button>
          <button type="button" class="git-icon-btn" data-action="cancel-new-file">✕</button>
        </form>
      `
      : `<button type="button" class="git-new-file-btn" data-action="start-new-file">+ 新建文件</button>`;

    els.fileTabs.innerHTML = `${tabsHtml}${creatorHtml}`;

    if (isCreatingFile) {
      const inp = els.fileTabs.querySelector('[data-new-file-input]');
      if (inp) inp.focus();
    }
  }

  function renderRightViewTabs() {
    const conflicted = Array.from(
      new Set([...(snapshot?.status?.conflicted || []), ...Object.keys(snapshot?.conflicts || {})])
    );
    const unresolvedCount = conflicted.filter((f) => !snapshot?.conflicts?.[f]?.resolved).length;
    const diffCount =
      (snapshot?.status?.unstaged?.length || 0) + (snapshot?.status?.staged?.length || 0);

    for (const btn of els.rightViewTabs) {
      const view = btn.dataset.rightView;
      btn.classList.toggle('is-active', view === activeRightView);
      if (view === 'conflict') {
        btn.classList.toggle('has-alert', unresolvedCount > 0);
      }
    }

    if (els.diffPill) {
      els.diffPill.hidden = diffCount === 0;
      els.diffPill.textContent = String(diffCount);
    }

    if (els.conflictPill) {
      els.conflictPill.hidden = conflicted.length === 0;
      els.conflictPill.textContent = String(conflicted.length);
      els.conflictPill.className = `git-count-pill ${unresolvedCount > 0 ? 'is-red' : 'is-green'}`;
    }
  }

  function renderRightContent() {
    if (!els.rightContent) return;
    if (activeRightView === 'diff') {
      renderDiffView();
    } else if (activeRightView === 'conflict') {
      renderConflictView();
    } else {
      renderEditorView();
    }
  }

  function saveActiveEditor({ stageAfter = false } = {}) {
    if (!repo || !activeFile) return;
    const textarea = els.rightContent?.querySelector('[data-editor-textarea]');
    const content = textarea ? textarea.value : editorDrafts.get(activeFile) ?? snapshot?.workingTree?.[activeFile] ?? '';
    repo.writeFile(activeFile, content);
    editorDrafts.delete(activeFile);

    if (stageAfter) {
      executeCommandInTerminal(`git add ${quoteArg(activeFile)}`);
      showToast(`已保存并暂存 ${activeFile}`, 'success');
    } else {
      syncAfterRepoChange({ autoSwitchConflict: false });
      showToast(`已保存 ${activeFile} 到工作区`, 'success');
    }
  }

  function renderEditorView() {
    if (!activeFile) {
      els.rightContent.innerHTML = `
        <div class="git-editor-empty">
          <div>工作区当前没有可编辑文件</div>
          <button type="button" class="btn btn-primary btn-sm" data-action="start-new-file">+ 新建文件</button>
        </div>
      `;
      return;
    }

    const diskContent = snapshot?.workingTree?.[activeFile] ?? '';
    const hasDraft = editorDrafts.has(activeFile);
    const content = hasDraft ? editorDrafts.get(activeFile) : diskContent;
    const meta = getFileStatusMeta(activeFile);
    const conflictEntry = snapshot?.conflicts?.[activeFile];
    const isConflicted = conflictEntry
      ? !conflictEntry.resolved || hasConflictMarkers(content)
      : (snapshot?.status?.conflicted || []).includes(activeFile) || hasConflictMarkers(content);

    els.rightContent.innerHTML = `
      <div class="git-editor-toolbar">
        <div class="git-editor-filepath">
          <span>${escapeHtml(activeFile)}</span>
          ${meta ? `<span class="badge badge-muted" style="font-size:10.5px;padding:1px 6px;">${escapeHtml(meta.label)}</span>` : ''}
          ${hasDraft ? '<span class="git-editor-unsaved-tag">未保存</span>' : ''}
        </div>
        <div class="git-pane-actions">
          <button type="button" class="git-icon-btn git-icon-btn--accent" data-action="editor-save" title="保存到工作区 (Ctrl+S)">保存 (Ctrl+S)</button>
          <button type="button" class="git-icon-btn git-icon-btn--success" data-action="editor-save-stage" title="保存并执行 git add">保存并暂存</button>
          <button type="button" class="git-icon-btn git-icon-btn--danger" data-action="editor-delete" title="从工作区删除此文件">删除</button>
        </div>
      </div>
      ${
        isConflicted
          ? `
            <div class="git-editor-conflict-alert">
              <span>⚠ 此文件包含合并冲突标记，可手动编辑并保存，或使用可视化冲突解决器一键处理。</span>
              <button type="button" class="git-icon-btn git-icon-btn--warn" data-action="open-conflict-view">前往冲突解决器</button>
            </div>
          `
          : ''
      }
      <div class="git-code-editor">
        <div class="git-code-gutter" data-editor-gutter aria-hidden="true">${escapeHtml(buildLineNumbers(content))}</div>
        <textarea
          class="git-code-textarea"
          data-editor-textarea
          spellcheck="false"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          aria-label="编辑文件 ${escapeHtml(activeFile)}"
        ></textarea>
      </div>
    `;

    const textarea = els.rightContent.querySelector('[data-editor-textarea]');
    const gutter = els.rightContent.querySelector('[data-editor-gutter]');
    if (textarea) {
      textarea.value = content;
      textarea.addEventListener('input', () => {
        const val = textarea.value;
        if (val === (snapshot?.workingTree?.[activeFile] ?? '')) {
          editorDrafts.delete(activeFile);
        } else {
          editorDrafts.set(activeFile, val);
        }
        if (gutter) gutter.textContent = buildLineNumbers(val);
        renderFileTabs();
      });
      textarea.addEventListener('scroll', () => {
        if (gutter) gutter.scrollTop = textarea.scrollTop;
      });
      textarea.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          saveActiveEditor({ stageAfter: false });
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const val = textarea.value;
          textarea.value = `${val.slice(0, start)}  ${val.slice(end)}`;
          textarea.selectionStart = textarea.selectionEnd = start + 2;
          textarea.dispatchEvent(new Event('input'));
        }
      });
    }
  }

  function renderDiffView() {
    if (!activeFile || !repo) {
      els.rightContent.innerHTML = `
        <div class="git-editor-empty">请选择一个工作区文件以查看实时 Diff。</div>
      `;
      return;
    }

    const unstagedDiffRaw =
      typeof repo.getDiff === 'function' ? repo.getDiff(activeFile, { staged: false }) : null;
    const stagedDiffRaw =
      typeof repo.getDiff === 'function' ? repo.getDiff(activeFile, { staged: true }) : null;

    const unstagedLines = normalizeDiffLines(unstagedDiffRaw);
    const stagedLines = normalizeDiffLines(stagedDiffRaw);
    const unstagedCount =
      typeof unstagedDiffRaw?.additions === 'number' || typeof unstagedDiffRaw?.deletions === 'number'
        ? (unstagedDiffRaw.additions || 0) + (unstagedDiffRaw.deletions || 0)
        : unstagedLines.length;
    const stagedCount =
      typeof stagedDiffRaw?.additions === 'number' || typeof stagedDiffRaw?.deletions === 'number'
        ? (stagedDiffRaw.additions || 0) + (stagedDiffRaw.deletions || 0)
        : stagedLines.length;

    const activeLines = diffMode === 'staged' ? stagedLines : unstagedLines;
    const emptyMsg =
      diffMode === 'staged'
        ? `${activeFile} 在暂存区 (Index) 与 HEAD 之间没有差异。`
        : `${activeFile} 在工作区 (Working Tree) 与暂存区 (Index) 之间没有差异。`;

    els.rightContent.innerHTML = `
      <div class="git-diff-toolbar">
        <div class="git-diff-mode-group">
          <button type="button" class="git-diff-mode-btn${diffMode === 'unstaged' ? ' is-active' : ''}" data-diff-mode="unstaged">
            未暂存 (Working vs Index)${unstagedCount ? ` · ${unstagedCount}` : ''}
          </button>
          <button type="button" class="git-diff-mode-btn${diffMode === 'staged' ? ' is-active' : ''}" data-diff-mode="staged">
            已暂存 (Index vs HEAD)${stagedCount ? ` · ${stagedCount}` : ''}
          </button>
        </div>
        <div class="git-pane-actions">
          ${
            diffMode === 'unstaged' && unstagedLines.length > 0
              ? `<button type="button" class="git-icon-btn git-icon-btn--success" data-quick-run="git add ${escapeHtml(quoteArg(activeFile))}">+ 暂存此文件</button>`
              : ''
          }
          ${
            diffMode === 'staged' && stagedLines.length > 0
              ? `<button type="button" class="git-icon-btn git-icon-btn--warn" data-quick-run="git restore --staged ${escapeHtml(quoteArg(activeFile))}">− 取消暂存</button>`
              : ''
          }
        </div>
      </div>
      <div class="git-diff-scroll">
        ${renderUnifiedDiffTable(activeLines, emptyMsg)}
      </div>
    `;
  }

  function renderConflictView() {
    const conflictsMap = snapshot?.conflicts || {};
    const conflictedFiles = Array.from(
      new Set([...(snapshot?.status?.conflicted || []), ...Object.keys(conflictsMap)])
    );

    if (conflictedFiles.length === 0) {
      els.rightContent.innerHTML = `
        <div class="git-editor-empty">
          <div style="font-size:22px;color:var(--green);">✓</div>
          <div style="color:var(--text-secondary);font-weight:600;">当前没有合并冲突</div>
          <div>当 <code>git merge</code>、<code>git rebase</code> 或 <code>git cherry-pick</code> 产生冲突时，这里会自动高亮并展示 Ours / Theirs 对比与一键解决按钮。</div>
        </div>
      `;
      return;
    }

    const targetFile = conflictedFiles.includes(activeFile) ? activeFile : conflictedFiles[0];
    if (targetFile && activeFile !== targetFile) {
      activeFile = targetFile;
    }

    const hasConflictEntry = Object.prototype.hasOwnProperty.call(conflictsMap, targetFile);
    const info = hasConflictEntry ? conflictsMap[targetFile] : {};
    const currentContent = snapshot?.workingTree?.[targetFile] ?? '';
    const isResolved = hasConflictEntry ? Boolean(info.resolved) : !hasConflictMarkers(currentContent);
    const oursLabel = info.oursLabel || 'HEAD (当前更改)';
    const theirsLabel = info.theirsLabel || '传入更改';
    const hasBase = typeof info.base === 'string';

    const pillsHtml = conflictedFiles
      .map((f) => {
        const c = conflictsMap[f];
        const res = Boolean(c?.resolved);
        return `
          <button
            type="button"
            class="git-conflict-file-pill${res ? ' is-resolved' : ''}${f === targetFile ? ' is-active' : ''}"
            data-select-conflict-file="${escapeHtml(f)}"
          >
            <span>${res ? '✓' : '!'}</span>
            <span>${escapeHtml(f)}</span>
          </button>
        `;
      })
      .join('');

    els.rightContent.innerHTML = `
      <div class="git-conflict-scroll">
        <div class="git-conflict-file-pills">${pillsHtml}</div>

        <div class="git-conflict-card">
          <div class="git-conflict-card-head">
            <div class="git-editor-filepath">
              <span>${escapeHtml(targetFile)}</span>
              <span class="badge ${isResolved ? 'badge-green' : 'badge-red'}">${isResolved ? '冲突已解决 · 待 git add' : '存在未解决冲突'}</span>
            </div>
            <button type="button" class="git-icon-btn" data-action="edit-conflict-manually">在编辑器中手动修改</button>
          </div>

          <div class="git-conflict-actions">
            <button type="button" class="git-conflict-btn git-conflict-btn--ours" data-resolve-file="${escapeHtml(targetFile)}" data-resolve-strategy="ours">
              采用当前更改 (Ours)
            </button>
            <button type="button" class="git-conflict-btn git-conflict-btn--theirs" data-resolve-file="${escapeHtml(targetFile)}" data-resolve-strategy="theirs">
              采用传入更改 (Theirs)
            </button>
            <button type="button" class="git-conflict-btn git-conflict-btn--both" data-resolve-file="${escapeHtml(targetFile)}" data-resolve-strategy="both">
              保留双方更改 (Both)
            </button>
            <button
              type="button"
              class="git-icon-btn git-icon-btn--success"
              style="margin-left:auto;"
              data-quick-run="git add ${escapeHtml(quoteArg(targetFile))}"
              ${isResolved ? '' : 'disabled title="请先选择一种解决方案或在编辑器中移除冲突标记"'}
            >
              ✓ 暂存此文件 (git add)
            </button>
          </div>

          <div class="git-conflict-blocks">
            ${
              typeof info.ours === 'string'
                ? `
                  <div class="git-conflict-side git-conflict-side--ours">
                    <div class="git-conflict-side-head">
                      <span>&lt;&lt;&lt;&lt;&lt;&lt;&lt; 当前更改 (Ours)</span>
                      <span>${escapeHtml(oursLabel)}</span>
                    </div>
                    <pre class="git-conflict-code">${escapeHtml(info.ours)}</pre>
                  </div>
                `
                : ''
            }
            ${
              typeof info.theirs === 'string'
                ? `
                  <div class="git-conflict-side git-conflict-side--theirs">
                    <div class="git-conflict-side-head">
                      <span>&gt;&gt;&gt;&gt;&gt;&gt;&gt; 传入更改 (Theirs)</span>
                      <span>${escapeHtml(theirsLabel)}</span>
                    </div>
                    <pre class="git-conflict-code">${escapeHtml(info.theirs)}</pre>
                  </div>
                `
                : ''
            }
            ${
              hasBase
                ? `
                  <details class="git-conflict-side git-conflict-side--base">
                    <summary class="git-conflict-side-head" style="cursor:pointer;">
                      <span>共同祖先内容 (Merge Base)</span>
                      <span>点击展开</span>
                    </summary>
                    <pre class="git-conflict-code">${escapeHtml(info.base)}</pre>
                  </details>
                `
                : ''
            }
            <div>
              <div class="git-section-label" style="margin-bottom:5px;">
                <span>当前工作区文件内容预览</span>
              </div>
              ${renderMarkerPreview(currentContent)}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- Event Delegation ----------

  function onRootClick(e) {
    if (destroyed) return;
    const target = e.target;

    // Left rail tabs
    const leftTabBtn = target.closest('[data-left-tab]');
    if (leftTabBtn) {
      setLeftTab(leftTabBtn.dataset.leftTab);
      return;
    }

    // Mission selection
    const missionBtn = target.closest('[data-select-mission]');
    if (missionBtn) {
      const idx = Number(missionBtn.dataset.selectMission);
      if (Number.isInteger(idx) && idx !== activeMissionIdx) {
        loadMission(idx);
      }
      return;
    }

    // Hints toggle / reveal more
    if (target.closest('[data-action="toggle-hints"]')) {
      hintsExpanded = !hintsExpanded;
      renderMissionDetail();
      return;
    }
    if (target.closest('[data-action="more-hint"]')) {
      revealedHintCount += 1;
      renderMissionDetail();
      return;
    }

    // Reset / Next mission
    if (target.closest('[data-action="reset-mission"]')) {
      loadMission(activeMissionIdx);
      showToast('已重置当前关卡到初始状态', 'warn');
      return;
    }
    if (
      target.closest('[data-action="next-mission"]') ||
      target.closest('[data-action="next-mission-inline"]')
    ) {
      if (activeMissionIdx < missions.length - 1) {
        loadMission(activeMissionIdx + 1);
      }
      return;
    }

    // Terminal header buttons
    if (target.closest('[data-action="term-clear"]')) {
      terminal?.clear();
      terminal?.focus();
      return;
    }
    if (target.closest('[data-action="term-help"]')) {
      executeCommandInTerminal('help');
      return;
    }

    // Quick command chips & quick-run buttons
    const quickRunBtn = target.closest('[data-quick-run]');
    if (quickRunBtn) {
      e.stopPropagation();
      const cmd = quickRunBtn.dataset.quickRun;
      if (cmd) executeCommandInTerminal(cmd);
      return;
    }

    // SCM command action buttons (must be checked BEFORE data-scm-open row click)
    const scmCmdBtn = target.closest('[data-scm-cmd]');
    if (scmCmdBtn) {
      e.stopPropagation();
      const cmd = scmCmdBtn.dataset.scmCmd;
      if (cmd) executeCommandInTerminal(cmd);
      return;
    }

    // SCM quick commit button
    if (target.closest('[data-action="scm-commit"]')) {
      const msgEl = els.scmBody?.querySelector('[data-scm-commit-msg]');
      const msg = msgEl ? msgEl.value.trim() : '';
      if (!msg) {
        showToast('请先输入提交信息 (Commit Message)', 'warn');
        msgEl?.focus();
        return;
      }
      if (msgEl) msgEl.value = '';
      executeCommandInTerminal(`git commit -m ${quoteArg(msg)}`);
      return;
    }

    // SCM row open file in appropriate right view
    const scmRow = target.closest('[data-scm-open]');
    if (scmRow) {
      const file = scmRow.dataset.scmOpen;
      const viewHint = scmRow.dataset.scmView;
      if (file) activeFile = file;
      if (viewHint === 'conflict') {
        setRightView('conflict');
      } else if (viewHint === 'diff-staged') {
        diffMode = 'staged';
        setRightView('diff');
      } else if (viewHint === 'diff-unstaged') {
        diffMode = 'unstaged';
        setRightView('diff');
      } else {
        setRightView('editor');
      }
      renderFileTabs();
      return;
    }

    // Inspect commit from Reflog or Parent link
    const inspectBtn = target.closest('[data-inspect-commit]');
    if (inspectBtn) {
      const hash = inspectBtn.dataset.inspectCommit;
      if (hash) {
        selectedCommitHash = hash;
        renderGraph();
        renderCommitDrawer();
      }
      return;
    }

    if (target.closest('[data-action="close-commit-drawer"]')) {
      selectedCommitHash = null;
      renderGraph();
      renderCommitDrawer();
      return;
    }

    // File tabs & inline creator
    const fileTab = target.closest('[data-select-file]');
    if (fileTab) {
      const file = fileTab.dataset.selectFile;
      if (file) {
        activeFile = file;
        renderFileTabs();
        renderRightContent();
      }
      return;
    }

    if (target.closest('[data-action="start-new-file"]')) {
      isCreatingFile = true;
      renderFileTabs();
      return;
    }

    if (target.closest('[data-action="cancel-new-file"]')) {
      isCreatingFile = false;
      renderFileTabs();
      return;
    }

    // Right view mode tabs
    const rightViewBtn = target.closest('[data-right-view]');
    if (rightViewBtn) {
      setRightView(rightViewBtn.dataset.rightView);
      return;
    }

    if (target.closest('[data-action="open-conflict-view"]')) {
      const conflicted = snapshot?.status?.conflicted || [];
      if (conflicted.length > 0 && !conflicted.includes(activeFile)) {
        activeFile = conflicted[0];
        renderFileTabs();
      }
      setRightView('conflict');
      return;
    }

    if (target.closest('[data-action="edit-conflict-manually"]')) {
      setRightView('editor');
      return;
    }

    // Editor toolbar actions
    if (target.closest('[data-action="editor-save"]')) {
      saveActiveEditor({ stageAfter: false });
      return;
    }

    if (target.closest('[data-action="editor-save-stage"]')) {
      saveActiveEditor({ stageAfter: true });
      return;
    }

    if (target.closest('[data-action="editor-delete"]')) {
      if (repo && activeFile) {
        const deletedName = activeFile;
        repo.deleteFile(deletedName);
        editorDrafts.delete(deletedName);
        activeFile = null;
        syncAfterRepoChange({ autoSwitchConflict: false });
        showToast(`已从工作区删除 ${deletedName}`, 'warn');
      }
      return;
    }

    // Diff mode switch
    const diffModeBtn = target.closest('[data-diff-mode]');
    if (diffModeBtn) {
      diffMode = diffModeBtn.dataset.diffMode === 'staged' ? 'staged' : 'unstaged';
      renderDiffView();
      return;
    }

    // Conflict file selector
    const conflictFileBtn = target.closest('[data-select-conflict-file]');
    if (conflictFileBtn) {
      const file = conflictFileBtn.dataset.selectConflictFile;
      if (file) {
        activeFile = file;
        renderFileTabs();
        renderConflictView();
      }
      return;
    }

    // Conflict resolution strategy buttons (Ours / Theirs / Both)
    const resolveBtn = target.closest('[data-resolve-strategy]');
    if (resolveBtn && repo) {
      const file = resolveBtn.dataset.resolveFile;
      const strategy = resolveBtn.dataset.resolveStrategy;
      if (file && strategy && typeof repo.resolveConflict === 'function') {
        repo.resolveConflict(file, strategy);
        editorDrafts.delete(file);
        syncAfterRepoChange({ autoSwitchConflict: false });
        const labelMap = {
          ours: '采用当前更改 (Ours)',
          theirs: '采用传入更改 (Theirs)',
          both: '保留双方更改 (Both)',
        };
        showToast(`已对 ${file} 应用「${labelMap[strategy] || strategy}」，请执行 git add 暂存`, 'success');
      }
    }
  }

  function onRootSubmit(e) {
    if (destroyed) return;
    const form = e.target.closest('[data-new-file-form]');
    if (!form) return;
    e.preventDefault();
    const inp = form.querySelector('[data-new-file-input]');
    const rawName = inp ? inp.value.trim() : '';
    const cleaned = rawName.replace(/^\/+/, '').replace(/\.\./g, '');
    if (!cleaned) {
      isCreatingFile = false;
      renderFileTabs();
      return;
    }
    if (repo) {
      if (!(cleaned in (snapshot?.workingTree || {}))) {
        repo.writeFile(cleaned, '');
      }
      activeFile = cleaned;
      isCreatingFile = false;
      setRightView('editor');
      syncAfterRepoChange({ autoSwitchConflict: false });
      showToast(`已创建文件 ${cleaned}`, 'success');
      const textarea = els.rightContent?.querySelector('[data-editor-textarea]');
      textarea?.focus();
    }
  }

  function onRootKeyDown(e) {
    if (destroyed) return;
    if (e.key === 'Escape' && isCreatingFile) {
      isCreatingFile = false;
      renderFileTabs();
    }
  }

  root.addEventListener('click', onRootClick);
  root.addEventListener('submit', onRootSubmit);
  root.addEventListener('keydown', onRootKeyDown);

  // Mount interactive Git terminal
  terminal = createTerminal(els.terminalHost, {
    promptFn: () => buildPromptHtml(),
    onCommand: (cmd) => handleTerminalCommand(cmd),
    onAutocomplete: (input) => (repo && typeof repo.getCompletions === 'function' ? repo.getCompletions(input) : []),
    onInterrupt: () => {
      terminal?.print('操作已中断。', 'muted');
    },
    placeholder: '输入 git status / git add . / git commit -m "..." (Tab 补全)...',
  });

  // Load initial mission and emit initial progress sync
  loadMission(activeMissionIdx, { announce: true });

  return {
    refresh() {
      if (destroyed || !repo) return;
      snapshot = repo.getSnapshot();
      renderAll();
      terminal?.setPrompt(buildPromptHtml());
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (toastTimer) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      root.removeEventListener('click', onRootClick);
      root.removeEventListener('submit', onRootSubmit);
      root.removeEventListener('keydown', onRootKeyDown);
      terminal?.destroy();
      terminal = null;
      container.innerHTML = '';
    },
  };
}
