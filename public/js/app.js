/**
 * 综合 Lab 练习站 — App Shell Controller
 * Handles view navigation (tabs, Hub cards, URL hash, Alt+1/2/3),
 * lazy-mounting of Git & GPU labs with error boundaries,
 * and localStorage progress persistence (`integrated_lab_progress_v1`).
 */

const STORAGE_KEY = 'integrated_lab_progress_v1';
const VALID_VIEWS = new Set(['hub', 'git', 'gpu']);

const DEFAULT_TOTALS = Object.freeze({
  git: 10,
  gpu: 5,
});

const LAB_CONFIG = Object.freeze({
  git: {
    label: 'Git 实战 Lab',
    modulePath: './git/git-lab-ui.js',
    exportName: 'mountGitLab',
    containerId: 'view-git',
  },
  gpu: {
    label: 'GPU 训练模拟器',
    modulePath: './gpu/gpu-lab-ui.js',
    exportName: 'mountGpuLab',
    containerId: 'view-gpu',
  },
});

function createDefaultProgress() {
  return {
    git: { completedIds: [], total: DEFAULT_TOTALS.git },
    gpu: { completedIds: [], total: DEFAULT_TOTALS.gpu },
  };
}

function sanitizeCompletedIds(ids) {
  if (!Array.isArray(ids)) return [];
  const seen = new Set();
  const clean = [];
  for (const id of ids) {
    const str = String(id ?? '').trim();
    if (!str || str === 'sandbox' || seen.has(str)) continue;
    seen.add(str);
    clean.push(str);
  }
  return clean;
}

function sanitizeTotal(total, fallback) {
  const num = Number(total);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

function loadProgress() {
  const fallback = createDefaultProgress();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    return {
      git: {
        completedIds: sanitizeCompletedIds(parsed.git?.completedIds),
        total: sanitizeTotal(parsed.git?.total, DEFAULT_TOTALS.git),
      },
      gpu: {
        completedIds: sanitizeCompletedIds(parsed.gpu?.completedIds),
        total: sanitizeTotal(parsed.gpu?.total, DEFAULT_TOTALS.gpu),
      },
    };
  } catch {
    return fallback;
  }
}

