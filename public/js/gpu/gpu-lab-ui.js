/**
 * GPU Training Simulator Workbench UI
 * Interactive cluster telemetry, VRAM breakdown, Step Profiler, real-time SVG charts,
 * live nvidia-smi console, editable train.py script, and authentic GPU shell terminal.
 */

import { createTerminal } from '../shared/terminal-ui.js';
import { GPU_PROFILES, MODEL_PROFILES, GpuTrainingSimulator } from './gpu-engine.js';
import {
  GPU_MISSIONS,
  generateTrainPy,
  parseTrainPyConfig,
  evaluateGpuMission,
} from './gpu-missions.js';
import {
  renderLineChart,
  renderVramBreakdown,
  renderStepProfiler,
} from './gpu-charts.js';

const STORAGE_KEY = 'integrated_lab_progress_v1';

const SPEED_OPTIONS = [1, 2, 5, 10];
const GPU_COUNT_OPTIONS = [1, 2, 4, 8];
const PRECISION_OPTIONS = [
  { value: 'fp32', label: 'FP32' },
  { value: 'fp16', label: 'FP16' },
  { value: 'bf16', label: 'BF16' },
];
const ZERO_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 1, label: 'ZeRO-1' },
  { value: 2, label: 'ZeRO-2' },
  { value: 3, label: 'ZeRO-3' },
];
const WORKER_OPTIONS = [0, 2, 4, 8];
const BATCH_SIZE_OPTIONS = [1, 2, 4, 8, 16, 32, 64, 128];
const GRAD_ACCUM_OPTIONS = [1, 2, 4, 8, 16];
const GRAD_CLIP_OPTIONS = [
  { value: 0, label: '关闭 (0)' },
  { value: 0.5, label: '0.5' },
  { value: 1.0, label: '1.0' },
  { value: 2.0, label: '2.0' },
  { value: 5.0, label: '5.0' },
];
const LR_PRESETS = [
  { value: 1e-5, label: '1e-5' },
  { value: 5e-5, label: '5e-5' },
  { value: 1e-4, label: '1e-4' },
  { value: 3e-4, label: '3e-4' },
  { value: 1e-3, label: '1e-3' },
  { value: 5e-3, label: '5e-3' },
];

const FAULT_DEFINITIONS = [
  {
    type: 'oom_spike',
    title: '注入 CUDA OOM 尖峰',
    desc: '模拟突发长序列/显存碎片，立即触发显存溢出异常',
  },
  {
    type: 'grad_spike',
    title: '注入梯度爆炸 (Grad Spike)',
    desc: '模拟异常样本引发梯度范数激增与数值不稳定',
  },
  {
    type: 'thermal_throttle',
    title: '注入高温降频 (Thermal Throttle)',
    desc: '模拟机房散热故障，GPU 温度飙升并触发核心降频',
  },
  {
    type: 'dataloader_stall',
    title: '注入 DataLoader I/O 抖动',
    desc: '模拟磁盘/网络存储阻塞，导致 GPU 算力饥饿掉帧',
  },
];

const QUICK_COMMANDS = [
  { label: 'python train.py', cmd: 'python train.py' },
  { label: 'nvidia-smi', cmd: 'nvidia-smi' },
  { label: 'torchrun --nproc_per_node=4 train.py', cmd: 'torchrun --nproc_per_node=4 train.py' },
  { label: 'nvtop', cmd: 'nvtop' },
  { label: 'cat train.py', cmd: 'cat train.py' },
];

const STATUS_META = {
  idle: { label: 'IDLE', cls: '' },
  running: { label: 'TRAINING', cls: 'is-running' },
  paused: { label: 'PAUSED', cls: 'is-paused' },
  completed: { label: 'COMPLETED', cls: 'is-completed' },
  oom: { label: 'CUDA OOM', cls: 'is-oom' },
  nan: { label: 'NaN DIVERGED', cls: 'is-nan' },
  stopped: { label: 'IDLE', cls: '' },
  error: { label: 'ERROR', cls: 'is-error' },
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTickIntervalMs(speed) {
  const s = Math.max(0.5, Number(speed) || 1);
  if (s >= 10) return 35;
  if (s >= 5) return 65;
  if (s >= 4) return 80;
  if (s >= 3) return 105;
  if (s >= 2) return 145;
  return 260;
}

function formatLr(lr) {
  const n = Number(lr);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 0.01) return n.toExponential(1).replace('e-0', 'e-');
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function formatParams(paramsM) {
  const n = Number(paramsM);
  if (!Number.isFinite(n)) return '';
  if (n >= 1000) return `${(n / 1000).toFixed(1)}B`;
  return `${n.toFixed(1)}M`;
}

function formatEta(snap) {
  if (!snap || snap.status !== 'running') return '--:--';
  const totalSteps = Number(snap.totalSteps) || 0;
  const step = Number(snap.step) || 0;
  const remaining = Math.max(0, totalSteps - step);
  if (remaining === 0) return '00:00';
  const speed = Number(snap.config?.speedMultiplier) || 1;
  const secPerStep = getTickIntervalMs(speed) / 1000;
  const totalSec = Math.ceil(remaining * secPerStep);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function loadSavedCompletedIds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const ids = parsed?.gpu?.completedIds || parsed?.gpu || [];
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id !== 'sandbox') : [];
  } catch {
    return [];
  }
}