function saveProgress(progress) {
  try {
    const payload = {
      git: {
        completedIds: progress.git.completedIds,
        total: progress.git.total,
      },
      gpu: {
        completedIds: progress.gpu.completedIds,
        total: progress.gpu.total,
      },
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseViewFromHash(hashValue) {
  const cleaned = String(hashValue ?? '')
    .replace(/^#\/?/, '')
    .trim()
    .toLowerCase();
  return VALID_VIEWS.has(cleaned) ? cleaned : 'hub';
}

function initApp() {
  const progress = loadProgress();
  let activeView = 'hub';
  let toastTimer = null;

  const labStates = {
    git: { status: 'idle', instance: null, loadAttempts: 0 },
    gpu: { status: 'idle', instance: null, loadAttempts: 0 },
  };

  // Query DOM elements matching public/index.html
  const viewEls = {
    hub: document.getElementById('view-hub'),
    git: document.getElementById('view-git'),
    gpu: document.getElementById('view-gpu'),
  };

  const navTabEls = Array.from(document.querySelectorAll('.nav-tab[data-view]'));
  const brandBtnEl = document.querySelector('.brand-btn[data-view]');
  const launchBtnEls = Array.from(document.querySelectorAll('[data-launch]'));
  const resetBtnEl = document.getElementById('hub-reset-progress-btn');

  // Progress DOM bindings
  const els = {
    tabGitCount: document.getElementById('tab-git-count'),
    tabGpuCount: document.getElementById('tab-gpu-count'),
    topbarProgressText: document.getElementById('topbar-progress-text'),
    topbarProgressBar: document.getElementById('topbar-progress-bar'),
    hubOverallPct: document.getElementById('hub-overall-pct'),
    hubOverallCount: document.getElementById('hub-overall-count'),
    hubOverallBar: document.getElementById('hub-overall-bar'),
    hubGitCount: document.getElementById('hub-git-count'),
    hubGitPct: document.getElementById('hub-git-pct'),
    hubGitBar: document.getElementById('hub-git-bar'),
    hubGitCta: document.getElementById('hub-git-cta'),
    hubGpuCount: document.getElementById('hub-gpu-count'),
    hubGpuPct: document.getElementById('hub-gpu-pct'),
    hubGpuBar: document.getElementById('hub-gpu-bar'),
    hubGpuCta: document.getElementById('hub-gpu-cta'),
  };

  function showToast(message) {
    let toastEl = document.getElementById('app-shell-toast');
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'app-shell-toast';
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.hidden = false;

    if (toastTimer) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 2600);
  }

  function renderProgressUI() {
    const gitTotal = progress.git.total;
    const gitDone = Math.min(progress.git.completedIds.length, gitTotal);
    const gitPct = gitTotal > 0 ? Math.round((gitDone / gitTotal) * 100) : 0;

    const gpuTotal = progress.gpu.total;
    const gpuDone = Math.min(progress.gpu.completedIds.length, gpuTotal);
    const gpuPct = gpuTotal > 0 ? Math.round((gpuDone / gpuTotal) * 100) : 0;

    const overallTotal = gitTotal + gpuTotal;
    const overallDone = gitDone + gpuDone;
    const overallPct = overallTotal > 0 ? Math.round((overallDone / overallTotal) * 100) : 0;

    if (els.tabGitCount) els.tabGitCount.textContent = `${gitDone}/${gitTotal}`;
    if (els.tabGpuCount) els.tabGpuCount.textContent = `${gpuDone}/${gpuTotal}`;

    if (els.topbarProgressText) els.topbarProgressText.textContent = `${overallDone} / ${overallTotal}`;
    if (els.topbarProgressBar) els.topbarProgressBar.style.width = `${overallPct}%`;

    if (els.hubOverallPct) els.hubOverallPct.textContent = `${overallPct}%`;
    if (els.hubOverallCount) els.hubOverallCount.textContent = `${overallDone} / ${overallTotal}`;
    if (els.hubOverallBar) els.hubOverallBar.style.width = `${overallPct}%`;

    if (els.hubGitCount) els.hubGitCount.textContent = `${gitDone} / ${gitTotal}`;
    if (els.hubGitPct) els.hubGitPct.textContent = `(${gitPct}%)`;
    if (els.hubGitBar) els.hubGitBar.style.width = `${gitPct}%`;
    if (els.hubGitCta) {
      if (gitDone >= gitTotal && gitTotal > 0) {
        els.hubGitCta.textContent = '重温 Git 实战 Lab / 自由沙盒';
      } else if (gitDone > 0) {
        els.hubGitCta.textContent = `继续 Git 实战 Lab (${gitDone}/${gitTotal})`;
      } else {
        els.hubGitCta.textContent = '进入 Git 实战 Lab';
      }
    }

    if (els.hubGpuCount) els.hubGpuCount.textContent = `${gpuDone} / ${gpuTotal}`;
    if (els.hubGpuPct) els.hubGpuPct.textContent = `(${gpuPct}%)`;
    if (els.hubGpuBar) els.hubGpuBar.style.width = `${gpuPct}%`;
    if (els.hubGpuCta) {
      if (gpuDone >= gpuTotal && gpuTotal > 0) {
        els.hubGpuCta.textContent = '重温 GPU 训练模拟器 / 自由沙盒';
      } else if (gpuDone > 0) {
        els.hubGpuCta.textContent = `继续 GPU 训练模拟器 (${gpuDone}/${gpuTotal})`;
      } else {
        els.hubGpuCta.textContent = '进入 GPU 训练模拟器';
      }
    }
  }

  function handleProgressChange(payload) {
    if (!payload || typeof payload !== 'object') return;
    const lab = payload.lab;
    if (lab !== 'git' && lab !== 'gpu') return;

    const nextCompleted = sanitizeCompletedIds(payload.completedIds);
    const nextTotal = sanitizeTotal(payload.total, DEFAULT_TOTALS[lab]);

    progress[lab] = {
      completedIds: nextCompleted,
      total: nextTotal,
    };

    saveProgress(progress);
    renderProgressUI();
  }

  function renderLoadingState(container, label) {
    container.innerHTML = `
      <div class="lab-loading-state">
        <div class="lab-loading-card">
          <div class="lab-spinner" aria-hidden="true"></div>
          <div>
            <div style="font-weight: 600; color: var(--text);">正在加载 ${escapeHtml(label)}...</div>
            <div class="muted" style="font-size: 12px; margin-top: 2px;">初始化本地引擎、终端与实时可视化面板</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderErrorBoundary(container, labKey, err) {
    const cfg = LAB_CONFIG[labKey];
    const detail = err instanceof Error ? err.stack || err.message : String(err ?? 'Unknown error');

    container.innerHTML = `
      <div class="lab-error-boundary">
        <div class="lab-error-card" role="alert">
          <h2 class="lab-error-title">${escapeHtml(cfg.label)} 加载失败</h2>
          <p class="lab-error-msg">
            无法加载或初始化实验模块（<code>${escapeHtml(cfg.modulePath)}</code>）。请确认本地服务正常运行且对应模块文件完整。
          </p>
          <pre class="lab-error-detail">${escapeHtml(detail)}</pre>
          <div class="lab-error-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="retry-lab">重试加载</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="back-hub">返回总览 Hub</button>
          </div>
        </div>
      </div>
    `;

    const retryBtn = container.querySelector('[data-action="retry-lab"]');
    const backBtn = container.querySelector('[data-action="back-hub"]');

    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        labStates[labKey].status = 'idle';
        ensureLabMounted(labKey);
      });
    }
    if (backBtn) {
      backBtn.addEventListener('click', () => navigate('hub'));
    }
  }

  async function ensureLabMounted(labKey) {
    const cfg = LAB_CONFIG[labKey];
    const state = labStates[labKey];
    const container = viewEls[labKey];
    if (!cfg || !state || !container) return;

    if (state.status === 'mounted') {
      try {
        state.instance?.refresh?.();
      } catch {
        // Ignore non-fatal refresh errors
      }
      return;
    }

    if (state.status === 'loading') {
      return;
    }

    state.status = 'loading';
    state.loadAttempts += 1;
    renderLoadingState(container, cfg.label);

    const specifier =
      state.loadAttempts > 1 ? `${cfg.modulePath}?retry=${Date.now()}` : cfg.modulePath;

    try {
      const mod = await import(specifier);
      const mountFn = mod?.[cfg.exportName];
      if (typeof mountFn !== 'function') {
        throw new Error(`模块 ${cfg.modulePath} 未导出函数 ${cfg.exportName}()`);
      }

      container.innerHTML = '';

      const ctx = {
        onProgressChange: handleProgressChange,
        navigate,
        initialCompletedIds: [...progress[labKey].completedIds],
      };

      const instance = await mountFn(container, ctx);
      state.instance = instance || null;
      state.status = 'mounted';
    } catch (err) {
      state.status = 'error';
      state.instance = null;
      renderErrorBoundary(container, labKey, err);
    }
  }

  function updateTitleForView(view) {
    if (view === 'git') {
      document.title = 'Git 实战 Lab — 综合 Lab 练习站';
    } else if (view === 'gpu') {
      document.title = 'GPU 训练模拟器 — 综合 Lab 练习站';
    } else {
      document.title = '综合 Lab 练习站 — Git 实战 & GPU 训练模拟器';
    }
  }

  function navigate(view, { updateHash = true } = {}) {
    const target = VALID_VIEWS.has(view) ? view : 'hub';
    activeView = target;

    for (const [key, panelEl] of Object.entries(viewEls)) {
      if (!panelEl) continue;
      panelEl.hidden = key !== target;
    }

    for (const tabEl of navTabEls) {
      const isSelected = tabEl.dataset.view === target;
      tabEl.classList.toggle('is-active', isSelected);
      tabEl.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    }

    updateTitleForView(target);

    if (updateHash) {
      const desiredHash = `#${target}`;
      if (window.location.hash !== desiredHash) {
        window.location.hash = desiredHash;
      }
    }

    if (target === 'git' || target === 'gpu') {
      ensureLabMounted(target);
    } else {
      renderProgressUI();
    }
  }

  function performResetProgress() {
    progress.git = { completedIds: [], total: DEFAULT_TOTALS.git };
    progress.gpu = { completedIds: [], total: DEFAULT_TOTALS.gpu };

    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }

    // Reset any already-mounted lab instances so their checklists stay in sync
    for (const labKey of ['git', 'gpu']) {
      const state = labStates[labKey];
      if (state.status === 'mounted') {
        try {
          state.instance?.destroy?.();
        } catch {
          // Ignore cleanup errors
        }
        state.instance = null;
        state.status = 'idle';
        if (viewEls[labKey]) {
          viewEls[labKey].innerHTML = '';
        }
      }
    }

    renderProgressUI();
    showToast('已重置所有关卡通关进度记录');
  }

  function openResetConfirmModal() {
    const existing = document.getElementById('reset-progress-modal');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'reset-progress-modal';
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="reset-modal-title">
        <div class="modal-header">
          <span id="reset-modal-title">重置本地通关进度</span>
          <button type="button" class="btn btn-ghost btn-xs" data-modal-close aria-label="关闭">✕</button>
        </div>
        <div class="modal-body">
          <p style="margin: 0; color: var(--text-secondary); font-size: 13.5px; line-height: 1.6;">
            确定要清除保存在本地浏览器中的 <strong>Git 实战 Lab</strong> 与 <strong>GPU 训练模拟器</strong> 关卡完成记录吗？此操作不可撤销。
          </p>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>取消</button>
          <button type="button" class="btn btn-danger btn-sm" data-modal-confirm>确认重置</button>
        </div>
      </div>
    `;

    const closeModal = () => {
      document.removeEventListener('keydown', onModalKeyDown);
      backdrop.remove();
    };

    const onModalKeyDown = (e) => {
      if (e.key === 'Escape') {
        closeModal();
      }
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
        closeModal();
        return;
      }
      if (e.target.closest('[data-modal-confirm]')) {
        performResetProgress();
        closeModal();
      }
    });

    document.addEventListener('keydown', onModalKeyDown);
    document.body.appendChild(backdrop);

    const confirmBtn = backdrop.querySelector('[data-modal-confirm]');
    if (confirmBtn) confirmBtn.focus();
  }

  // Wire navigation interactions
  for (const tabEl of navTabEls) {
    tabEl.addEventListener('click', () => {
      navigate(tabEl.dataset.view || 'hub');
    });
  }

  if (brandBtnEl) {
    brandBtnEl.addEventListener('click', () => {
      navigate(brandBtnEl.dataset.view || 'hub');
    });
  }

  for (const btn of launchBtnEls) {
    btn.addEventListener('click', () => {
      navigate(btn.dataset.launch || 'hub');
    });
  }

  if (resetBtnEl) {
    resetBtnEl.addEventListener('click', openResetConfirmModal);
  }

  // Hash navigation (Back/Forward & manual hash edits)
  window.addEventListener('hashchange', () => {
    const nextView = parseViewFromHash(window.location.hash);
    if (nextView !== activeView) {
      navigate(nextView, { updateHash: false });
    }
  });

  // Global Alt+1 / Alt+2 / Alt+3 workspace switcher
  window.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === '1' || e.code === 'Digit1') {
      e.preventDefault();
      navigate('hub');
    } else if (e.key === '2' || e.code === 'Digit2') {
      e.preventDefault();
      navigate('git');
    } else if (e.key === '3' || e.code === 'Digit3') {
      e.preventDefault();
      navigate('gpu');
    }
  });

  // Initial render & route activation
  renderProgressUI();
  const initialView = parseViewFromHash(window.location.hash);
  navigate(initialView, { updateHash: Boolean(window.location.hash) });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