function classifyTerminalLine(line) {
  const text = String(line ?? '');
  if (/OutOfMemoryError|CUDA out of memory|Traceback|RuntimeError|FloatingPointError|NaN|Inf|ERROR|FAILED|fatal/i.test(text)) {
    return 'error';
  }
  if (/WARN|WARNING|Throttle|Bottleneck|KeyboardInterrupt|Stopped|Paused|Overfit/i.test(text)) {
    return 'warn';
  }
  if (/COMPLETED|PASSED|Mission|Success|Saved checkpoint|Training finished|通关/i.test(text)) {
    return 'success';
  }
  if (/^\s*Epoch\s+\d+|^\s*\[rank|\|\s*loss=|val_loss=|torchrun|python\s+train\.py/i.test(text)) {
    return 'info';
  }
  if (/^\+[-+]+\+$|^\|\s*(NVIDIA-SMI|GPU|Processes|Fan|===)/i.test(text)) {
    return 'code';
  }
  return '';
}

function normalizeHistorySeries(history, isPpl) {
  if (!history) {
    return {
      trainLoss: [],
      valLoss: [],
      trainMetric: [],
      valMetric: [],
      lr: [],
      gradNorm: [],
    };
  }

  // Shape A: Array of step records
  if (Array.isArray(history)) {
    const trainLoss = [];
    const valLoss = [];
    const trainMetric = [];
    const valMetric = [];
    const lr = [];
    const gradNorm = [];

    for (let i = 0; i < history.length; i++) {
      const h = history[i];
      if (!h) continue;
      const x = Number.isFinite(h.step) ? h.step : i + 1;
      if (h.trainLoss !== undefined) trainLoss.push({ x, y: h.trainLoss });
      if (h.valLoss !== undefined && h.valLoss !== null) valLoss.push({ x, y: h.valLoss });
      if (h.trainMetric !== undefined && h.trainMetric !== null) trainMetric.push({ x, y: h.trainMetric });
      const vm = h.valMetric ?? (isPpl ? (h.ppl ?? h.valPpl ?? h.metric) : (h.valAcc ?? h.accuracy ?? h.metric));
      if (vm !== undefined && vm !== null) valMetric.push({ x, y: vm });
      if (h.lr !== undefined) lr.push({ x, y: h.lr });
      if (h.gradNorm !== undefined) gradNorm.push({ x, y: h.gradNorm });
    }
    return { trainLoss, valLoss, trainMetric, valMetric, lr, gradNorm };
  }

  // Shape B: Object of arrays from GpuTrainingSimulator.getSnapshot().history
  const steps = Array.isArray(history.steps) ? history.steps : [];
  const mapArr = (arr, xArr = steps) => {
    if (!Array.isArray(arr)) return [];
    return arr.map((v, idx) => {
      if (v && typeof v === 'object' && 'y' in v) return v;
      const x = Array.isArray(xArr) && Number.isFinite(xArr[idx]) ? xArr[idx] : idx + 1;
      return { x, y: v };
    });
  };

  const rawValMetric =
    history.valMetric ||
    (isPpl ? history.ppl || history.valPpl || history.metric : history.valAcc || history.accuracy || history.metric) ||
    [];

  return {
    trainLoss: mapArr(history.trainLoss),
    valLoss: mapArr(history.valLoss, history.valSteps || steps),
    trainMetric: mapArr(history.trainMetric || []),
    valMetric: mapArr(rawValMetric, history.valSteps || steps),
    lr: mapArr(history.lr),
    gradNorm: mapArr(history.gradNorm),
  };
}

function inferSuggestionFix(suggestionText, errorType, config) {
  const s = String(suggestionText || '');
  const lower = s.toLowerCase();

  if (lower.includes('bf16')) {
    return { label: '一键切换 BF16', patch: { precision: 'bf16' } };
  }
  if (lower.includes('lora')) {
    return { label: '一键开启 LoRA', patch: { lora: true } };
  }
  if (lower.includes('checkpoint')) {
    return { label: '开启 Grad Checkpointing', patch: { gradCheckpointing: true } };
  }
  if (lower.includes('zero')) {
    const targetStage = config.numGpus > 1 ? 3 : 2;
    return { label: `启用 ZeRO-${targetStage}`, patch: { zeroStage: targetStage } };
  }
  if (lower.includes('gradscaler') || lower.includes('scaler')) {
    return { label: '开启 GradScaler', patch: { gradScaler: true } };
  }
  if (lower.includes('clip') || lower.includes('max_grad_norm') || lower.includes('裁剪')) {
    return { label: '开启梯度裁剪 (1.0)', patch: { maxGradNorm: 1.0 } };
  }
  if (lower.includes('warmup') || lower.includes('预热')) {
    return { label: '设置 Warmup 10%', patch: { warmupRatio: 0.1 } };
  }
  if (lower.includes('学习率') || lower.includes('lr') || lower.includes('learning rate')) {
    const nextLr = Math.min(3e-4, Math.max(1e-5, (Number(config.lr) || 1e-3) * 0.2));
    return { label: `降低 LR → ${formatLr(nextLr)}`, patch: { lr: nextLr } };
  }
  if (lower.includes('batch') || lower.includes('梯度累积') || lower.includes('grad_accum')) {
    const nextBatch = Math.max(1, Math.floor((Number(config.batchSize) || 4) / 2));
    const nextAccum = Math.min(16, (Number(config.gradAccumSteps) || 1) * 2);
    return {
      label: `Batch=${nextBatch}, Accum=${nextAccum}`,
      patch: { batchSize: nextBatch, gradAccumSteps: nextAccum },
    };
  }
  if (lower.includes('num_workers') || lower.includes('pin_memory')) {
    return { label: '优化 DataLoader (workers=4, pin)', patch: { numWorkers: 4, pinMemory: true } };
  }
  if (errorType === 'oom' && config.gpuId === 'rtx4090') {
    return { label: '开启硬件与超参面板', openConfig: true };
  }
  return null;
}

function getCoreMissions() {
  return GPU_MISSIONS.filter((m) => m.id !== 'sandbox');
}

function getMissionById(id) {
  return GPU_MISSIONS.find((m) => m.id === id) || GPU_MISSIONS[0];
}

function getGpuList() {
  return Object.entries(GPU_PROFILES).map(([key, profile]) => ({
    id: profile.id || key,
    ...profile,
  }));
}

function getModelList() {
  return Object.entries(MODEL_PROFILES).map(([key, profile]) => ({
    id: profile.id || key,
    ...profile,
  }));
}

function isModelPpl(modelId) {
  const m = MODEL_PROFILES[modelId];
  if (!m) return false;
  if (m.metricType === 'ppl' || m.metric === 'ppl' || m.metricName === 'PPL') return true;
  if (m.task === 'lm' || m.task === 'causal_lm' || m.isLanguageModel) return true;
  return modelId === 'gpt2_medium' || modelId === 'llama_7b';
}

/**
 * Mount the GPU Training Simulator Lab into container.
 * @param {HTMLElement} container
 * @param {object} [ctx]
 * @param {(payload: { lab: string, completedIds: string[], total: number }) => void} [ctx.onProgressChange]
 * @returns {{ refresh: () => void, destroy: () => void }}
 */
export function mountGpuLab(container, ctx = {}) {
  if (!container) {
    return { refresh() {}, destroy() {} };
  }

  const onProgressChange = typeof ctx.onProgressChange === 'function' ? ctx.onProgressChange : () => {};
  const coreMissions = getCoreMissions();
  const totalCoreMissions = coreMissions.length || 5;

  let activeMissionId = GPU_MISSIONS[0]?.id || 'sandbox';
  let activeRailTab = 'missions'; // 'missions' | 'config'
  let activeCenterTab = 'telemetry'; // 'telemetry' | 'smi' | 'editor'
  let terminalMode = 'normal'; // 'normal' | 'expanded' | 'collapsed'
  let faultMenuOpen = false;
  let editorDirty = false;
  let bannerDismissed = false;
  let missionJustPassedId = null;
  let liveLineActive = false;
  let tickTimer = null;
  let feedbackTimer = null;
  let destroyed = false;
  let renderedMissionShellKey = '';
  let lastObjectivesHtml = '';

  const completedIds = new Set(
    Array.isArray(ctx.initialCompletedIds)
      ? ctx.initialCompletedIds.filter((id) => typeof id === 'string' && id !== 'sandbox')
      : loadSavedCompletedIds()
  );
  if (Array.isArray(ctx.completedIds)) {
    for (const id of ctx.completedIds) {
      if (id && id !== 'sandbox') completedIds.add(id);
    }
  }

  const initialMission = getMissionById(activeMissionId);
  const sim = new GpuTrainingSimulator(initialMission?.initialConfig ? { ...initialMission.initialConfig } : {});

  // Build static workbench skeleton matching public/styles/gpu-lab.css
  container.innerHTML = `
    <div class="gpu-lab-shell">
      <!-- Top Action Bar -->
      <header class="gpu-lab-topbar">
        <div class="gpu-lab-topbar-left">
          <div class="gpu-lab-node-chip" title="当前训练计算节点">
            <span class="gpu-lab-node-dot"></span>
            <span data-el="node-label">gpu-node-01</span>
          </div>
          <div class="gpu-lab-status-pill" data-el="status-pill">
            <span class="gpu-lab-status-dot"></span>
            <span data-el="status-text">IDLE</span>
          </div>
          <div class="gpu-lab-counter" data-el="counter">
            <span>Epoch <strong data-el="cnt-epoch">0/5</strong></span>
            <span>Step <strong data-el="cnt-step">0/150</strong></span>
            <span>ETA <strong data-el="cnt-eta">--:--</strong></span>
          </div>
        </div>

        <div class="gpu-lab-topbar-right">
          <button type="button" class="gpu-lab-btn gpu-lab-btn-primary" data-action="run" title="运行当前配置下的 train.py">
            ▶ 运行 train.py
          </button>
          <button type="button" class="gpu-lab-btn" data-action="pause-resume" disabled title="暂停或恢复训练">
            ⏸ 暂停
          </button>
          <button type="button" class="gpu-lab-btn gpu-lab-btn-danger" data-action="stop" disabled title="发送 SIGINT (Ctrl+C) 停止训练">
            ■ 停止 (Ctrl+C)
          </button>

          <div class="gpu-lab-speed-group" role="group" aria-label="仿真倍速" data-el="speed-group">
            ${SPEED_OPTIONS.map(
              (sp) =>
                `<button type="button" class="gpu-lab-speed-btn" data-speed="${sp}">${sp}x</button>`
            ).join('')}
          </div>

          <div class="gpu-lab-fault-wrap">
            <button type="button" class="gpu-lab-btn gpu-lab-btn-accent" data-action="toggle-fault-menu" aria-haspopup="menu" aria-expanded="false">
              ⚡ 故障注入 ▾
            </button>
            <div class="gpu-lab-fault-menu" data-el="fault-menu" role="menu" hidden>
              ${FAULT_DEFINITIONS.map(
                (f) => `
                  <button type="button" class="gpu-lab-fault-item" role="menuitem" data-fault="${escapeHtml(f.type)}">
                    <strong>${escapeHtml(f.title)}</strong>
                    <span>${escapeHtml(f.desc)}</span>
                  </button>
                `
              ).join('')}
            </div>
          </div>
        </div>
      </header>

      <!-- Main Split Layout -->
      <div class="gpu-lab-main">
        <!-- Left Rail -->
        <aside class="gpu-lab-sidebar">
          <div class="gpu-lab-rail-tabs" role="tablist">
            <button type="button" class="gpu-lab-rail-tab is-active" role="tab" data-rail-tab="missions" aria-selected="true">
              排障实验 (<span data-el="rail-progress">0/${totalCoreMissions}</span>)
            </button>
            <button type="button" class="gpu-lab-rail-tab" role="tab" data-rail-tab="config" aria-selected="false">
              硬件与超参
            </button>
          </div>
          <div class="gpu-lab-sidebar-body">
            <div data-el="rail-missions"></div>
            <div data-el="rail-config" hidden></div>
          </div>
        </aside>

        <!-- Right Stage -->
        <section class="gpu-lab-stage">
          <!-- Center Tabbed Workspace -->
          <div class="gpu-lab-workspace">
            <div class="gpu-lab-center-tabs">
              <div class="gpu-lab-center-tab-list" role="tablist">
                <button type="button" class="gpu-lab-center-tab is-active" role="tab" data-center-tab="telemetry" aria-selected="true">
                  监控仪表盘
                </button>
                <button type="button" class="gpu-lab-center-tab" role="tab" data-center-tab="smi" aria-selected="false">
                  nvidia-smi 实时终端
                </button>
                <button type="button" class="gpu-lab-center-tab" role="tab" data-center-tab="editor" aria-selected="false">
                  train.py 程序编辑器
                </button>
              </div>
              <div class="gpu-lab-center-meta" data-el="center-meta"></div>
            </div>

            <!-- Tab 1: Telemetry -->
            <div class="gpu-lab-center-pane" data-pane="telemetry">
              <div data-el="alert-banner"></div>
              <div class="gpu-lab-gpu-grid" data-el="gpu-grid"></div>
              <div class="gpu-lab-diag-grid">
                <div data-el="vram-breakdown"></div>
                <div data-el="step-profiler"></div>
              </div>
              <div class="gpu-lab-charts-grid">
                <div data-el="chart-loss"></div>
                <div data-el="chart-metric"></div>
                <div data-el="chart-lr"></div>
                <div data-el="chart-grad"></div>
              </div>
            </div>

            <!-- Tab 2: nvidia-smi Live Console -->
            <div class="gpu-lab-center-pane" data-pane="smi" hidden>
              <div class="gpu-lab-smi-wrap">
                <div class="gpu-lab-smi-toolbar">
                  <div class="gpu-lab-smi-live-tag">
                    <span class="gpu-lab-node-dot"></span>
                    <span>watch -n 1 nvidia-smi</span>
                  </div>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="smi-refresh">刷新快照</button>
                    <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="smi-print-term">输出到终端</button>
                  </div>
                </div>
                <pre class="gpu-lab-smi-screen" data-el="smi-screen"></pre>
                <div class="gpu-lab-smi-meters" data-el="smi-meters"></div>
              </div>
            </div>

            <!-- Tab 3: train.py Editor -->
            <div class="gpu-lab-center-pane" data-pane="editor" hidden>
              <div class="gpu-lab-editor-wrap">
                <div class="gpu-lab-editor-toolbar">
                  <div class="gpu-lab-editor-file">
                    <span>train.py</span>
                    <span class="gpu-lab-editor-dirty" data-el="editor-dirty" hidden>未应用更改</span>
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="gpu-lab-btn gpu-lab-btn-primary gpu-lab-btn-sm" data-action="editor-apply">
                      应用代码到配置
                    </button>
                    <button type="button" class="gpu-lab-btn gpu-lab-btn-accent gpu-lab-btn-sm" data-action="editor-apply-run">
                      应用并运行
                    </button>
                    <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="editor-regen">
                      从配置重新生成
                    </button>
                  </div>
                </div>
                <div class="gpu-lab-editor-feedback" data-el="editor-feedback" hidden></div>
                <div class="gpu-lab-editor-box">
                  <div class="gpu-lab-editor-gutter" data-el="editor-gutter" aria-hidden="true">1</div>
                  <textarea
                    class="gpu-lab-editor-textarea"
                    data-el="editor-textarea"
                    spellcheck="false"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    aria-label="train.py PyTorch 训练脚本编辑器"
                  ></textarea>
                </div>
              </div>
            </div>
          </div>

          <!-- Bottom Interactive GPU Shell Terminal -->
          <div class="gpu-lab-terminal-pane" data-el="terminal-pane">
            <div class="gpu-lab-terminal-header">
              <div class="gpu-lab-term-title">
                <span class="gpu-lab-node-dot"></span>
                <span>GPU Shell · train-lab</span>
              </div>
              <div class="gpu-lab-term-chips">
                ${QUICK_COMMANDS.map(
                  (q) =>
                    `<button type="button" class="gpu-lab-chip" data-quick-cmd="${escapeHtml(q.cmd)}">${escapeHtml(q.label)}</button>`
                ).join('')}
              </div>
              <div class="gpu-lab-term-actions">
                <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="term-clear">清屏</button>
                <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="term-expand">展开</button>
                <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="term-collapse">收起</button>
              </div>
            </div>
            <div class="gpu-lab-term-mount" data-el="terminal-mount"></div>
          </div>
        </section>
      </div>
    </div>
  `;

  // Cache DOM references
  const $ = (sel) => container.querySelector(sel);
  const $$ = (sel) => Array.from(container.querySelectorAll(sel));

  const els = {
    nodeLabel: $('[data-el="node-label"]'),
    statusPill: $('[data-el="status-pill"]'),
    statusText: $('[data-el="status-text"]'),
    cntEpoch: $('[data-el="cnt-epoch"]'),
    cntStep: $('[data-el="cnt-step"]'),
    cntEta: $('[data-el="cnt-eta"]'),
    btnRun: $('[data-action="run"]'),
    btnPauseResume: $('[data-action="pause-resume"]'),
    btnStop: $('[data-action="stop"]'),
    speedGroup: $('[data-el="speed-group"]'),
    btnFaultToggle: $('[data-action="toggle-fault-menu"]'),
    faultMenu: $('[data-el="fault-menu"]'),
    railProgress: $('[data-el="rail-progress"]'),
    railMissions: $('[data-el="rail-missions"]'),
    railConfig: $('[data-el="rail-config"]'),
    centerMeta: $('[data-el="center-meta"]'),
    alertBanner: $('[data-el="alert-banner"]'),
    gpuGrid: $('[data-el="gpu-grid"]'),
    vramBreakdown: $('[data-el="vram-breakdown"]'),
    stepProfiler: $('[data-el="step-profiler"]'),
    chartLoss: $('[data-el="chart-loss"]'),
    chartMetric: $('[data-el="chart-metric"]'),
    chartLr: $('[data-el="chart-lr"]'),
    chartGrad: $('[data-el="chart-grad"]'),
    smiScreen: $('[data-el="smi-screen"]'),
    smiMeters: $('[data-el="smi-meters"]'),
    editorDirty: $('[data-el="editor-dirty"]'),
    editorFeedback: $('[data-el="editor-feedback"]'),
    editorGutter: $('[data-el="editor-gutter"]'),
    editorTextarea: $('[data-el="editor-textarea"]'),
    terminalPane: $('[data-el="terminal-pane"]'),
    terminalMount: $('[data-el="terminal-mount"]'),
    btnTermExpand: $('[data-action="term-expand"]'),
    btnTermCollapse: $('[data-action="term-collapse"]'),
  };

  // ---------------- Timer & Training Loop Control ----------------

  function clearTickTimer() {
    if (tickTimer !== null) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
  }

  function closeLiveLine() {
    if (liveLineActive && terminal) {
      terminal.endLiveLine();
      liveLineActive = false;
    }
  }

  function printLinesToTerminal(lines, forceCls = '') {
    if (!terminal || !Array.isArray(lines)) return;
    for (const line of lines) {
      if (line && typeof line === 'object' && 'text' in line) {
        terminal.print(line.text, forceCls || line.cls || classifyTerminalLine(line.text));
      } else {
        const text = String(line ?? '');
        terminal.print(text, forceCls || classifyTerminalLine(text));
      }
    }
  }

  function scheduleNextTick() {
    clearTickTimer();
    if (destroyed) return;
    const snap = sim.getSnapshot();
    if (snap.status !== 'running') return;
    const delay = getTickIntervalMs(snap.config?.speedMultiplier);
    tickTimer = setTimeout(() => {
      tickTimer = null;
      runSingleTick();
    }, delay);
  }

  function checkMissionCompletion(snap) {
    const mission = getMissionById(activeMissionId);
    if (!mission || mission.id === 'sandbox') return;
    const evalRes = evaluateGpuMission(mission, snap);
    if (evalRes && evalRes.passed && !completedIds.has(mission.id)) {
      completedIds.add(mission.id);
      missionJustPassedId = mission.id;
      bannerDismissed = false;
      onProgressChange({
        lab: 'gpu',
        completedIds: Array.from(completedIds),
        total: totalCoreMissions,
      });
      if (terminal) {
        closeLiveLine();
        terminal.print(
          `[MISSION PASSED] 排障关卡「${mission.title}」已达成全部目标！`,
          'success'
        );
      }
    }
  }

  function runSingleTick() {
    if (destroyed) {
      clearTickTimer();
      return;
    }
    const before = sim.getSnapshot();
    if (before.status !== 'running') {
      clearTickTimer();
      return;
    }

    const tick = sim.stepTick();
    if (!tick) {
      clearTickTimer();
      return;
    }

    if (tick.progressLine) {
      if (!liveLineActive) {
        terminal.startLiveLine(tick.progressLine, 'accent');
        liveLineActive = true;
      } else {
        terminal.updateLastLine(tick.progressLine, 'accent');
      }
    }

    if (Array.isArray(tick.logLines) && tick.logLines.length > 0) {
      closeLiveLine();
      printLinesToTerminal(tick.logLines);
    }

    const snap = tick.snapshot || sim.getSnapshot();

    if (snap.lastError) {
      bannerDismissed = false;
    }

    checkMissionCompletion(snap);
    renderLiveViews(snap);

    if (tick.done || snap.status !== 'running') {
      clearTickTimer();
      closeLiveLine();
      renderLiveViews(snap);
    } else {
      scheduleNextTick();
    }
  }

  function startTraining(echoCmd = null) {
    clearTickTimer();
    closeLiveLine();
    bannerDismissed = false;
    missionJustPassedId = null;

    if (echoCmd && terminal) {
      terminal.print(`ml-engineer@gpu-node-01:~/train-lab $ ${echoCmd}`, 'cmd');
    }

    const res = sim.start();
    if (res && Array.isArray(res.lines)) {
      printLinesToTerminal(res.lines);
    }

    const snap = sim.getSnapshot();
    if (!res || !res.ok) {
      if (snap.lastError?.traceback && (!res?.lines || res.lines.length === 0)) {
        printLinesToTerminal(String(snap.lastError.traceback).split('\n'), 'error');
      }
      renderLiveViews(snap);
      return false;
    }

    renderLiveViews(snap);
    scheduleNextTick();
    return true;
  }

  function pauseTraining() {
    clearTickTimer();
    closeLiveLine();
    const res = sim.pause();
    if (res && Array.isArray(res.lines) && res.lines.length > 0) {
      printLinesToTerminal(res.lines, 'warn');
    } else if (terminal) {
      terminal.print('[PAUSED] 训练已暂停，可随时继续或调整倍速。', 'warn');
    }
    renderLiveViews(sim.getSnapshot());
  }

  function resumeTraining() {
    const res = sim.resume();
    if (res && Array.isArray(res.lines) && res.lines.length > 0) {
      printLinesToTerminal(res.lines, 'info');
    } else if (terminal) {
      terminal.print('[RESUMED] 恢复训练循环...', 'info');
    }
    const snap = sim.getSnapshot();
    renderLiveViews(snap);
    if (snap.status === 'running') {
      scheduleNextTick();
    }
  }

  function stopTraining(reason = '', { fromTerminalCtrlC = false } = {}) {
    const prevStatus = sim.getSnapshot().status;
    clearTickTimer();
    closeLiveLine();
    const res = sim.stop();
    if (res && Array.isArray(res.lines) && res.lines.length > 0) {
      const linesToPrint = fromTerminalCtrlC
        ? res.lines.filter((line) => String(line).trim() !== '^C')
        : res.lines;
      if (linesToPrint.length > 0) {
        printLinesToTerminal(linesToPrint, 'warn');
      }
    } else if (terminal && (prevStatus === 'running' || prevStatus === 'paused')) {
      terminal.print(
        reason || 'KeyboardInterrupt: Training process terminated by user (SIGINT).',
        'warn'
      );
    }
    renderLiveViews(sim.getSnapshot());
  }

  function applyConfigPatch(patch, { syncEditor = true, announce = false } = {}) {
    if (!patch || typeof patch !== 'object') return;
    const snapBefore = sim.getSnapshot();

    // If user modifies config while in terminal error/completed state, keep config clean
    if (snapBefore.status === 'oom' || snapBefore.status === 'nan') {
      bannerDismissed = false;
    }

    sim.updateConfig(patch);
    const snap = sim.getSnapshot();

    if (syncEditor && !editorDirty) {
      syncEditorFromConfig(snap.config);
    }
    renderConfigPanel(snap);
    renderLiveViews(snap);

    if (announce && terminal) {
      const keys = Object.keys(patch)
        .map((k) => `${k}=${patch[k]}`)
        .join(', ');
      terminal.print(`[CONFIG] 已更新参数: ${keys}`, 'info');
    }
  }

  function selectMission(missionId, { announce = true } = {}) {
    const mission = getMissionById(missionId);
    if (!mission) return;

    clearTickTimer();
    closeLiveLine();
    activeMissionId = mission.id;
    editorDirty = false;
    bannerDismissed = false;
    missionJustPassedId = null;

    sim.reset(mission.initialConfig ? { ...mission.initialConfig } : {});
    const snap = sim.getSnapshot();

    syncEditorFromConfig(snap.config);
    renderConfigPanel(snap);
    renderLiveViews(snap);

    if (announce && terminal) {
      terminal.print(
        `────────────────────────────────────────────────────────────`,
        'muted'
      );
      terminal.print(
        `[LAB] 已加载场景: ${mission.title}`,
        'accent'
      );
      if (mission.symptom || mission.description) {
        terminal.print(`症状: ${mission.symptom || mission.description}`, 'muted');
      }
      terminal.print(
        `提示: 点击「▶ 运行 train.py」或在终端输入 python train.py 复现问题并验证修复。`,
        'info'
      );
    }
  }

  // ---------------- Editor Helpers ----------------

  function updateEditorGutter(code) {
    if (!els.editorGutter) return;
    const lineCount = Math.max(1, String(code || '').split('\n').length);
    const nums = [];
    for (let i = 1; i <= lineCount; i++) nums.push(i);
    els.editorGutter.textContent = nums.join('\n');
  }

  function syncEditorFromConfig(config) {
    if (!els.editorTextarea) return;
    const code = generateTrainPy(config);
    els.editorTextarea.value = code;
    updateEditorGutter(code);
    editorDirty = false;
    if (els.editorDirty) els.editorDirty.hidden = true;
  }

  function showEditorFeedback(message, type = 'ok') {
    if (!els.editorFeedback) return;
    if (feedbackTimer !== null) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    els.editorFeedback.textContent = message;
    els.editorFeedback.className = `gpu-lab-editor-feedback ${type === 'warn' ? 'is-warn' : 'is-ok'}`;
    els.editorFeedback.hidden = false;
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      if (els.editorFeedback) els.editorFeedback.hidden = true;
    }, 5500);
  }

  function applyEditorToConfig() {
    if (!els.editorTextarea) return { ok: false };
    const code = els.editorTextarea.value;
    const parsed = parseTrainPyConfig(code, sim.getConfig());
    if (!parsed || !parsed.ok) {
      showEditorFeedback(
        `解析失败: ${(parsed?.warnings || ['未能识别有效配置']).join('；')}`,
        'warn'
      );
      return { ok: false };
    }

    sim.updateConfig(parsed.config);
    editorDirty = false;
    if (els.editorDirty) els.editorDirty.hidden = true;

    const snap = sim.getSnapshot();
    renderConfigPanel(snap);
    renderLiveViews(snap);

    if (Array.isArray(parsed.warnings) && parsed.warnings.length > 0) {
      showEditorFeedback(
        `已应用配置（含 ${parsed.warnings.length} 条提示）: ${parsed.warnings.join('；')}`,
        'warn'
      );
    } else {
      showEditorFeedback('已成功解析 train.py 并同步至集群硬件与超参配置！', 'ok');
    }

    if (terminal) {
      terminal.print('[EDITOR] train.py 配置已同步至模拟器。', 'success');
    }
    return { ok: true };
  }

  // ---------------- Renderers ----------------

  function renderTopBar(snap) {
    const status = snap.status || 'idle';
    const meta = STATUS_META[status] || STATUS_META.idle;
    const cfg = snap.config || {};
    const gpuProfile = GPU_PROFILES[cfg.gpuId] || {};

    if (els.nodeLabel) {
      const shortGpu = (gpuProfile.shortName || gpuProfile.name || cfg.gpuId || 'GPU')
        .replace('NVIDIA ', '')
        .replace('GeForce ', '');
      els.nodeLabel.textContent = `gpu-node-01 · ${cfg.numGpus || 1}x ${shortGpu}`;
    }

    if (els.statusPill && els.statusText) {
      els.statusPill.className = `gpu-lab-status-pill ${meta.cls}`.trim();
      els.statusText.textContent = meta.label;
    }

    if (els.cntEpoch) {
      els.cntEpoch.textContent = `${snap.epoch ?? 0}/${cfg.epochs ?? 0}`;
    }
    if (els.cntStep) {
      els.cntStep.textContent = `${snap.step ?? 0}/${snap.totalSteps ?? 0}`;
    }
    if (els.cntEta) {
      els.cntEta.textContent = formatEta(snap);
    }

    const isRunning = status === 'running';
    const isPaused = status === 'paused';

    if (els.btnRun) {
      els.btnRun.disabled = isRunning;
      els.btnRun.textContent = isPaused ? '▶ 重新运行' : '▶ 运行 train.py';
    }
    if (els.btnPauseResume) {
      els.btnPauseResume.disabled = !isRunning && !isPaused;
      els.btnPauseResume.textContent = isPaused ? '▶ 继续' : '⏸ 暂停';
    }
    if (els.btnStop) {
      els.btnStop.disabled = !isRunning && !isPaused;
    }

    if (els.speedGroup) {
      const activeSpeed = Number(cfg.speedMultiplier) || 2;
      let matched = SPEED_OPTIONS[0];
      let minDiff = Infinity;
      for (const sp of SPEED_OPTIONS) {
        const diff = Math.abs(sp - activeSpeed);
        if (diff < minDiff) {
          minDiff = diff;
          matched = sp;
        }
      }
      els.speedGroup.querySelectorAll('.gpu-lab-speed-btn').forEach((btn) => {
        const sp = Number(btn.dataset.speed);
        btn.classList.toggle('is-active', sp === matched);
      });
    }

    if (els.centerMeta) {
      const modelProfile = MODEL_PROFILES[cfg.modelId] || {};
      const effBatch =
        snap.memory?.effectiveBatchSize ??
        (cfg.batchSize || 1) * (cfg.gradAccumSteps || 1) * (cfg.numGpus || 1);
      els.centerMeta.innerHTML = `
        <span>${escapeHtml(modelProfile.name || cfg.modelId || '')}</span>
        <span>·</span>
        <span>${escapeHtml(String(cfg.precision || 'bf16').toUpperCase())}</span>
        <span>·</span>
        <span>EffBS ${effBatch}</span>
      `;
    }
  }

  function renderMissionsPanel(snap) {
    if (!els.railMissions) return;
    const activeMission = getMissionById(activeMissionId);
    const evalRes = activeMission ? evaluateGpuMission(activeMission, snap) : { passed: false, objectives: [] };

    if (els.railProgress) {
      els.railProgress.textContent = `${completedIds.size}/${totalCoreMissions}`;
    }

    const objectives = Array.isArray(evalRes?.objectives) ? evalRes.objectives : [];
    const objHtml =
      objectives.length > 0
        ? `
          <ul class="gpu-lab-obj-list">
            ${objectives
              .map((obj) => {
                const passed = Boolean(obj.done ?? obj.passed);
                const label = obj.label || obj.text || obj.description || '';
                const detail = obj.detail || obj.current ? ` (${obj.detail || obj.current})` : '';
                return `
                  <li class="gpu-lab-obj-item ${passed ? 'is-passed' : ''}">
                    <span class="gpu-lab-obj-check">${passed ? '[✓]' : '[ ]'}</span>
                    <span>${escapeHtml(label)}${detail ? `<small style="opacity:0.78"> ${escapeHtml(detail)}</small>` : ''}</span>
                  </li>
                `;
              })
              .join('')}
          </ul>
        `
        : '<div class="gpu-lab-mission-symptom">自由实验模式：可任意切换 GPU 型号、卡数、模型与训练优化技术，观察显存账本与 Profiler 变化。</div>';

    const isPassedNow = activeMission?.id !== 'sandbox' && (completedIds.has(activeMission?.id) || Boolean(evalRes?.passed));
    const statusTagText =
      activeMission?.id === 'sandbox'
        ? '自由沙盒'
        : isPassedNow
          ? '已通关'
          : activeMission?.difficulty || '排障中';

    const shellKey = `${activeMissionId}|${Array.from(completedIds).sort().join(',')}`;

    // Keep mission list, <details> hints, and action buttons stable across high-frequency ticks
    // so clicks are never swallowed between mousedown and mouseup.
    if (shellKey === renderedMissionShellKey && els.railMissions.querySelector('[data-el="mission-objectives"]')) {
      const objWrap = els.railMissions.querySelector('[data-el="mission-objectives"]');
      if (objWrap && objHtml !== lastObjectivesHtml) {
        objWrap.innerHTML = objHtml;
        lastObjectivesHtml = objHtml;
      }
      const statusTagEl = els.railMissions.querySelector('[data-el="mission-status-tag"]');
      if (statusTagEl && statusTagEl.textContent !== statusTagText) {
        statusTagEl.textContent = statusTagText;
      }
      const nextBtn = els.railMissions.querySelector('[data-action="next-mission"]');
      if (nextBtn) {
        nextBtn.classList.toggle('gpu-lab-btn-primary', isPassedNow);
      }
      return;
    }

    const listHtml = GPU_MISSIONS.map((m, idx) => {
      const isSandbox = m.id === 'sandbox' || Boolean(m.isSandbox);
      const isDone = !isSandbox && completedIds.has(m.id);
      const isActive = m.id === activeMissionId;
      const badgeIdx = isSandbox ? '∞' : isDone ? '✓' : String(m.index ?? idx + 1);
      const tagText = m.badge || (isSandbox ? 'SANDBOX' : m.difficulty || `L${idx + 1}`);
      const subText = m.category
        ? `${m.category}${m.difficulty ? ` · ${m.difficulty}` : ''}`
        : m.subtitle || m.symptom || '';

      return `
        <button
          type="button"
          class="gpu-lab-mission-item ${isActive ? 'is-active' : ''} ${isDone ? 'is-done' : ''}"
          data-mission-id="${escapeHtml(m.id)}"
        >
          <span class="gpu-lab-mission-idx">${escapeHtml(badgeIdx)}</span>
          <span class="gpu-lab-mission-info">
            <div class="gpu-lab-mission-title">${escapeHtml(m.shortTitle || m.title)}</div>
            <div class="gpu-lab-mission-sub">${escapeHtml(subText)}</div>
          </span>
          <span class="gpu-lab-mission-tag">${escapeHtml(tagText)}</span>
        </button>
      `;
    }).join('');

    const hintsWereOpen = Boolean(els.railMissions.querySelector('.gpu-lab-hints')?.open);
    const hints = Array.isArray(activeMission?.hints) ? activeMission.hints : [];
    const hintsHtml =
      hints.length > 0
        ? `
          <details class="gpu-lab-hints" ${hintsWereOpen ? 'open' : ''}>
            <summary>排障提示 (${hints.length} 条)</summary>
            <ul>
              ${hints.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
            </ul>
          </details>
        `
        : '';

    const currentIndex = GPU_MISSIONS.findIndex((m) => m.id === activeMissionId);
    const nextMission =
      currentIndex >= 0 && currentIndex + 1 < GPU_MISSIONS.length
        ? GPU_MISSIONS[currentIndex + 1]
        : null;

    els.railMissions.innerHTML = `
      <div class="gpu-lab-mission-list">${listHtml}</div>
      ${
        activeMission
          ? `
            <div class="gpu-lab-mission-detail">
              <div class="gpu-lab-mission-detail-head">
                <h3>${escapeHtml(activeMission.title)}</h3>
                <span class="gpu-lab-mission-tag" data-el="mission-status-tag">${escapeHtml(statusTagText)}</span>
              </div>
              ${
                activeMission.symptom
                  ? `<div class="gpu-lab-mission-symptom"><strong>故障现象：</strong>${escapeHtml(activeMission.symptom)}${
                      activeMission.description
                        ? `<div style="margin-top:5px;color:#94a3b8;"><strong>任务目标：</strong>${escapeHtml(activeMission.description)}</div>`
                        : ''
                    }</div>`
                  : activeMission.description
                    ? `<div class="gpu-lab-mission-symptom">${escapeHtml(activeMission.description)}</div>`
                    : ''
              }
              <div data-el="mission-objectives">${objHtml}</div>
              ${hintsHtml}
              <div class="gpu-lab-mission-actions">
                <button type="button" class="gpu-lab-btn gpu-lab-btn-accent gpu-lab-btn-sm" data-action="open-config">
                  ⚙ 调整硬件与超参
                </button>
                <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="reset-mission">
                  ↺ 重置本关
                </button>
                ${
                  nextMission
                    ? `<button type="button" class="gpu-lab-btn ${isPassedNow ? 'gpu-lab-btn-primary' : ''} gpu-lab-btn-sm" data-action="next-mission">下一关 →</button>`
                    : ''
                }
              </div>
            </div>
          `
          : ''
      }
    `;
    renderedMissionShellKey = shellKey;
    lastObjectivesHtml = objHtml;
  }

  function renderConfigMiniVram(snap) {
    const miniWrap = els.railConfig?.querySelector('[data-el="mini-vram"]');
    if (!miniWrap || !snap?.memory) return;
    const mem = snap.memory;
    const cap = Math.max(0.1, Number(mem.capacityGB ?? 24));
    const used = Math.max(0, Number(mem.totalGB ?? 0));
    const oom = Boolean(mem.oom || used > cap);
    const pct = Math.min(100, (used / cap) * 100);

    miniWrap.classList.toggle('is-oom', oom);
    const labelEl = miniWrap.querySelector('[data-el="mini-vram-val"]');
    const fillEl = miniWrap.querySelector('[data-el="mini-vram-fill"]');
    if (labelEl) {
      labelEl.textContent = oom
        ? `${used.toFixed(1)} / ${cap.toFixed(0)} GB (OOM!)`
        : `${used.toFixed(2)} / ${cap.toFixed(0)} GB (${pct.toFixed(0)}%)`;
      labelEl.style.color = oom ? '#f87171' : pct >= 88 ? '#fbbf24' : '#91d914';
    }
    if (fillEl) {
      fillEl.style.width = `${pct.toFixed(1)}%`;
    }
  }

  function renderConfigPanel(snap) {
    if (!els.railConfig) return;
    const cfg = snap.config || {};
    const mem = snap.memory || sim.estimateMemory(cfg);
    const cap = Math.max(0.1, Number(mem.capacityGB ?? 24));
    const used = Math.max(0, Number(mem.totalGB ?? 0));
    const oom = Boolean(mem.oom || used > cap);
    const vramPct = Math.min(100, (used / cap) * 100);
    const effBatch =
      mem.effectiveBatchSize ??
      (cfg.batchSize || 1) * (cfg.gradAccumSteps || 1) * (cfg.numGpus || 1);

    const gpus = getGpuList();
    const models = getModelList();

    const batchOpts = Array.from(new Set([...BATCH_SIZE_OPTIONS, Number(cfg.batchSize) || 32])).sort(
      (a, b) => a - b
    );
    const accumOpts = Array.from(
      new Set([...GRAD_ACCUM_OPTIONS, Number(cfg.gradAccumSteps) || 1])
    ).sort((a, b) => a - b);

    const lrInPresets = LR_PRESETS.some((p) => Math.abs(p.value - Number(cfg.lr)) < 1e-9);

    els.railConfig.innerHTML = `
      <div class="gpu-lab-config-mini-vram ${oom ? 'is-oom' : ''}" data-el="mini-vram">
        <div class="gpu-lab-mini-vram-row">
          <span>单卡显存预估</span>
          <strong data-el="mini-vram-val" style="color:${oom ? '#f87171' : vramPct >= 88 ? '#fbbf24' : '#91d914'}">
            ${oom ? `${used.toFixed(1)} / ${cap.toFixed(0)} GB (OOM!)` : `${used.toFixed(2)} / ${cap.toFixed(0)} GB (${vramPct.toFixed(0)}%)`}
          </strong>
        </div>
        <div class="gpu-lab-mini-vram-track">
          <div class="gpu-lab-mini-vram-fill" data-el="mini-vram-fill" style="width:${vramPct.toFixed(1)}%"></div>
        </div>
      </div>

      <!-- Group 1: Hardware & Model -->
      <div class="gpu-lab-cfg-group">
        <div class="gpu-lab-cfg-group-title">
          <span>集群硬件与模型</span>
          <span>CLUSTER</span>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-gpu">GPU 加速卡型号</label>
          </div>
          <select id="gpu-cfg-gpu" class="gpu-lab-select" data-cfg="gpuId">
            ${gpus
              .map((g) => {
                const vram = g.vramGB ?? g.memoryGB ?? 24;
                const ic = g.interconnect || '';
                return `<option value="${escapeHtml(g.id)}" ${cfg.gpuId === g.id ? 'selected' : ''}>${escapeHtml(g.name)} (${vram}GB${ic ? ' · ' + ic : ''})</option>`;
              })
              .join('')}
          </select>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <span>GPU 卡数 (DDP World Size)</span>
            <span class="gpu-lab-field-val">${cfg.numGpus || 1}x GPU</span>
          </div>
          <div class="gpu-lab-pill-group">
            ${GPU_COUNT_OPTIONS.map(
              (n) =>
                `<button type="button" class="gpu-lab-pill-opt ${Number(cfg.numGpus) === n ? 'is-active' : ''}" data-cfg-pill="numGpus" data-val="${n}">${n} 卡</button>`
            ).join('')}
          </div>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-model">模型架构 (Model)</label>
          </div>
          <select id="gpu-cfg-model" class="gpu-lab-select" data-cfg="modelId">
            ${models
              .map((m) => {
                const p = formatParams(m.paramsM ?? m.parametersM);
                return `<option value="${escapeHtml(m.id)}" ${cfg.modelId === m.id ? 'selected' : ''}>${escapeHtml(m.name)}${p ? ` (${p})` : ''}</option>`;
              })
              .join('')}
          </select>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-epochs">训练轮数 (Epochs)</label>
            <span class="gpu-lab-field-val">${cfg.epochs || 5}</span>
          </div>
          <input
            id="gpu-cfg-epochs"
            class="gpu-lab-range"
            type="range"
            min="1"
            max="12"
            step="1"
            value="${cfg.epochs || 5}"
            data-cfg-num="epochs"
          />
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <span>训练数据集规模</span>
            <span class="gpu-lab-field-val">${Number(cfg.datasetSize || 10000).toLocaleString()} samples</span>
          </div>
        </div>
      </div>

      <!-- Group 2: Precision, Batch & Memory Optimizations -->
      <div class="gpu-lab-cfg-group">
        <div class="gpu-lab-cfg-group-title">
          <span>精度、批次与显存优化</span>
          <span>MEMORY</span>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <span>计算精度 (AMP Precision)</span>
            <span class="gpu-lab-field-val">${escapeHtml(String(cfg.precision || 'bf16').toUpperCase())}</span>
          </div>
          <div class="gpu-lab-pill-group">
            ${PRECISION_OPTIONS.map(
              (opt) =>
                `<button type="button" class="gpu-lab-pill-opt ${cfg.precision === opt.value ? 'is-active' : ''}" data-cfg-pill="precision" data-val="${opt.value}">${opt.label}</button>`
            ).join('')}
          </div>
        </div>

        <label class="gpu-lab-toggle-row" title="FP16 混合精度训练防下溢必需；BF16 动态范围大无需缩放">
          <span>GradScaler (FP16 动态损失缩放)</span>
          <input type="checkbox" data-cfg-bool="gradScaler" ${cfg.gradScaler ? 'checked' : ''} />
        </label>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="gpu-lab-field">
            <div class="gpu-lab-field-head">
              <label for="gpu-cfg-bs">Micro Batch</label>
            </div>
            <select id="gpu-cfg-bs" class="gpu-lab-select" data-cfg-num="batchSize">
              ${batchOpts
                .map((b) => `<option value="${b}" ${Number(cfg.batchSize) === b ? 'selected' : ''}>${b}</option>`)
                .join('')}
            </select>
          </div>
          <div class="gpu-lab-field">
            <div class="gpu-lab-field-head">
              <label for="gpu-cfg-accum">Grad Accum</label>
            </div>
            <select id="gpu-cfg-accum" class="gpu-lab-select" data-cfg-num="gradAccumSteps">
              ${accumOpts
                .map((a) => `<option value="${a}" ${Number(cfg.gradAccumSteps) === a ? 'selected' : ''}>${a}x</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div class="gpu-lab-eff-batch">
          <span>Effective Batch Size</span>
          <strong>${cfg.batchSize || 1} × ${cfg.gradAccumSteps || 1} × ${cfg.numGpus || 1} = ${effBatch}</strong>
        </div>

        <label class="gpu-lab-toggle-row" title="以约 25% 额外重计算换取 ~65% 激活值显存下降">
          <span>Gradient Checkpointing (重计算省显存)</span>
          <input type="checkbox" data-cfg-bool="gradCheckpointing" ${cfg.gradCheckpointing ? 'checked' : ''} />
        </label>

        <label class="gpu-lab-toggle-row" title="冻结基座权重，仅训练低秩适配器，大幅缩减梯度与优化器显存">
          <span>LoRA 微调 (Low-Rank Adaptation)</span>
          <input type="checkbox" data-cfg-bool="lora" ${cfg.lora ? 'checked' : ''} />
        </label>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <span>DeepSpeed ZeRO 显存切分</span>
            <span class="gpu-lab-field-val">Stage ${cfg.zeroStage ?? 0}</span>
          </div>
          <div class="gpu-lab-pill-group">
            ${ZERO_OPTIONS.map(
              (z) =>
                `<button type="button" class="gpu-lab-pill-opt ${Number(cfg.zeroStage ?? 0) === z.value ? 'is-active' : ''}" data-cfg-pill="zeroStage" data-val="${z.value}">${z.label}</button>`
            ).join('')}
          </div>
        </div>
      </div>

      <!-- Group 3: Optimizer & Learning Rate -->
      <div class="gpu-lab-cfg-group">
        <div class="gpu-lab-cfg-group-title">
          <span>优化器与学习率调度</span>
          <span>OPTIMIZER</span>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="gpu-lab-field">
            <div class="gpu-lab-field-head">
              <label for="gpu-cfg-opt">优化器</label>
            </div>
            <select id="gpu-cfg-opt" class="gpu-lab-select" data-cfg="optimizer">
              <option value="adamw" ${cfg.optimizer === 'adamw' ? 'selected' : ''}>AdamW</option>
              <option value="adam" ${cfg.optimizer === 'adam' ? 'selected' : ''}>Adam</option>
              <option value="sgd" ${cfg.optimizer === 'sgd' ? 'selected' : ''}>SGD + Momentum</option>
            </select>
          </div>
          <div class="gpu-lab-field">
            <div class="gpu-lab-field-head">
              <label for="gpu-cfg-sched">LR 调度器</label>
            </div>
            <select id="gpu-cfg-sched" class="gpu-lab-select" data-cfg="scheduler">
              <option value="cosine" ${cfg.scheduler === 'cosine' ? 'selected' : ''}>Cosine Decay</option>
              <option value="linear" ${cfg.scheduler === 'linear' ? 'selected' : ''}>Linear Decay</option>
              <option value="step" ${cfg.scheduler === 'step' ? 'selected' : ''}>Step Decay</option>
              <option value="constant" ${cfg.scheduler === 'constant' ? 'selected' : ''}>Constant</option>
            </select>
          </div>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-lr">峰值学习率 (Learning Rate)</label>
            <span class="gpu-lab-field-val">${formatLr(cfg.lr)}</span>
          </div>
          <input
            id="gpu-cfg-lr"
            class="gpu-lab-input"
            type="text"
            value="${escapeHtml(formatLr(cfg.lr))}"
            data-cfg-lr="lr"
            placeholder="例如 3e-4"
          />
          <div class="gpu-lab-pill-group" style="margin-top:2px;">
            ${LR_PRESETS.map(
              (p) =>
                `<button type="button" class="gpu-lab-pill-opt ${lrInPresets && Math.abs(p.value - Number(cfg.lr)) < 1e-9 ? 'is-active' : ''}" data-cfg-pill="lr" data-val="${p.value}">${p.label}</button>`
            ).join('')}
          </div>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-warmup">Warmup 预热比例</label>
            <span class="gpu-lab-field-val">${Math.round((Number(cfg.warmupRatio) || 0) * 100)}%</span>
          </div>
          <input
            id="gpu-cfg-warmup"
            class="gpu-lab-range"
            type="range"
            min="0"
            max="0.3"
            step="0.05"
            value="${Number(cfg.warmupRatio) || 0}"
            data-cfg-num="warmupRatio"
          />
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-clip">梯度裁剪 (max_grad_norm)</label>
            <span class="gpu-lab-field-val">${Number(cfg.maxGradNorm) > 0 ? Number(cfg.maxGradNorm).toFixed(1) : 'Off'}</span>
          </div>
          <select id="gpu-cfg-clip" class="gpu-lab-select" data-cfg-num="maxGradNorm">
            ${(() => {
              const curClip = Number(cfg.maxGradNorm || 0);
              const clipOpts = [...GRAD_CLIP_OPTIONS];
              if (Number.isFinite(curClip) && !clipOpts.some((c) => Math.abs(c.value - curClip) < 1e-6)) {
                clipOpts.push({ value: curClip, label: curClip.toFixed(1) });
                clipOpts.sort((a, b) => a.value - b.value);
              }
              return clipOpts
                .map(
                  (c) =>
                    `<option value="${c.value}" ${Math.abs(curClip - c.value) < 1e-6 ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('');
            })()}
          </select>
        </div>
      </div>

      <!-- Group 4: Regularization & DataLoader -->
      <div class="gpu-lab-cfg-group">
        <div class="gpu-lab-cfg-group-title">
          <span>正则化与 DataLoader I/O</span>
          <span>IO &amp; REG</span>
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-wd">Weight Decay (权重衰减)</label>
            <span class="gpu-lab-field-val">${Number(cfg.weightDecay || 0).toFixed(2)}</span>
          </div>
          <input
            id="gpu-cfg-wd"
            class="gpu-lab-range"
            type="range"
            min="0"
            max="0.2"
            step="0.01"
            value="${Number(cfg.weightDecay || 0)}"
            data-cfg-num="weightDecay"
          />
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <label for="gpu-cfg-dropout">Dropout 丢弃率</label>
            <span class="gpu-lab-field-val">${Number(cfg.dropout || 0).toFixed(2)}</span>
          </div>
          <input
            id="gpu-cfg-dropout"
            class="gpu-lab-range"
            type="range"
            min="0"
            max="0.5"
            step="0.05"
            value="${Number(cfg.dropout || 0)}"
            data-cfg-num="dropout"
          />
        </div>

        <div class="gpu-lab-field">
          <div class="gpu-lab-field-head">
            <span>DataLoader num_workers</span>
            <span class="gpu-lab-field-val">${cfg.numWorkers ?? 0} 进程</span>
          </div>
          <div class="gpu-lab-pill-group">
            ${WORKER_OPTIONS.map(
              (w) =>
                `<button type="button" class="gpu-lab-pill-opt ${Number(cfg.numWorkers ?? 0) === w ? 'is-active' : ''}" data-cfg-pill="numWorkers" data-val="${w}">${w}</button>`
            ).join('')}
          </div>
        </div>

        <label class="gpu-lab-toggle-row" title="使用锁页内存加速 Host-to-Device (PCIe DMA) 异步拷贝">
          <span>DataLoader pin_memory (锁页内存)</span>
          <input type="checkbox" data-cfg-bool="pinMemory" ${cfg.pinMemory ? 'checked' : ''} />
        </label>
      </div>
    `;
  }

  function renderAlertBanner(snap) {
    if (!els.alertBanner) return;
    if (bannerDismissed) {
      els.alertBanner.innerHTML = '';
      return;
    }

    if (snap.lastError) {
      const err = snap.lastError;
      const errTitle = err.title || (err.type === 'oom' ? 'CUDA Out Of Memory (OOM)' : '训练异常中断');
      const errMsg = err.message || (err.traceback ? String(err.traceback).split('\n').slice(-2).join(' | ') : '');
      const suggestions = Array.isArray(err.suggestions) ? err.suggestions : [];

      const tipsHtml =
        suggestions.length > 0
          ? `
            <ul class="gpu-lab-alert-tips">
              ${suggestions
                .map((tip, idx) => {
                  const isObj = tip && typeof tip === 'object';
                  const titleText = isObj ? tip.label || tip.detail || '' : String(tip || '');
                  const detailText = isObj && tip.detail && tip.detail !== tip.label ? ` — ${tip.detail}` : '';
                  const fix = isObj && tip.patch
                    ? { label: '一键应用', patch: tip.patch }
                    : inferSuggestionFix(titleText, err.type, snap.config || {});
                  return `
                    <li style="margin-bottom:5px;">
                      <strong>${escapeHtml(titleText)}</strong><span>${escapeHtml(detailText)}</span>
                      ${
                        fix
                          ? ` <button type="button" class="gpu-lab-btn gpu-lab-btn-accent gpu-lab-btn-sm" style="margin-left:6px;padding:2px 8px;font-size:11px;" data-error-fix-idx="${idx}">${escapeHtml(fix.label)}</button>`
                          : ''
                      }
                    </li>
                  `;
                })
                .join('')}
            </ul>
          `
          : '';

      els.alertBanner.innerHTML = `
        <div class="gpu-lab-alert-banner is-error">
          <div class="gpu-lab-alert-head">
            <div class="gpu-lab-alert-title">⚠ ${escapeHtml(errTitle)}</div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="open-config">调整配置</button>
              <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="dismiss-banner">关闭</button>
            </div>
          </div>
          ${errMsg ? `<div class="gpu-lab-alert-msg">${escapeHtml(errMsg)}</div>` : ''}
          ${tipsHtml}
        </div>
      `;
      return;
    }

    if (missionJustPassedId && missionJustPassedId === activeMissionId) {
      const mission = getMissionById(activeMissionId);
      const idx = GPU_MISSIONS.findIndex((m) => m.id === activeMissionId);
      const hasNext = idx >= 0 && idx + 1 < GPU_MISSIONS.length;
      els.alertBanner.innerHTML = `
        <div class="gpu-lab-alert-banner is-success">
          <div class="gpu-lab-alert-head">
            <div class="gpu-lab-alert-title">✓ 排障通关：${escapeHtml(mission?.title || '')}</div>
            <div style="display:flex;gap:6px;">
              ${hasNext ? `<button type="button" class="gpu-lab-btn gpu-lab-btn-primary gpu-lab-btn-sm" data-action="next-mission">进入下一关 →</button>` : ''}
              <button type="button" class="gpu-lab-btn gpu-lab-btn-sm" data-action="dismiss-banner">关闭</button>
            </div>
          </div>
          <div class="gpu-lab-alert-msg">所有诊断与性能指标均已达标！可继续探索不同超参，或前往下一排障场景。</div>
        </div>
      `;
      return;
    }

    els.alertBanner.innerHTML = '';
  }

  function normalizeGpuCardData(g, idx, snap) {
    const cfg = snap.config || {};
    const profile = GPU_PROFILES[cfg.gpuId] || {};
    const util = Number(g.utilPct ?? g.utilizationPct ?? g.gpuUtil ?? 0);
    const vramUsed = Number(g.vramUsedGB ?? g.memoryUsedGB ?? snap.memory?.totalGB ?? 0);
    const vramTotal = Number(g.vramTotalGB ?? g.memoryTotalGB ?? profile.vramGB ?? 24);
    const temp = Number(g.tempC ?? g.temperatureC ?? 36);
    const power = Number(g.powerW ?? 45);
    const tdp = Number(g.powerLimitW ?? g.tdpW ?? profile.tdpW ?? 450);
    const clock = Number(g.clockMHz ?? g.smClockMHz ?? 210);
    const pstate = g.pstate || g.pState || (snap.status === 'running' ? 'P0' : 'P8');
    const name = (g.name || profile.name || cfg.gpuId || 'NVIDIA GPU')
      .replace('NVIDIA ', '')
      .replace('GeForce ', '');
    return {
      index: g.index ?? idx,
      name,
      util: Math.max(0, Math.min(100, util)),
      vramUsed: Math.max(0, vramUsed),
      vramTotal: Math.max(0.1, vramTotal),
      temp,
      power,
      tdp,
      clock,
      pstate,
    };
  }

  function renderGpuCards(snap) {
    if (!els.gpuGrid) return;
    const rawGpus = Array.isArray(snap.gpus) ? snap.gpus : [];
    const isRunning = snap.status === 'running';
    const isOom = Boolean(snap.memory?.oom || snap.status === 'oom');

    els.gpuGrid.innerHTML = rawGpus
      .map((raw, idx) => {
        const g = normalizeGpuCardData(raw, idx, snap);
        const vramPct = Math.min(100, (g.vramUsed / g.vramTotal) * 100);
        const isHot = g.temp >= 82;
        const isWarm = g.temp >= 72 && g.temp < 82;
        const utilFillCls = isRunning && g.util < 50 ? 'is-util-low' : 'is-util';
        const vramFillCls = isOom || g.vramUsed > g.vramTotal ? 'is-oom' : 'is-vram';

        return `
          <div class="gpu-lab-gpu-card ${isRunning ? 'is-active' : ''} ${isHot ? 'is-hot' : ''}">
            <div class="gpu-lab-gpu-card-head">
              <div class="gpu-lab-gpu-name">
                <span class="gpu-lab-gpu-idx">GPU ${g.index}</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</span>
              </div>
              <span class="gpu-lab-pstate ${g.pstate === 'P0' ? 'is-p0' : ''}">${escapeHtml(g.pstate)}</span>
            </div>

            <div class="gpu-lab-meter">
              <div class="gpu-lab-meter-row">
                <span>GPU-Util</span>
                <strong>${g.util.toFixed(0)}%</strong>
              </div>
              <div class="gpu-lab-meter-track">
                <div class="gpu-lab-meter-fill ${utilFillCls}" style="width:${g.util.toFixed(1)}%"></div>
              </div>
            </div>

            <div class="gpu-lab-meter">
              <div class="gpu-lab-meter-row">
                <span>VRAM</span>
                <strong>${g.vramUsed.toFixed(1)} / ${g.vramTotal.toFixed(0)} GB</strong>
              </div>
              <div class="gpu-lab-meter-track">
                <div class="gpu-lab-meter-fill ${vramFillCls}" style="width:${vramPct.toFixed(1)}%"></div>
              </div>
            </div>

            <div class="gpu-lab-gpu-stats">
              <div class="gpu-lab-gpu-stat">
                <span>Temp</span>
                <strong class="${isHot ? 'is-hot' : isWarm ? 'is-warm' : ''}">${g.temp.toFixed(0)}°C</strong>
              </div>
              <div class="gpu-lab-gpu-stat">
                <span>Power</span>
                <strong>${g.power.toFixed(0)}/${g.tdp.toFixed(0)}W</strong>
              </div>
              <div class="gpu-lab-gpu-stat">
                <span>SM Clock</span>
                <strong>${g.clock.toFixed(0)} MHz</strong>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderCharts(snap) {
    const isPpl = isModelPpl(snap.config?.modelId);
    const hist = normalizeHistorySeries(snap.history, isPpl);

    renderLineChart(els.chartLoss, {
      title: 'Training & Validation Loss',
      xLabel: 'Step',
      yLabel: 'Loss',
      series: [
        { name: 'Train Loss', color: '#76b900', data: hist.trainLoss },
        { name: 'Val Loss', color: '#06b6d4', data: hist.valLoss, dashed: true },
      ],
      emptyText: '点击「运行 train.py」后实时绘制 Loss 曲线',
    });

    renderLineChart(els.chartMetric, {
      title: isPpl ? 'Perplexity (PPL ↓)' : 'Accuracy (%)',
      xLabel: 'Step',
      yLabel: isPpl ? 'PPL' : 'Acc %',
      formatY: isPpl
        ? (v) => (Number.isFinite(v) ? (v >= 100 ? v.toFixed(0) : v.toFixed(1)) : 'NaN')
        : (v) => (Number.isFinite(v) ? `${v.toFixed(1)}%` : 'NaN'),
      series: [
        {
          name: isPpl ? 'Train PPL' : 'Train Acc',
          color: isPpl ? '#a855f7' : '#22c55e',
          data: hist.trainMetric,
        },
        {
          name: isPpl ? 'Val PPL' : 'Val Acc',
          color: '#06b6d4',
          data: hist.valMetric,
          dashed: true,
        },
      ],
      emptyText: isPpl ? '等待语言模型困惑度 (PPL) 评估...' : '等待验证集准确率 (Acc) 评估...',
    });

    renderLineChart(els.chartLr, {
      title: 'Learning Rate Schedule',
      xLabel: 'Step',
      yLabel: 'LR',
      formatY: (v) => (Number.isFinite(v) ? formatLr(v) : 'NaN'),
      series: [{ name: 'LR', color: '#38bdf8', data: hist.lr }],
      emptyText: '等待学习率 Warmup / Decay 曲线...',
    });

    renderLineChart(els.chartGrad, {
      title: 'Gradient L2 Norm',
      xLabel: 'Step',
      yLabel: '‖g‖₂',
      series: [{ name: 'Grad Norm', color: '#f59e0b', data: hist.gradNorm }],
      emptyText: '等待梯度 L2 范数监控数据...',
    });
  }

  function renderSmiTab(snap) {
    if (els.smiScreen) {
      els.smiScreen.textContent = sim.formatNvidiaSmi();
    }
    if (!els.smiMeters) return;
    const rawGpus = Array.isArray(snap.gpus) ? snap.gpus : [];
    const isOom = Boolean(snap.memory?.oom || snap.status === 'oom');

    els.smiMeters.innerHTML = rawGpus
      .map((raw, idx) => {
        const g = normalizeGpuCardData(raw, idx, snap);
        const vramPct = Math.min(100, (g.vramUsed / g.vramTotal) * 100);
        const pwrPct = Math.min(100, (g.power / Math.max(1, g.tdp)) * 100);
        return `
          <div class="gpu-lab-smi-spark-card">
            <div class="gpu-lab-smi-spark-head">
              <strong>GPU ${g.index}: ${escapeHtml(g.name)}</strong>
              <span style="color:#91d914;">${g.temp.toFixed(0)}°C · ${g.pstate}</span>
            </div>
            <div class="gpu-lab-meter">
              <div class="gpu-lab-meter-row"><span>Compute Util</span><strong>${g.util.toFixed(0)}%</strong></div>
              <div class="gpu-lab-meter-track">
                <div class="gpu-lab-meter-fill ${g.util < 50 && snap.status === 'running' ? 'is-util-low' : 'is-util'}" style="width:${g.util.toFixed(1)}%"></div>
              </div>
            </div>
            <div class="gpu-lab-meter">
              <div class="gpu-lab-meter-row"><span>FB Memory</span><strong>${g.vramUsed.toFixed(1)} / ${g.vramTotal.toFixed(0)} GB</strong></div>
              <div class="gpu-lab-meter-track">
                <div class="gpu-lab-meter-fill ${isOom ? 'is-oom' : 'is-vram'}" style="width:${vramPct.toFixed(1)}%"></div>
              </div>
            </div>
            <div class="gpu-lab-meter">
              <div class="gpu-lab-meter-row"><span>Power Draw</span><strong>${g.power.toFixed(0)} / ${g.tdp.toFixed(0)} W</strong></div>
              <div class="gpu-lab-meter-track">
                <div class="gpu-lab-meter-fill is-util-low" style="width:${pwrPct.toFixed(1)}%"></div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderLiveViews(snap) {
    if (destroyed) return;
    renderTopBar(snap);
    renderMissionsPanel(snap);
    renderConfigMiniVram(snap);
    renderAlertBanner(snap);
    renderGpuCards(snap);
    renderVramBreakdown(els.vramBreakdown, snap.memory);
    const profForChart = snap.profile
      ? {
          ...snap.profile,
          bottleneck:
            snap.profile.bottleneck === 'memory_bound' ? 'memory' : snap.profile.bottleneck,
        }
      : null;
    renderStepProfiler(els.stepProfiler, profForChart);
    renderCharts(snap);
    if (activeCenterTab === 'smi') {
      renderSmiTab(snap);
    }
  }

  function setRailTab(tab) {
    activeRailTab = tab;
    $$('[data-rail-tab]').forEach((btn) => {
      const active = btn.dataset.railTab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (els.railMissions) els.railMissions.hidden = tab !== 'missions';
    if (els.railConfig) els.railConfig.hidden = tab !== 'config';
  }

  function setCenterTab(tab) {
    activeCenterTab = tab;
    $$('[data-center-tab]').forEach((btn) => {
      const active = btn.dataset.centerTab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    $$('[data-pane]').forEach((pane) => {
      pane.hidden = pane.dataset.pane !== tab;
    });
    const snap = sim.getSnapshot();
    if (tab === 'smi') {
      renderSmiTab(snap);
    } else if (tab === 'editor' && !editorDirty) {
      syncEditorFromConfig(snap.config);
    }
  }

  function setFaultMenuOpen(open) {
    faultMenuOpen = Boolean(open);
    if (els.faultMenu) els.faultMenu.hidden = !faultMenuOpen;
    if (els.btnFaultToggle) els.btnFaultToggle.setAttribute('aria-expanded', String(faultMenuOpen));
  }

  function setTerminalMode(mode) {
    terminalMode = mode;
    if (!els.terminalPane) return;
    els.terminalPane.classList.toggle('is-expanded', mode === 'expanded');
    els.terminalPane.classList.toggle('is-collapsed', mode === 'collapsed');
    if (els.btnTermExpand) {
      els.btnTermExpand.textContent = mode === 'expanded' ? '还原' : '展开';
    }
    if (els.btnTermCollapse) {
      els.btnTermCollapse.textContent = mode === 'collapsed' ? '打开' : '收起';
    }
  }

  // ---------------- Interactive GPU Shell Terminal ----------------

  const terminal = createTerminal(els.terminalMount, {
    promptFn: () =>
      '<span style="color:#91d914;">ml-engineer@gpu-node-01</span>:<span style="color:#38bdf8;">~/train-lab</span> $ ',
    placeholder: '输入 nvidia-smi, python train.py, torchrun --nproc_per_node=4 train.py, help ...',
    welcomeLines: [
      { text: 'Welcome to GPU Training Cluster Shell (CUDA 12.4 · PyTorch 2.3.1 · NCCL 2.20)', cls: 'accent' },
      { text: '可用命令: python train.py | torchrun --nproc_per_node=4 train.py | nvidia-smi | nvtop | cat train.py | help', cls: 'muted' },
    ],
    onAutocomplete(partial) {
      try {
        return sim.getCompletions(partial) || [];
      } catch {
        return [];
      }
    },
    onInterrupt() {
      stopTraining('KeyboardInterrupt: Training process interrupted by user.', {
        fromTerminalCtrlC: true,
      });
    },
    onCommand(rawCmd) {
      const cmd = String(rawCmd || '').trim();
      if (!cmd) return;

      closeLiveLine();
      const res = sim.execCommand(cmd);
      if (!res) return;

      if (res.clear) {
        terminal.clear();
        return;
      }

      if (Array.isArray(res.lines) && res.lines.length > 0) {
        printLinesToTerminal(res.lines);
      }

      const action = res.action;
      const snap = sim.getSnapshot();

      if (action === 'start') {
        clearTickTimer();
        bannerDismissed = false;
        missionJustPassedId = null;
        if (!editorDirty) syncEditorFromConfig(snap.config);
        renderConfigPanel(snap);
        renderLiveViews(snap);
        if (snap.status === 'running') {
          scheduleNextTick();
        }
        return;
      }

      if (action === 'stop') {
        clearTickTimer();
        closeLiveLine();
      } else if (action === 'error') {
        clearTickTimer();
        closeLiveLine();
        bannerDismissed = false;
      }

      if (!editorDirty) syncEditorFromConfig(snap.config);
      renderConfigPanel(snap);
      renderLiveViews(snap);
    },
  });

  // ---------------- Event Wiring ----------------

  const handleContainerClick = (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    // Rail tabs
    const railTabBtn = target.closest('[data-rail-tab]');
    if (railTabBtn) {
      setRailTab(railTabBtn.dataset.railTab);
      return;
    }

    // Center tabs
    const centerTabBtn = target.closest('[data-center-tab]');
    if (centerTabBtn) {
      setCenterTab(centerTabBtn.dataset.centerTab);
      return;
    }

    // Speed buttons
    const speedBtn = target.closest('[data-speed]');
    if (speedBtn) {
      const sp = Number(speedBtn.dataset.speed) || 2;
      sim.updateConfig({ speedMultiplier: sp });
      const snap = sim.getSnapshot();
      renderTopBar(snap);
      if (snap.status === 'running') {
        scheduleNextTick();
      }
      return;
    }

    // Fault injection items
    const faultItem = target.closest('[data-fault]');
    if (faultItem) {
      const faultType = faultItem.dataset.fault;
      setFaultMenuOpen(false);
      const res = sim.injectFault(faultType);
      if (res && Array.isArray(res.lines)) {
        closeLiveLine();
        printLinesToTerminal(res.lines, 'warn');
      }
      const snap = sim.getSnapshot();
      if (snap.lastError) bannerDismissed = false;
      renderLiveViews(snap);
      if (snap.status !== 'running') {
        clearTickTimer();
        closeLiveLine();
      }
      return;
    }

    // Mission item select
    const missionBtn = target.closest('[data-mission-id]');
    if (missionBtn) {
      selectMission(missionBtn.dataset.missionId);
      return;
    }

    // Config pill buttons
    const pillBtn = target.closest('[data-cfg-pill]');
    if (pillBtn) {
      const key = pillBtn.dataset.cfgPill;
      const rawVal = pillBtn.dataset.val;
      const numericKeys = new Set(['numGpus', 'zeroStage', 'numWorkers', 'lr']);
      const val = numericKeys.has(key) ? Number(rawVal) : rawVal;
      applyConfigPatch({ [key]: val });
      return;
    }

    // Diagnostic error suggestion clickable fix
    const fixBtn = target.closest('[data-error-fix-idx]');
    if (fixBtn) {
      const idx = Number(fixBtn.dataset.errorFixIdx);
      const snap = sim.getSnapshot();
      const tip = snap.lastError?.suggestions?.[idx];
      if (tip && typeof tip === 'object' && tip.patch) {
        applyConfigPatch(tip.patch, { announce: true });
        return;
      }
      const fix = inferSuggestionFix(
        typeof tip === 'string' ? tip : tip?.label || '',
        snap.lastError?.type,
        snap.config || {}
      );
      if (fix) {
        if (fix.openConfig) {
          setRailTab('config');
        } else if (fix.patch) {
          applyConfigPatch(fix.patch, { announce: true });
        }
      }
      return;
    }

    // Quick command chips
    const chipBtn = target.closest('[data-quick-cmd]');
    if (chipBtn) {
      const cmd = chipBtn.dataset.quickCmd;
      if (terminalMode === 'collapsed') setTerminalMode('normal');
      terminal.runCommand(cmd);
      terminal.focus();
      return;
    }

    // Generic data-action buttons
    const actionBtn = target.closest('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;

    if (action === 'run') {
      const cfg = sim.getConfig();
      const cmdLabel =
        (cfg.numGpus || 1) > 1
          ? `torchrun --nproc_per_node=${cfg.numGpus} train.py`
          : 'python train.py';
      startTraining(cmdLabel);
    } else if (action === 'pause-resume') {
      const status = sim.getSnapshot().status;
      if (status === 'running') pauseTraining();
      else if (status === 'paused') resumeTraining();
    } else if (action === 'stop') {
      stopTraining();
    } else if (action === 'toggle-fault-menu') {
      e.stopPropagation();
      setFaultMenuOpen(!faultMenuOpen);
    } else if (action === 'open-config') {
      setRailTab('config');
    } else if (action === 'reset-mission') {
      selectMission(activeMissionId, { announce: true });
    } else if (action === 'next-mission') {
      const idx = GPU_MISSIONS.findIndex((m) => m.id === activeMissionId);
      if (idx >= 0 && idx + 1 < GPU_MISSIONS.length) {
        selectMission(GPU_MISSIONS[idx + 1].id, { announce: true });
      }
    } else if (action === 'dismiss-banner') {
      bannerDismissed = true;
      renderAlertBanner(sim.getSnapshot());
    } else if (action === 'smi-refresh') {
      renderSmiTab(sim.getSnapshot());
    } else if (action === 'smi-print-term') {
      if (terminalMode === 'collapsed') setTerminalMode('normal');
      terminal.runCommand('nvidia-smi');
    } else if (action === 'editor-apply') {
      applyEditorToConfig();
    } else if (action === 'editor-apply-run') {
      const applied = applyEditorToConfig();
      if (applied.ok) {
        setCenterTab('telemetry');
        const cfg = sim.getConfig();
        const cmdLabel =
          (cfg.numGpus || 1) > 1
            ? `torchrun --nproc_per_node=${cfg.numGpus} train.py`
            : 'python train.py';
        startTraining(cmdLabel);
      }
    } else if (action === 'editor-regen') {
      syncEditorFromConfig(sim.getConfig());
      showEditorFeedback('已根据当前集群与超参配置重新生成 train.py。', 'ok');
    } else if (action === 'term-clear') {
      closeLiveLine();
      terminal.clear();
    } else if (action === 'term-expand') {
      setTerminalMode(terminalMode === 'expanded' ? 'normal' : 'expanded');
    } else if (action === 'term-collapse') {
      setTerminalMode(terminalMode === 'collapsed' ? 'normal' : 'collapsed');
    }
  };

  const handleContainerChange = (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.dataset.cfg) {
      applyConfigPatch({ [target.dataset.cfg]: target.value });
      return;
    }
    if (target.dataset.cfgNum) {
      const num = Number(target.value);
      if (Number.isFinite(num)) {
        applyConfigPatch({ [target.dataset.cfgNum]: num });
      }
      return;
    }
    if (target.dataset.cfgBool) {
      applyConfigPatch({ [target.dataset.cfgBool]: Boolean(target.checked) });
      return;
    }
    if (target.dataset.cfgLr) {
      const parsed = Number(target.value.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        const clamped = Math.max(1e-7, Math.min(1.0, parsed));
        applyConfigPatch({ lr: clamped });
      } else {
        // Restore formatted valid LR
        target.value = formatLr(sim.getConfig().lr);
      }
    }
  };

  const handleContainerInput = (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    if (target === els.editorTextarea) {
      editorDirty = true;
      if (els.editorDirty) els.editorDirty.hidden = false;
      updateEditorGutter(els.editorTextarea.value);
      return;
    }

    // Live-update range slider readout without rebuilding DOM mid-drag
    if (target.matches('input[type="range"][data-cfg-num]')) {
      const key = target.dataset.cfgNum;
      const num = Number(target.value);
      if (!Number.isFinite(num)) return;
      sim.updateConfig({ [key]: num });
      const field = target.closest('.gpu-lab-field');
      const valSpan = field?.querySelector('.gpu-lab-field-val');
      if (valSpan) {
        if (key === 'warmupRatio') valSpan.textContent = `${Math.round(num * 100)}%`;
        else if (key === 'epochs') valSpan.textContent = String(num);
        else valSpan.textContent = num.toFixed(2);
      }
      const snap = sim.getSnapshot();
      if (!editorDirty) syncEditorFromConfig(snap.config);
      renderLiveViews(snap);
    }
  };

  const handleEditorScroll = () => {
    if (els.editorGutter && els.editorTextarea) {
      els.editorGutter.scrollTop = els.editorTextarea.scrollTop;
    }
  };

  const handleEditorKeyDown = (e) => {
    if (e.key === 'Tab' && els.editorTextarea) {
      e.preventDefault();
      const start = els.editorTextarea.selectionStart;
      const end = els.editorTextarea.selectionEnd;
      const val = els.editorTextarea.value;
      els.editorTextarea.value = `${val.slice(0, start)}    ${val.slice(end)}`;
      els.editorTextarea.selectionStart = els.editorTextarea.selectionEnd = start + 4;
      editorDirty = true;
      if (els.editorDirty) els.editorDirty.hidden = false;
      updateEditorGutter(els.editorTextarea.value);
    }
  };

  const handleDocClick = (e) => {
    if (!faultMenuOpen) return;
    if (!container.contains(e.target) || !e.target.closest('.gpu-lab-fault-wrap')) {
      setFaultMenuOpen(false);
    }
  };

  container.addEventListener('click', handleContainerClick);
  container.addEventListener('change', handleContainerChange);
  container.addEventListener('input', handleContainerInput);
  els.editorTextarea?.addEventListener('scroll', handleEditorScroll);
  els.editorTextarea?.addEventListener('keydown', handleEditorKeyDown);
  document.addEventListener('click', handleDocClick);

  // Initial render
  const initialSnap = sim.getSnapshot();
  syncEditorFromConfig(initialSnap.config);
  renderConfigPanel(initialSnap);
  renderLiveViews(initialSnap);

  return {
    refresh() {
      if (destroyed) return;
      const snap = sim.getSnapshot();
      renderConfigPanel(snap);
      renderLiveViews(snap);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTickTimer();
      if (feedbackTimer !== null) {
        clearTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      closeLiveLine();
      container.removeEventListener('click', handleContainerClick);
      container.removeEventListener('change', handleContainerChange);
      container.removeEventListener('input', handleContainerInput);
      els.editorTextarea?.removeEventListener('scroll', handleEditorScroll);
      els.editorTextarea?.removeEventListener('keydown', handleEditorKeyDown);
      document.removeEventListener('click', handleDocClick);
      terminal?.destroy();
      container.innerHTML = '';
    },
  };
}
