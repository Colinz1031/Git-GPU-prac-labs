/**
 * GPU Deep Learning Training Simulator Engine
 * Pure ES Module, zero external dependencies, compatible with Browser & Node.js v24.
 * Non-blocking tick-based simulation with deterministic seeded PRNG.
 */

export const GPU_PROFILES = Object.freeze({
  rtx4090: Object.freeze({
    id: 'rtx4090',
    name: 'NVIDIA GeForce RTX 4090',
    shortName: 'RTX 4090',
    arch: 'Ada Lovelace',
    vramGB: 24,
    fp32Tflops: 82.6,
    bf16Tflops: 330,
    fp16Tflops: 330,
    memBandwidthGBs: 1008,
    tdpW: 450,
    idlePowerW: 28,
    idleTempC: 36,
    maxTempC: 84,
    baseClockMHz: 2235,
    boostClockMHz: 2520,
    interconnect: 'PCIe 4.0 x16',
    interconnectGBs: 32,
    cudaVersion: '12.4',
    driverVersion: '550.54.15',
    supportsBf16: true,
    hasFan: true,
  }),
  a100_80g: Object.freeze({
    id: 'a100_80g',
    name: 'NVIDIA A100-SXM4-80GB',
    shortName: 'A100 80GB',
    arch: 'Ampere',
    vramGB: 80,
    fp32Tflops: 19.5,
    bf16Tflops: 312,
    fp16Tflops: 312,
    memBandwidthGBs: 2039,
    tdpW: 400,
    idlePowerW: 48,
    idleTempC: 32,
    maxTempC: 83,
    baseClockMHz: 1095,
    boostClockMHz: 1410,
    interconnect: 'NVLink 3.0',
    interconnectGBs: 600,
    cudaVersion: '12.4',
    driverVersion: '550.54.15',
    supportsBf16: true,
    hasFan: false,
  }),
  h100_80g: Object.freeze({
    id: 'h100_80g',
    name: 'NVIDIA H100-SXM5-80GB',
    shortName: 'H100 80GB',
    arch: 'Hopper',
    vramGB: 80,
    fp32Tflops: 67,
    bf16Tflops: 989,
    fp16Tflops: 989,
    memBandwidthGBs: 3350,
    tdpW: 700,
    idlePowerW: 72,
    idleTempC: 31,
    maxTempC: 83,
    baseClockMHz: 1590,
    boostClockMHz: 1980,
    interconnect: 'NVLink 4.0',
    interconnectGBs: 900,
    cudaVersion: '12.4',
    driverVersion: '550.54.15',
    supportsBf16: true,
    hasFan: false,
  }),
});

export const MODEL_PROFILES = Object.freeze({
  resnet50: Object.freeze({
    id: 'resnet50',
    name: 'ResNet-50',
    architecture: 'CNN (50 layers)',
    task: 'vision_cls',
    paramsM: 25.6,
    loraRatio: 0.04,
    seqLen: 1,
    hiddenSize: 2048,
    layers: 50,
    metricName: 'Acc',
    metricUnit: '%',
    higherIsBetter: true,
    gflopsPerSample: 12.3,
    actGBPerSampleFp32: 0.095,
    dataLoadBaseMsPerSample: 2.4,
    kernelOverheadMs: 3.8,
    optimalBatchSat: 24,
    baseLoss: 2.45,
    minLoss: 0.28,
    optimalLr: 1e-3,
    safeLrMax: 8e-3,
    nanLrThreshold: 2.5e-2,
    datasetLabel: 'ImageNet-100',
  }),
  vit_base: Object.freeze({
    id: 'vit_base',
    name: 'ViT-Base/16',
    architecture: 'Vision Transformer (12L, H=768)',
    task: 'vision_cls',
    paramsM: 86.6,
    loraRatio: 0.015,
    seqLen: 197,
    hiddenSize: 768,
    layers: 12,
    metricName: 'Acc',
    metricUnit: '%',
    higherIsBetter: true,
    gflopsPerSample: 52.8,
    actGBPerSampleFp32: 0.145,
    dataLoadBaseMsPerSample: 1.15,
    kernelOverheadMs: 2.6,
    optimalBatchSat: 16,
    baseLoss: 2.35,
    minLoss: 0.30,
    optimalLr: 3e-4,
    safeLrMax: 1.5e-3,
    nanLrThreshold: 5e-3,
    datasetLabel: 'CIFAR-100 / Custom Vision',
  }),
  bert_base: Object.freeze({
    id: 'bert_base',
    name: 'BERT-Base',
    architecture: 'Transformer Encoder (12L, H=768)',
    task: 'nlp_cls',
    paramsM: 110,
    loraRatio: 0.012,
    seqLen: 512,
    hiddenSize: 768,
    layers: 12,
    metricName: 'Acc',
    metricUnit: '%',
    higherIsBetter: true,
    gflopsPerSample: 138,
    actGBPerSampleFp32: 0.24,
    dataLoadBaseMsPerSample: 0.35,
    kernelOverheadMs: 2.8,
    optimalBatchSat: 16,
    baseLoss: 2.15,
    minLoss: 0.26,
    optimalLr: 5e-5,
    safeLrMax: 5e-4,
    nanLrThreshold: 2e-3,
    datasetLabel: 'GLUE / MNLI',
  }),
  gpt2_medium: Object.freeze({
    id: 'gpt2_medium',
    name: 'GPT-2 Medium',
    architecture: 'Causal Transformer (24L, H=1024)',
    task: 'causal_lm',
    paramsM: 355,
    loraRatio: 0.014,
    seqLen: 1024,
    hiddenSize: 1024,
    layers: 24,
    metricName: 'PPL',
    metricUnit: '',
    higherIsBetter: false,
    gflopsPerSample: 2180,
    actGBPerSampleFp32: 1.1,
    dataLoadBaseMsPerSample: 0.42,
    kernelOverheadMs: 4.5,
    optimalBatchSat: 6,
    baseLoss: 4.95,
    minLoss: 2.55,
    optimalLr: 3e-4,
    safeLrMax: 1.2e-3,
    nanLrThreshold: 2.5e-3,
    datasetLabel: 'OpenWebText-Mini',
  }),
  llama_7b: Object.freeze({
    id: 'llama_7b',
    name: 'LLaMA-7B',
    architecture: 'Causal LLM (32L, H=4096, RoPE)',
    task: 'causal_lm',
    paramsM: 6738,
    loraRatio: 0.006,
    seqLen: 1024,
    hiddenSize: 4096,
    layers: 32,
    metricName: 'PPL',
    metricUnit: '',
    higherIsBetter: false,
    gflopsPerSample: 41400,
    actGBPerSampleFp32: 5.6,
    dataLoadBaseMsPerSample: 0.55,
    kernelOverheadMs: 6.5,
    optimalBatchSat: 2,
    baseLoss: 4.45,
    minLoss: 1.95,
    optimalLr: 2e-4,
    safeLrMax: 8e-4,
    nanLrThreshold: 2e-3,
    datasetLabel: 'Alpaca-Instruct-SFT',
  }),
});

export const DEFAULT_CONFIG = Object.freeze({
  gpuId: 'rtx4090',
  numGpus: 1,
  modelId: 'vit_base',
  precision: 'bf16',
  gradScaler: true,
  batchSize: 32,
  gradAccumSteps: 1,
  epochs: 5,
  stepsPerEpoch: 30,
  lr: 3e-4,
  warmupRatio: 0.1,
  scheduler: 'cosine',
  optimizer: 'adamw',
  weightDecay: 0.01,
  dropout: 0.1,
  maxGradNorm: 1.0,
  gradCheckpointing: false,
  lora: false,
  zeroStage: 0,
  numWorkers: 4,
  pinMemory: true,
  datasetSize: 10000,
  speedMultiplier: 2,
  seed: 42,
});

const VALID_PRECISIONS = new Set(['fp32', 'fp16', 'bf16']);
const VALID_SCHEDULERS = new Set(['cosine', 'linear', 'constant', 'step']);
const VALID_OPTIMIZERS = new Set(['adamw', 'adam', 'sgd']);
const BYTES_PER_GIB = 1024 * 1024 * 1024;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return val;
  const f = Math.pow(10, digits);
  return Math.round(val * f) / f;
}

/**
 * Deterministic Mulberry32 PRNG.
 */
function createSeededRng(seed) {
  let state = (Number(seed) >>> 0) || 42;
  return function next() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalize and sanitize any partial config against defaults and valid ranges.
 */
export function sanitizeConfig(raw = {}, base = DEFAULT_CONFIG) {
  const merged = { ...DEFAULT_CONFIG, ...base, ...(raw || {}) };
  const gpuId = GPU_PROFILES[merged.gpuId] ? merged.gpuId : DEFAULT_CONFIG.gpuId;
  const modelId = MODEL_PROFILES[merged.modelId] ? merged.modelId : DEFAULT_CONFIG.modelId;
  const precision = VALID_PRECISIONS.has(merged.precision) ? merged.precision : DEFAULT_CONFIG.precision;
  const scheduler = VALID_SCHEDULERS.has(merged.scheduler) ? merged.scheduler : DEFAULT_CONFIG.scheduler;
  const optimizer = VALID_OPTIMIZERS.has(merged.optimizer) ? merged.optimizer : DEFAULT_CONFIG.optimizer;

  const numGpusRaw = Math.round(Number(merged.numGpus) || 1);
  const numGpus = clamp(numGpusRaw, 1, 8);

  return {
    gpuId,
    numGpus,
    modelId,
    precision,
    gradScaler: Boolean(merged.gradScaler),
    batchSize: clamp(Math.round(Number(merged.batchSize) || 1), 1, 512),
    gradAccumSteps: clamp(Math.round(Number(merged.gradAccumSteps) || 1), 1, 64),
    epochs: clamp(Math.round(Number(merged.epochs) || 1), 1, 50),
    stepsPerEpoch: clamp(Math.round(Number(merged.stepsPerEpoch) || 10), 5, 200),
    lr: clamp(Number(merged.lr) || 1e-4, 1e-7, 1.0),
    warmupRatio: clamp(Number.isFinite(Number(merged.warmupRatio)) ? Number(merged.warmupRatio) : 0.1, 0, 0.5),
    scheduler,
    optimizer,
    weightDecay: clamp(Number.isFinite(Number(merged.weightDecay)) ? Number(merged.weightDecay) : 0.01, 0, 1.0),
    dropout: clamp(Number.isFinite(Number(merged.dropout)) ? Number(merged.dropout) : 0.1, 0, 0.8),
    maxGradNorm: clamp(Number.isFinite(Number(merged.maxGradNorm)) ? Number(merged.maxGradNorm) : 1.0, 0, 100),
    gradCheckpointing: Boolean(merged.gradCheckpointing),
    lora: Boolean(merged.lora),
    zeroStage: clamp(Math.round(Number(merged.zeroStage) || 0), 0, 3),
    numWorkers: clamp(Math.round(Number.isFinite(Number(merged.numWorkers)) ? Number(merged.numWorkers) : 4), 0, 32),
    pinMemory: Boolean(merged.pinMemory),
    datasetSize: clamp(Math.round(Number(merged.datasetSize) || 10000), 100, 1000000),
    speedMultiplier: clamp(Number(merged.speedMultiplier) || 2, 0.5, 20),
    seed: Math.round(Number(merged.seed) || 42),
  };
}

/**
 * Format an authentic PyTorch train.py script reflecting the current config.
 * Shared by gpu-engine.js (`cat train.py`) and gpu-missions.js (`generateTrainPy`).
 */
export function buildTrainPy(rawConfig) {
  const cfg = sanitizeConfig(rawConfig);
  const gpu = GPU_PROFILES[cfg.gpuId];
  const model = MODEL_PROFILES[cfg.modelId];
  const pyBool = (v) => (v ? 'True' : 'False');
  const dtypeExpr =
    cfg.precision === 'bf16'
      ? 'torch.bfloat16'
      : cfg.precision === 'fp16'
      ? 'torch.float16'
      : 'torch.float32';
  const ampEnabled = cfg.precision !== 'fp32';
  const effectiveBatch = cfg.batchSize * cfg.gradAccumSteps * cfg.numGpus;

  return [
    `# -*- coding: utf-8 -*-`,
    `"""PyTorch Training Script — ${model.name} on ${cfg.numGpus}x ${gpu.shortName}"""`,
    `import os`,
    `import math`,
    `import torch`,
    `import torch.nn as nn`,
    `from torch.utils.data import DataLoader`,
    cfg.numGpus > 1 ? `import torch.distributed as dist` : null,
    cfg.numGpus > 1 ? `from torch.nn.parallel import DistributedDataParallel as DDP` : null,
    cfg.lora ? `from peft import LoraConfig, get_peft_model` : null,
    ``,
    `# === Training Configuration (Editable & Synced with UI) ===`,
    `CONFIG = {`,
    `    "gpu_id": "${cfg.gpuId}",`,
    `    "num_gpus": ${cfg.numGpus},`,
    `    "model_id": "${cfg.modelId}",`,
    `    "precision": "${cfg.precision}",`,
    `    "grad_scaler": ${pyBool(cfg.gradScaler)},`,
    `    "batch_size": ${cfg.batchSize},`,
    `    "grad_accum_steps": ${cfg.gradAccumSteps},`,
    `    "epochs": ${cfg.epochs},`,
    `    "steps_per_epoch": ${cfg.stepsPerEpoch},`,
    `    "lr": ${cfg.lr},`,
    `    "warmup_ratio": ${cfg.warmupRatio},`,
    `    "scheduler": "${cfg.scheduler}",`,
    `    "optimizer": "${cfg.optimizer}",`,
    `    "weight_decay": ${cfg.weightDecay},`,
    `    "dropout": ${cfg.dropout},`,
    `    "max_grad_norm": ${cfg.maxGradNorm},`,
    `    "grad_checkpointing": ${pyBool(cfg.gradCheckpointing)},`,
    `    "lora": ${pyBool(cfg.lora)},`,
    `    "zero_stage": ${cfg.zeroStage},`,
    `    "num_workers": ${cfg.numWorkers},`,
    `    "pin_memory": ${pyBool(cfg.pinMemory)},`,
    `    "dataset_size": ${cfg.datasetSize},`,
    `    "seed": ${cfg.seed},`,
    `}`,
    ``,
    `def build_model(cfg):`,
    `    model = load_pretrained(cfg["model_id"], dropout=cfg["dropout"])`,
    `    if cfg["grad_checkpointing"]:`,
    `        model.gradient_checkpointing_enable()`,
    `    if cfg["lora"]:`,
    `        lora_cfg = LoraConfig(r=16, lora_alpha=32, target_modules=["q_proj", "v_proj"])`,
    `        model = get_peft_model(model, lora_cfg)`,
    `    return model`,
    ``,
    `def train():`,
    `    torch.manual_seed(CONFIG["seed"])`,
    cfg.numGpus > 1
      ? `    dist.init_process_group(backend="nccl")  # world_size=${cfg.numGpus}, effective_batch=${effectiveBatch}`
      : `    device = torch.device("cuda:0")  # effective_batch=${effectiveBatch}`,
    `    model = build_model(CONFIG).to(${cfg.numGpus > 1 ? 'local_rank' : 'device'})`,
    cfg.numGpus > 1 ? `    model = DDP(model, device_ids=[local_rank])` : null,
    `    loader = DataLoader(`,
    `        dataset,`,
    `        batch_size=CONFIG["batch_size"],`,
    `        shuffle=True,`,
    `        num_workers=CONFIG["num_workers"],`,
    `        pin_memory=CONFIG["pin_memory"],`,
    `    )`,
    `    optimizer = build_optimizer(model, name=CONFIG["optimizer"], lr=CONFIG["lr"], weight_decay=CONFIG["weight_decay"])`,
    `    scheduler = build_scheduler(optimizer, name=CONFIG["scheduler"], warmup_ratio=CONFIG["warmup_ratio"])`,
    `    scaler = torch.cuda.amp.GradScaler(enabled=${pyBool(cfg.precision === 'fp16' && cfg.gradScaler)})`,
    ``,
    `    for epoch in range(1, CONFIG["epochs"] + 1):`,
    `        model.train()`,
    `        optimizer.zero_grad(set_to_none=True)`,
    `        for step, batch in enumerate(loader, start=1):`,
    `            with torch.cuda.amp.autocast(enabled=${pyBool(ampEnabled)}, dtype=${dtypeExpr}):`,
    `                loss = model(**batch).loss / CONFIG["grad_accum_steps"]`,
    `            scaler.scale(loss).backward()`,
    `            if step % CONFIG["grad_accum_steps"] == 0:`,
    `                if CONFIG["max_grad_norm"] > 0:`,
    `                    scaler.unscale_(optimizer)`,
    `                    nn.utils.clip_grad_norm_(model.parameters(), CONFIG["max_grad_norm"])`,
    `                scaler.step(optimizer)`,
    `                scaler.update()`,
    `                scheduler.step()`,
    `                optimizer.zero_grad(set_to_none=True)`,
    ``,
    `if __name__ == "__main__":`,
    `    train()`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function lossToMetric(model, loss) {
  if (!Number.isFinite(loss)) return NaN;
  if (model.higherIsBetter) {
    // Classification accuracy (%) smoothly mapped from CrossEntropy loss
    const acc = 98.5 / (1 + Math.exp(1.55 * (loss - 1.15)));
    return round(clamp(acc, 5.0, 99.4), 2);
  }
  // Causal LM perplexity = exp(loss)
  return round(Math.exp(clamp(loss, 0.2, 10.5)), 2);
}

function makeProgressBar(pct, width = 20) {
  const filled = clamp(Math.round((pct / 100) * width), 0, width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class GpuTrainingSimulator {
  constructor(initialConfig = {}) {
    this._config = sanitizeConfig(initialConfig);
    this._initState();
  }

  _initState() {
    this.status = 'idle'; // 'idle'|'running'|'paused'|'completed'|'oom'|'nan'|'stopped'
    this.epoch = 0;
    this.step = 0;
    this.stepInEpoch = 0;
    this.elapsedSeconds = 0;
    this.lastError = null;
    this._rng = createSeededRng(this._config.seed);
    this._basePid = 18420 + (Math.abs(this._config.seed) % 5000);
    this._instability = 0;
    this._thermalThrottleTicks = 0;
    this._dataloaderStallTicks = 0;
    this._gradSpikePending = false;
    this._utilSum = 0;
    this._throughputSum = 0;
    this._sampleCount = 0;
    this._commandStr = this._config.numGpus > 1
      ? `torchrun --nproc_per_node=${this._config.numGpus} train.py`
      : 'python train.py';

    const model = MODEL_PROFILES[this._config.modelId];
    this.metrics = {
      trainLoss: null,
      valLoss: null,
      trainMetric: null,
      valMetric: null,
      metricName: model.metricName,
      metricUnit: model.metricUnit,
      higherIsBetter: model.higherIsBetter,
      lr: this._config.lr,
      gradNorm: null,
      maxGradNormSeen: 0,
      bestValLoss: null,
      bestValMetric: null,
      overfitGap: null,
      avgGpuUtilPct: 0,
      avgThroughput: 0,
    };

    this.history = {
      steps: [],
      trainLoss: [],
      valLoss: [],
      trainMetric: [],
      valMetric: [],
      lr: [],
      gradNorm: [],
      gpuUtil: [],
      throughput: [],
    };

    this._gpus = this._buildIdleGpus();
  }

  _buildIdleGpus() {
    const gpu = GPU_PROFILES[this._config.gpuId];
    const list = [];
    for (let i = 0; i < this._config.numGpus; i++) {
      list.push({
        index: i,
        name: gpu.name,
        shortName: gpu.shortName,
        pciBusId: `00000000:${String(i + 1).padStart(2, '0')}:00.0`,
        pid: null,
        utilPct: 0,
        memUtilPct: 0,
        vramUsedGB: 0,
        vramTotalGB: gpu.vramGB,
        tempC: gpu.idleTempC + (i % 2),
        powerW: gpu.idlePowerW,
        tdpW: gpu.tdpW,
        clockMHz: Math.round(gpu.baseClockMHz * 0.25),
        boostClockMHz: gpu.boostClockMHz,
        fanPct: gpu.hasFan ? 30 : null,
        pstate: 'P8',
        throttled: false,
      });
    }
    return list;
  }

  getConfig() {
    return { ...this._config };
  }

  updateConfig(partial = {}) {
    const prevGpuId = this._config.gpuId;
    const prevNumGpus = this._config.numGpus;
    this._config = sanitizeConfig(partial, this._config);
    const model = MODEL_PROFILES[this._config.modelId];
    this.metrics.metricName = model.metricName;
    this.metrics.metricUnit = model.metricUnit;
    this.metrics.higherIsBetter = model.higherIsBetter;
    if (this.status === 'idle') {
      this.metrics.lr = this._config.lr;
    }
    if (prevGpuId !== this._config.gpuId || prevNumGpus !== this._config.numGpus) {
      this._gpus = this._buildIdleGpus();
    }
    this._commandStr = this._config.numGpus > 1
      ? `torchrun --nproc_per_node=${this._config.numGpus} train.py`
      : 'python train.py';
    return this.getConfig();
  }

  estimateMemory(cfgOverride) {
    const cfg = cfgOverride ? sanitizeConfig(cfgOverride, this._config) : this._config;
    const gpu = GPU_PROFILES[cfg.gpuId];
    const model = MODEL_PROFILES[cfg.modelId];

    const totalParams = model.paramsM * 1e6;
    const trainableParams = cfg.lora ? totalParams * model.loraRatio : totalParams;
    const trainableParamsM = round(trainableParams / 1e6, 2);
    const effectiveBatchSize = cfg.batchSize * cfg.gradAccumSteps * cfg.numGpus;

    const cudaContextGB = 0.95;

    // 1. Model Weights per GPU
    const weightBytesPerParam = cfg.precision === 'fp32' ? 4 : 2;
    const baseWeightsBytes = totalParams * weightBytesPerParam;
    const loraWeightsBytes = cfg.lora ? trainableParams * weightBytesPerParam : 0;
    const weightShard = cfg.zeroStage >= 3 ? cfg.numGpus : 1;
    const weightsGB = (baseWeightsBytes + loraWeightsBytes) / BYTES_PER_GIB / weightShard;

    // 2. Gradients per GPU (only for trainable params)
    const gradBytesPerParam = cfg.precision === 'fp32' ? 4 : 2;
    const gradShard = cfg.zeroStage >= 2 ? cfg.numGpus : 1;
    const gradientsGB = (trainableParams * gradBytesPerParam) / BYTES_PER_GIB / gradShard;

    // 3. Optimizer States per GPU
    // Mixed precision (bf16/fp16) keeps FP32 master weights (4B) + moments (AdamW: 8B, SGD: 4B)
    let optBytesPerParam;
    if (cfg.optimizer === 'sgd') {
      optBytesPerParam = cfg.precision === 'fp32' ? 4 : 8;
    } else {
      optBytesPerParam = cfg.precision === 'fp32' ? 8 : 12;
    }
    const optShard = cfg.zeroStage >= 1 ? cfg.numGpus : 1;
    const optimizerGB = (trainableParams * optBytesPerParam) / BYTES_PER_GIB / optShard;

    // 4. Activations per GPU (scales with per-GPU micro-batch size, NOT gradAccumSteps)
    const precisionActFactor = cfg.precision === 'fp32' ? 1.0 : 0.55;
    const ckptFactor = cfg.gradCheckpointing ? 0.32 : 1.0;
    const loraActFactor = cfg.lora ? 0.82 : 1.0;
    const activationsGB =
      model.actGBPerSampleFp32 * cfg.batchSize * precisionActFactor * ckptFactor * loraActFactor;

    const breakdown = {
      cudaContextGB: round(cudaContextGB, 2),
      weightsGB: round(weightsGB, 2),
      gradientsGB: round(gradientsGB, 2),
      optimizerGB: round(optimizerGB, 2),
      activationsGB: round(activationsGB, 2),
    };

    const totalGB = round(
      breakdown.cudaContextGB +
        breakdown.weightsGB +
        breakdown.gradientsGB +
        breakdown.optimizerGB +
        breakdown.activationsGB,
      2
    );
    const capacityGB = gpu.vramGB;
    const headroomGB = round(capacityGB - totalGB, 2);
    const oom = totalGB > capacityGB;

    return {
      totalGB,
      capacityGB,
      oom,
      headroomGB,
      breakdown,
      effectiveBatchSize,
      trainableParamsM,
    };
  }

  estimateStepProfile(cfgOverride) {
    const cfg = cfgOverride ? sanitizeConfig(cfgOverride, this._config) : this._config;
    const gpu = GPU_PROFILES[cfg.gpuId];
    const model = MODEL_PROFILES[cfg.modelId];
    const mem = this.estimateMemory(cfg);
    const effectiveBatchSize = mem.effectiveBatchSize;

    const peakTflops = cfg.precision === 'fp32' ? gpu.fp32Tflops : gpu.bf16Tflops;
    const baseEff = cfg.precision === 'fp32' ? 0.58 : 0.45;
    const batchSat = clamp(1 - Math.exp(-cfg.batchSize / model.optimalBatchSat), 0.3, 0.98);
    let effectiveTflops = peakTflops * baseEff * (0.45 + 0.55 * batchSat);

    // Thermal throttling slows clock and effective compute
    const isUsingInstanceFaults = !cfgOverride;
    if (isUsingInstanceFaults && this._thermalThrottleTicks > 0) {
      effectiveTflops *= 0.68;
    }

    // Compute time per micro-batch
    const microFlopsG = model.gflopsPerSample * cfg.batchSize;
    const loraComputeScale = cfg.lora ? 0.80 : 1.0;
    const flopMicroMs = (microFlopsG / (effectiveTflops * 1000)) * 1000 * loraComputeScale + model.kernelOverheadMs;

    // Memory bandwidth lower bound for low-arithmetic-intensity ops
    const bytesMovedGB = mem.breakdown.weightsGB * 1.6 + mem.breakdown.activationsGB * 2.2;
    const memFloorMs = (bytesMovedGB / gpu.memBandwidthGBs) * 1000 + model.kernelOverheadMs * 0.5;
    const memFloorDominated = memFloorMs > flopMicroMs * 1.12;
    const computeMicroMs = Math.max(flopMicroMs, memFloorMs);

    const forwardMsRaw = computeMicroMs * 0.33 * cfg.gradAccumSteps;
    const bwdMult = cfg.gradCheckpointing ? 0.94 : 0.67;
    const backwardMsRaw = computeMicroMs * bwdMult * cfg.gradAccumSteps;

    // Optimizer step time (bandwidth-bound over trainable params)
    const optShard = cfg.zeroStage >= 1 ? cfg.numGpus : 1;
    const optBytesGB =
      (mem.trainableParamsM * 1e6 * (cfg.optimizer === 'sgd' ? 12 : 24)) / BYTES_PER_GIB / optShard;
    const optimMsRaw = 0.7 + (optBytesGB / gpu.memBandwidthGBs) * 1000 * 1.6;

    // DataLoader I/O + H2D transfer time
    const samplesPerGpuStep = cfg.batchSize * cfg.gradAccumSteps;
    const cpuDecodeMs = model.dataLoadBaseMsPerSample * samplesPerGpuStep;
    const h2dMs = (cfg.pinMemory ? 0.008 : 0.42) * cpuDecodeMs;
    let dataLoadMsRaw;
    if (cfg.numWorkers === 0) {
      // Main-process synchronous loading blocks GPU completely
      dataLoadMsRaw = cpuDecodeMs + h2dMs + 4.0;
    } else {
      const workerParallelism = cfg.numWorkers * 2.2;
      const computeWindow = forwardMsRaw + backwardMsRaw;
      const overlapRatio = cfg.pinMemory ? 0.9 : 0.45;
      const exposedCpu = Math.max(0.25, cpuDecodeMs / workerParallelism - computeWindow * overlapRatio);
      dataLoadMsRaw = exposedCpu + h2dMs;
    }

    if (isUsingInstanceFaults && this._dataloaderStallTicks > 0) {
      dataLoadMsRaw += 145;
    }

    // Multi-GPU NCCL All-Reduce / ZeRO communication
    let commMsRaw = 0;
    if (cfg.numGpus > 1) {
      const ringFactor = (2 * (cfg.numGpus - 1)) / cfg.numGpus;
      const gradVolGB = mem.breakdown.gradientsGB * (cfg.zeroStage >= 2 ? cfg.numGpus : 1);
      let commVolGB = gradVolGB * ringFactor;
      if (cfg.zeroStage === 2) commVolGB *= 1.08;
      if (cfg.zeroStage === 3) {
        const fullWeightsGB = mem.breakdown.weightsGB * cfg.numGpus;
        commVolGB = gradVolGB * ringFactor + fullWeightsGB * 1.45;
      }
      const effBwGBs = gpu.interconnectGBs * 0.72;
      const ncclLatencyMs = 0.65 + 0.18 * Math.log2(cfg.numGpus);
      const rawComm = (commVolGB / effBwGBs) * 1000 + ncclLatencyMs;
      const overlapFrac = cfg.zeroStage === 3 ? 0.40 : 0.62;
      commMsRaw = Math.max(ncclLatencyMs, rawComm - backwardMsRaw * overlapFrac * 0.55);
    }

    const dataLoadMs = round(dataLoadMsRaw, 2);
    const forwardMs = round(forwardMsRaw, 2);
    const backwardMs = round(backwardMsRaw, 2);
    const commMs = round(commMsRaw, 2);
    const optimMs = round(optimMsRaw, 2);
    const totalStepMs = round(dataLoadMs + forwardMs + backwardMs + commMs + optimMs, 2);

    const gpuActiveMs = forwardMs + backwardMs + optimMs + commMs * 0.25;
    const gpuUtilPct = round(clamp((gpuActiveMs / Math.max(0.01, totalStepMs)) * 100, 4, 99.5), 1);

    // PaLM-style Model FLOPs Utilization (MFU)
    const modelFlopsPerStepT = (model.gflopsPerSample * effectiveBatchSize) / 1000;
    const achievedTflops = modelFlopsPerStepT / (totalStepMs / 1000);
    const mfuPct = round(clamp((achievedTflops / (peakTflops * cfg.numGpus)) * 100, 0.5, 85), 1);

    const throughputSamplesPerSec = round(effectiveBatchSize / (totalStepMs / 1000), 1);

    // Bottleneck classification
    const dataShare = dataLoadMs / totalStepMs;
    const commShare = commMs / totalStepMs;
    let bottleneck = 'compute';
    if (dataShare >= 0.30) {
      bottleneck = 'dataloader';
    } else if (commShare >= 0.24) {
      bottleneck = 'communication';
    } else if (memFloorDominated && mfuPct < 18) {
      bottleneck = 'memory_bound';
    }

    return {
      totalStepMs,
      dataLoadMs,
      forwardMs,
      backwardMs,
      commMs,
      optimMs,
      gpuUtilPct,
      mfuPct,
      throughputSamplesPerSec,
      bottleneck,
    };
  }

  _buildOomError(mem, extraDetail = null) {
    const cfg = this._config;
    const gpu = GPU_PROFILES[cfg.gpuId];
    const model = MODEL_PROFILES[cfg.modelId];
    const excessGB = round(Math.max(0.1, mem.totalGB - mem.capacityGB), 2);
    const neededAllocGB = round(Math.max(0.5, mem.breakdown.activationsGB + excessGB * 0.4), 2);

    const suggestions = [];
    if (cfg.precision === 'fp32') {
      suggestions.push({
        label: '切换为 BF16 混合精度',
        detail: '将权重与激活值精度减半，显著降低显存占用并启用 Tensor Core',
        patch: { precision: 'bf16', gradScaler: false },
      });
    }
    if (!cfg.lora && model.paramsM >= 300) {
      suggestions.push({
        label: '启用 LoRA 参数高效微调',
        detail: '冻结主干参数，大幅压缩梯度与 AdamW 优化器状态显存 (>90%)',
        patch: { lora: true },
      });
    }
    if (!cfg.gradCheckpointing) {
      suggestions.push({
        label: '开启 Gradient Checkpointing',
        detail: '以 ~25% 重算时间换取 ~68% 激活值显存节省',
        patch: { gradCheckpointing: true },
      });
    }
    if (cfg.batchSize > 2) {
      const nextBs = Math.max(1, Math.floor(cfg.batchSize / 2));
      const nextAccum = Math.min(64, cfg.gradAccumSteps * 2);
      suggestions.push({
        label: `降低 Batch Size (${cfg.batchSize}→${nextBs}) + 梯度累积 (${cfg.gradAccumSteps}→${nextAccum})`,
        detail: '保持 Effective Batch Size 不变的同时线性降低激活值显存',
        patch: { batchSize: nextBs, gradAccumSteps: nextAccum },
      });
    }
    if (cfg.numGpus > 1 && cfg.zeroStage < 2) {
      suggestions.push({
        label: '开启 DeepSpeed ZeRO Stage 2/3',
        detail: '将优化器状态与梯度切分到多张 GPU，消除冗余副本',
        patch: { zeroStage: 2 },
      });
    }

    const traceback = [
      `Traceback (most recent call last):`,
      `  File "train.py", line 64, in <module>`,
      `    train()`,
      `  File "train.py", line 55, in train`,
      `    loss = model(**batch).loss / CONFIG["grad_accum_steps"]`,
      `  File "/opt/conda/lib/python3.11/site-packages/torch/nn/modules/module.py", line 1532, in _wrapped_call_impl`,
      `    return self._call_impl(*args, **kwargs)`,
      `torch.cuda.OutOfMemoryError: CUDA out of memory. Tried to allocate ${neededAllocGB.toFixed(2)} GiB.`,
      `GPU 0 (${gpu.name}) has a total capacity of ${mem.capacityGB.toFixed(2)} GiB of which 0 bytes is free.`,
      `Process ${this._basePid} requested ${mem.totalGB.toFixed(2)} GiB (Weights: ${mem.breakdown.weightsGB} GiB, Grads: ${mem.breakdown.gradientsGB} GiB, Optim: ${mem.breakdown.optimizerGB} GiB, Act: ${mem.breakdown.activationsGB} GiB).`,
      extraDetail ? `Detail: ${extraDetail}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      type: 'oom',
      title: `CUDA Out of Memory (${mem.totalGB.toFixed(1)} GB / ${mem.capacityGB.toFixed(0)} GB)`,
      message: `单卡所需显存超出 ${gpu.shortName} 上限 +${excessGB.toFixed(2)} GB，模型无法完成前向/反向张量分配。`,
      traceback,
      suggestions,
    };
  }

  _buildNanError(step, rawGradNorm) {
    const cfg = this._config;
    const model = MODEL_PROFILES[cfg.modelId];

    const suggestions = [];
    if (cfg.precision === 'fp16') {
      suggestions.push({
        label: '切换为 BF16 混合精度',
        detail: 'BF16 拥有与 FP32 相同的指数动态范围 (E8M7)，彻底避免 FP16 65504 上溢',
        patch: { precision: 'bf16', gradScaler: false },
      });
      if (!cfg.gradScaler) {
        suggestions.push({
          label: '为 FP16 开启 GradScaler 动态损失缩放',
          detail: '自动检测 Inf/NaN 梯度并动态回退缩放因子',
          patch: { gradScaler: true },
        });
      }
    }
    if (cfg.lr > model.safeLrMax) {
      suggestions.push({
        label: `降低学习率至 ${model.optimalLr}`,
        detail: `当前 lr=${cfg.lr} 远高于 ${model.name} 稳定区间，极易引发权重剧烈震荡`,
        patch: { lr: model.optimalLr },
      });
    }
    if (cfg.warmupRatio <= 0) {
      suggestions.push({
        label: '开启 Learning Rate Warmup (10%) + Cosine 衰减',
        detail: '训练初期线性预热学习率，防止 Adam 二阶矩估计尚未收敛时梯度爆炸',
        patch: { warmupRatio: 0.1, scheduler: 'cosine' },
      });
    }
    if (cfg.maxGradNorm <= 0) {
      suggestions.push({
        label: '开启梯度裁剪 (max_grad_norm = 1.0)',
        detail: '限制全局梯度 L2 范数上限，防止单步异常样本破坏模型参数',
        patch: { maxGradNorm: 1.0 },
      });
    }

    const gradText = Number.isFinite(rawGradNorm) ? rawGradNorm.toFixed(1) : 'inf';
    const causeHint =
      cfg.precision === 'fp16' && !cfg.gradScaler
        ? 'FP16 dynamic range overflow (>65504) without GradScaler'
        : 'Exploding gradients caused non-finite loss/weights';

    const traceback = [
      `[Step ${step}] WARNING: grad_norm spiked to ${gradText} (${causeHint})`,
      `Traceback (most recent call last):`,
      `  File "train.py", line 64, in <module>`,
      `    train()`,
      `  File "train.py", line 57, in train`,
      `    scaler.scale(loss).backward()`,
      `FloatingPointError: Loss diverged to NaN at global_step=${step} (lr=${cfg.lr}, precision=${cfg.precision}, grad_scaler=${cfg.gradScaler}, max_grad_norm=${cfg.maxGradNorm}).`,
      `Training halted automatically to prevent corrupted checkpoint overwrite.`,
    ].join('\n');

    return {
      type: 'nan',
      title: `梯度爆炸 / Loss NaN 发散 (Step ${step})`,
      message: `在 Step ${step} 检测到梯度范数剧烈发散 (${gradText}) 导致 Loss 变为 NaN，训练已自动中止。`,
      traceback,
      suggestions,
    };
  }

  start(commandStr = null) {
    this._initState();
    if (typeof commandStr === 'string' && commandStr.trim()) {
      this._commandStr = commandStr.trim();
    }
    const cfg = this._config;
    const gpu = GPU_PROFILES[cfg.gpuId];
    const model = MODEL_PROFILES[cfg.modelId];
    const mem = this.estimateMemory();
    const profile = this.estimateStepProfile();

    const bootLines = [
      `[PyTorch 2.3.1+cu124] Launching ${model.name} (${model.paramsM}M params) on ${cfg.numGpus}x ${gpu.name}`,
      `[Config] precision=${cfg.precision}${cfg.precision === 'fp16' ? ` (GradScaler=${cfg.gradScaler})` : ''} | batch=${cfg.batchSize} x accum=${cfg.gradAccumSteps} x gpus=${cfg.numGpus} (eff_bs=${mem.effectiveBatchSize}) | lr=${cfg.lr} | opt=${cfg.optimizer}`,
      `[Memory] Estimated per-GPU VRAM: ${mem.totalGB.toFixed(2)} GB / ${mem.capacityGB.toFixed(1)} GB (trainable=${mem.trainableParamsM}M${cfg.lora ? ', LoRA' : ''}${cfg.gradCheckpointing ? ', GradCkpt' : ''}${cfg.zeroStage > 0 ? `, ZeRO-${cfg.zeroStage}` : ''})`,
    ];

    if (mem.oom) {
      this.status = 'oom';
      this.lastError = this._buildOomError(mem);
      this._gpus = this._buildIdleGpus();
      const errLines = [...bootLines, ...this.lastError.traceback.split('\n')];
      return {
        ok: false,
        errorType: 'oom',
        lines: errLines,
      };
    }

    this.status = 'running';
    this.epoch = 1;
    this.step = 0;
    this.stepInEpoch = 0;

    // Spin up virtual GPU processes
    this._gpus = this._gpus.map((g, idx) => ({
      ...g,
      pid: this._basePid + idx,
      vramUsedGB: mem.totalGB,
      memUtilPct: round((mem.totalGB / g.vramTotalGB) * 100, 1),
      utilPct: round(profile.gpuUtilPct * 0.65, 1),
      pstate: 'P0',
      clockMHz: gpu.baseClockMHz,
      powerW: round(gpu.idlePowerW + (gpu.tdpW - gpu.idlePowerW) * 0.45, 0),
      tempC: round(gpu.idleTempC + 10, 0),
    }));

    if (cfg.numGpus > 1) {
      bootLines.push(
        `[NCCL] Initialized DDP ProcessGroup world_size=${cfg.numGpus} over ${gpu.interconnect} (${gpu.interconnectGBs} GB/s)`
      );
    }
    if (profile.bottleneck === 'dataloader') {
      bootLines.push(
        `[Profiler Hint] DataLoader I/O accounts for ${round((profile.dataLoadMs / profile.totalStepMs) * 100, 0)}% of step time (num_workers=${cfg.numWorkers}, pin_memory=${cfg.pinMemory}).`
      );
    }

    return {
      ok: true,
      lines: bootLines,
    };
  }

  _computeLr(step, totalSteps) {
    const cfg = this._config;
    const warmupSteps = Math.floor(totalSteps * cfg.warmupRatio);
    if (warmupSteps > 0 && step <= warmupSteps) {
      return cfg.lr * (step / warmupSteps);
    }
    const progress = clamp((step - warmupSteps) / Math.max(1, totalSteps - warmupSteps), 0, 1);
    const minLr = cfg.lr * 0.05;
    if (cfg.scheduler === 'cosine') {
      return minLr + 0.5 * (cfg.lr - minLr) * (1 + Math.cos(Math.PI * progress));
    }
    if (cfg.scheduler === 'linear') {
      return cfg.lr * Math.max(0.05, 1 - 0.95 * progress);
    }
    if (cfg.scheduler === 'step') {
      const decays = Math.floor(progress * 3);
      return cfg.lr * Math.pow(0.3, decays);
    }
    return cfg.lr; // constant
  }

  stepTick() {
    if (this.status !== 'running') {
      return {
        done: this.status !== 'paused',
        event: this.status,
        progressLine: '',
        logLines: [],
        snapshot: this.getSnapshot(),
      };
    }

    const cfg = this._config;
    const gpu = GPU_PROFILES[cfg.gpuId];
    const model = MODEL_PROFILES[cfg.modelId];
    const totalSteps = cfg.epochs * cfg.stepsPerEpoch;

    this.step += 1;
    this.epoch = Math.min(cfg.epochs, Math.floor((this.step - 1) / cfg.stepsPerEpoch) + 1);
    this.stepInEpoch = ((this.step - 1) % cfg.stepsPerEpoch) + 1;

    const mem = this.estimateMemory();
    const profile = this.estimateStepProfile();
    this.elapsedSeconds += profile.totalStepMs / 1000;

    const currentLr = this._computeLr(this.step, totalSteps);
    const p = this.step / totalSteps;
    const logLines = [];

    // --- 1. Gradient Norm & Stability / NaN Dynamics ---
    const noise1 = (this._rng() - 0.5) * 2;
    const noise2 = (this._rng() - 0.5) * 2;
    const lrRatio = currentLr / model.safeLrMax;

    let rawGradNorm = (1.6 * Math.exp(-1.1 * p) + 0.35) * (0.75 + 0.45 * Math.min(lrRatio, 6));
    rawGradNorm *= 1 + 0.16 * noise1;

    // Early-step instability when warmup is missing at high LR
    if (this.step <= 18 && cfg.warmupRatio === 0 && lrRatio > 1.2) {
      rawGradNorm *= 1.6 + 0.35 * lrRatio;
    }

    // FP16 without GradScaler accumulates overflow risk dramatically under high LR
    const fp16Unscaled = cfg.precision === 'fp16' && !cfg.gradScaler;
    if (lrRatio > 1.35) {
      const unclippedMult = cfg.maxGradNorm <= 0 ? 1.85 : 0.75;
      const fp16Mult = fp16Unscaled ? 2.4 : cfg.precision === 'fp16' ? 1.15 : 0.9;
      this._instability += (lrRatio - 1.1) * 0.24 * unclippedMult * fp16Mult;
    } else if (fp16Unscaled && cfg.maxGradNorm <= 0 && lrRatio > 0.7) {
      this._instability += 0.16;
    } else {
      this._instability = Math.max(0, this._instability - 0.08);
    }

    if (this._instability > 0.5) {
      rawGradNorm *= Math.exp(Math.min(this._instability * 0.95, 9));
    }

    // Handle injected gradient spike
    let gradSpikeTriggered = false;
    if (this._gradSpikePending) {
      this._gradSpikePending = false;
      gradSpikeTriggered = true;
      rawGradNorm *= 48;
      if (cfg.maxGradNorm > 0 && !fp16Unscaled) {
        logLines.push(
          `[Step ${this.step}] ⚡ Gradient spike detected (raw_norm=${rawGradNorm.toFixed(1)}), safely clipped to ${cfg.maxGradNorm.toFixed(2)} by clip_grad_norm_.`
        );
      } else {
        this._instability += 6.5;
      }
    }

    // Determine if FP16 / numerical NaN overflow occurs BEFORE optimizer update
    const triggersNan =
      (fp16Unscaled && (rawGradNorm > 42 || this._instability >= 4.2)) ||
      (cfg.maxGradNorm <= 0 && rawGradNorm > 160) ||
      (currentLr > model.nanLrThreshold * 2.5 && this._instability >= 3.8) ||
      (gradSpikeTriggered && (cfg.maxGradNorm <= 0 || fp16Unscaled));

    if (triggersNan) {
      this.status = 'nan';
      this.lastError = this._buildNanError(this.step, rawGradNorm);
      this.metrics.trainLoss = NaN;
      this.metrics.valLoss = NaN;
      this.metrics.trainMetric = NaN;
      this.metrics.valMetric = NaN;
      this.metrics.lr = currentLr;
      this.metrics.gradNorm = NaN;
      this.metrics.maxGradNormSeen = Math.max(
        this.metrics.maxGradNormSeen,
        Number.isFinite(rawGradNorm) ? round(rawGradNorm, 2) : 9999
      );
      this.metrics.overfitGap = NaN;

      this.history.steps.push(this.step);
      this.history.trainLoss.push({ x: this.step, y: NaN });
      this.history.valLoss.push({ x: this.step, y: NaN });
      this.history.trainMetric.push({ x: this.step, y: NaN });
      this.history.valMetric.push({ x: this.step, y: NaN });
      this.history.lr.push({ x: this.step, y: currentLr });
      this.history.gradNorm.push({ x: this.step, y: NaN });
      this.history.gpuUtil.push({ x: this.step, y: 0 });
      this.history.throughput.push({ x: this.step, y: 0 });

      this._gpus = this._buildIdleGpus();
      logLines.push(...this.lastError.traceback.split('\n'));

      return {
        done: true,
        event: 'nan',
        progressLine: '',
        logLines,
        snapshot: this.getSnapshot(),
      };
    }

    // Apply gradient clipping when enabled
    const gradNorm =
      cfg.maxGradNorm > 0
        ? round(Math.min(rawGradNorm, cfg.maxGradNorm * (0.94 + 0.06 * Math.abs(noise1))), 3)
        : round(Math.max(0.05, rawGradNorm), 3);

    this.metrics.maxGradNormSeen = Math.max(this.metrics.maxGradNormSeen, gradNorm);

    // --- 2. Realistic Train / Val Loss & Overfitting Dynamics ---
    const idealLr = model.optimalLr * Math.sqrt(Math.max(1, mem.effectiveBatchSize) / 16);
    const logDist = Math.abs(Math.log10(Math.max(1e-7, cfg.lr) / idealLr));
    const lrQuality = Math.exp(-0.52 * logDist * logDist);
    const optQuality =
      cfg.optimizer === 'adamw' ? 1.0 : cfg.optimizer === 'adam' ? 0.96 : model.task === 'vision_cls' ? 0.94 : 0.84;
    const schedQuality = cfg.scheduler === 'cosine' ? 1.04 : cfg.scheduler === 'linear' ? 1.01 : cfg.scheduler === 'step' ? 0.99 : 0.93;
    const warmupBonus = cfg.warmupRatio >= 0.03 ? 1.02 : 0.94;
    const loraFactor = cfg.lora ? 0.96 : 1.0;

    const convergeSpeed = clamp(2.85 * lrQuality * optQuality * schedQuality * warmupBonus * loraFactor, 0.45, 3.6);
    const lossSpan = model.baseLoss - model.minLoss;

    // Small dataset + weak regularization produces textbook U-shaped Val Loss overfitting
    const smallDataFactor = clamp((6000 - cfg.datasetSize) / 4000, 0, 1.25);
    const wdPenalty = clamp(1 - cfg.weightDecay / 0.05, 0, 1);
    const dropPenalty = clamp(1 - cfg.dropout / 0.2, 0, 1);
    const schedOverfitPenalty = cfg.scheduler === 'constant' ? 0.45 : 0;
    const highLrOverfit = cfg.lr > model.optimalLr * 1.8 ? 0.25 : 0;
    const overfitStrength = smallDataFactor * (0.45 * wdPenalty + 0.45 * dropPenalty + schedOverfitPenalty + highLrOverfit);

    const baseTrainCurve = model.minLoss + lossSpan * Math.exp(-convergeSpeed * Math.pow(p, 0.86));
    const memorizationDrop = 0.20 * overfitStrength * Math.max(0, p - 0.18);
    const lossNoiseScale = 0.035 * Math.exp(-0.7 * p) + 0.012;
    const trainLoss = round(
      Math.max(0.08, baseTrainCurve - memorizationDrop + noise1 * lossNoiseScale),
      4
    );

    const naturalGap = 0.07 + 0.05 * smallDataFactor * Math.sqrt(p);
    const overfitRebound = 1.05 * overfitStrength * Math.pow(Math.max(0, p - 0.18), 1.42);
    // Too-high regularization slightly raises both train/val floor slightly
    const underfitPenalty = cfg.dropout > 0.55 ? (cfg.dropout - 0.55) * 0.9 : 0;
    const valLoss = round(
      Math.max(0.12, baseTrainCurve + naturalGap + overfitRebound + underfitPenalty + noise2 * lossNoiseScale * 0.9),
      4
    );

    const trainMetric = lossToMetric(model, trainLoss);
    const valMetric = lossToMetric(model, valLoss);
    const overfitGap = round(valLoss - trainLoss, 4);

    // --- 3. Smooth Per-GPU Telemetry Update ---
    const isThrottled = this._thermalThrottleTicks > 0;
    this._gpus = this._gpus.map((g, idx) => {
      const jitter = (this._rng() - 0.5) * 3.2;
      const targetUtil = clamp(profile.gpuUtilPct + jitter, 2, 99.6);
      const utilPct = round(g.utilPct * 0.35 + targetUtil * 0.65, 1);

      const loadRatio = utilPct / 100;
      const targetTemp = isThrottled
        ? gpu.maxTempC + 3 + (idx % 2) + this._rng() * 2
        : gpu.idleTempC + loadRatio * (gpu.maxTempC - gpu.idleTempC - 11) + (idx % 2);
      const tempC = round(g.tempC * 0.65 + targetTemp * 0.35, 0);

      const targetPower =
        gpu.idlePowerW + (gpu.tdpW - gpu.idlePowerW) * (0.25 + 0.72 * Math.pow(loadRatio, 0.85)) * (isThrottled ? 0.78 : 1.0);
      const powerW = round(clamp(g.powerW * 0.4 + targetPower * 0.6, gpu.idlePowerW, gpu.tdpW), 0);

      const targetClock = isThrottled
        ? gpu.baseClockMHz * 0.68
        : gpu.baseClockMHz + (gpu.boostClockMHz - gpu.baseClockMHz) * loadRatio;
      const clockMHz = round(g.clockMHz * 0.4 + targetClock * 0.6, 0);

      const fanPct = gpu.hasFan ? round(clamp(30 + (tempC - 35) * 1.15, 30, 95), 0) : null;
      return {
        ...g,
        pid: this._basePid + idx,
        utilPct,
        vramUsedGB: mem.totalGB,
        memUtilPct: round((mem.totalGB / g.vramTotalGB) * 100, 1),
        tempC,
        powerW,
        clockMHz,
        fanPct,
        pstate: 'P0',
        throttled: isThrottled,
      };
    });

    // Decrement active temporary fault timers
    if (this._thermalThrottleTicks > 0) this._thermalThrottleTicks -= 1;
    if (this._dataloaderStallTicks > 0) this._dataloaderStallTicks -= 1;

    // Rolling averages
    this._utilSum += profile.gpuUtilPct;
    this._throughputSum += profile.throughputSamplesPerSec;
    this._sampleCount += 1;

    // Update metrics snapshot
    this.metrics.trainLoss = trainLoss;
    this.metrics.valLoss = valLoss;
    this.metrics.trainMetric = trainMetric;
    this.metrics.valMetric = valMetric;
    this.metrics.lr = currentLr;
    this.metrics.gradNorm = gradNorm;
    this.metrics.overfitGap = overfitGap;
    this.metrics.avgGpuUtilPct = round(this._utilSum / this._sampleCount, 1);
    this.metrics.avgThroughput = round(this._throughputSum / this._sampleCount, 1);

    if (this.metrics.bestValLoss === null || valLoss < this.metrics.bestValLoss) {
      this.metrics.bestValLoss = valLoss;
      this.metrics.bestValMetric = valMetric;
    }

    // Record history points
    this.history.steps.push(this.step);
    this.history.trainLoss.push({ x: this.step, y: trainLoss });
    this.history.valLoss.push({ x: this.step, y: valLoss });
    this.history.trainMetric.push({ x: this.step, y: trainMetric });
    this.history.valMetric.push({ x: this.step, y: valMetric });
    this.history.lr.push({ x: this.step, y: currentLr });
    this.history.gradNorm.push({ x: this.step, y: gradNorm });
    this.history.gpuUtil.push({ x: this.step, y: profile.gpuUtilPct });
    this.history.throughput.push({ x: this.step, y: profile.throughputSamplesPerSec });

    // Authentic tqdm progress bar
    const epochPct = Math.round((this.stepInEpoch / cfg.stepsPerEpoch) * 100);
    const bar = makeProgressBar(epochPct, 18);
    const stepsLeft = totalSteps - this.step;
    const etaSec = (stepsLeft * profile.totalStepMs) / 1000;
    const itPerSec = (1000 / Math.max(1, profile.totalStepMs)).toFixed(2);
    const metricDisplay = `${model.metricName}=${valMetric}${model.metricUnit}`;
    const progressLine = `Epoch ${this.epoch}/${cfg.epochs}: ${String(epochPct).padStart(3)}% |${bar}| ${this.stepInEpoch}/${cfg.stepsPerEpoch} [${formatDuration(this.elapsedSeconds)}<${formatDuration(etaSec)}, ${itPerSec}it/s, loss=${trainLoss.toFixed(3)}, ${metricDisplay}, lr=${currentLr.toExponential(1)}, gnorm=${gradNorm.toFixed(2)}]`;

    // Epoch summary log
    let event = 'step';
    if (this.stepInEpoch === cfg.stepsPerEpoch) {
      event = 'epoch_end';
      logLines.push(
        `[Epoch ${this.epoch}/${cfg.epochs}] train_loss=${trainLoss.toFixed(4)} | val_loss=${valLoss.toFixed(4)} | val_${model.metricName.toLowerCase()}=${valMetric}${model.metricUnit} | gpu_util=${profile.gpuUtilPct}% | throughput=${profile.throughputSamplesPerSec} samples/s`
      );
    }

    let done = false;
    if (this.step >= totalSteps) {
      done = true;
      event = 'completed';
      this.status = 'completed';
      this._gpus = this._gpus.map((g) => ({
        ...g,
        pid: null,
        utilPct: 0,
        pstate: 'P8',
        powerW: gpu.idlePowerW,
        throttled: false,
      }));
      logLines.push(
        `[Done] Training completed in ${this.elapsedSeconds.toFixed(1)}s (${totalSteps} steps). Best Val Loss: ${this.metrics.bestValLoss.toFixed(4)} | Best ${model.metricName}: ${this.metrics.bestValMetric}${model.metricUnit}.`
      );
    }

    return {
      done,
      event,
      progressLine,
      logLines,
      snapshot: this.getSnapshot(),
    };
  }

  pause() {
    if (this.status === 'running') {
      this.status = 'paused';
      this._gpus = this._gpus.map((g) => ({
        ...g,
        utilPct: 0,
        powerW: GPU_PROFILES[this._config.gpuId].idlePowerW + 12,
        pstate: 'P2',
      }));
      return { ok: true, status: this.status };
    }
    return { ok: false, status: this.status };
  }

  resume() {
    if (this.status === 'paused') {
      this.status = 'running';
      return { ok: true, status: this.status };
    }
    return { ok: false, status: this.status };
  }

  stop() {
    const wasActive = this.status === 'running' || this.status === 'paused';
    this.status = 'stopped';
    this._gpus = this._buildIdleGpus();
    return {
      ok: true,
      wasActive,
      lines: wasActive
        ? ['^C', `KeyboardInterrupt: Training stopped cleanly at step ${this.step}. Releasing CUDA memory...`]
        : ['No active training process to stop.'],
    };
  }

  reset(newConfig) {
    if (newConfig) {
      this._config = sanitizeConfig(newConfig);
    }
    this._initState();
    return this.getSnapshot();
  }

  injectFault(faultType) {
    const valid = ['oom_spike', 'grad_spike', 'thermal_throttle', 'dataloader_stall'];
    if (!valid.includes(faultType)) {
      return {
        ok: false,
        faultType,
        lines: [`Unknown fault type "${faultType}". Supported: ${valid.join(', ')}`],
        snapshot: this.getSnapshot(),
      };
    }

    if (faultType === 'oom_spike') {
      const mem = this.estimateMemory();
      const spikedMem = {
        ...mem,
        totalGB: round(Math.max(mem.capacityGB + 4.8, mem.totalGB + 6.4), 2),
        oom: true,
        headroomGB: round(mem.capacityGB - Math.max(mem.capacityGB + 4.8, mem.totalGB + 6.4), 2),
        breakdown: {
          ...mem.breakdown,
          activationsGB: round(mem.breakdown.activationsGB + 6.4, 2),
        },
      };
      this.status = 'oom';
      this.lastError = this._buildOomError(
        spikedMem,
        'Injected Fault: Sudden long-sequence batch / CUDA allocator fragmentation spike (+6.40 GiB).'
      );
      this._gpus = this._buildIdleGpus();
      return {
        ok: true,
        faultType,
        lines: [
          `[Fault Injected] OOM Spike triggered! Dynamic tensor allocation burst exceeded VRAM capacity.`,
          ...this.lastError.traceback.split('\n'),
        ],
        snapshot: this.getSnapshot(),
      };
    }

    if (faultType === 'grad_spike') {
      this._gradSpikePending = true;
      return {
        ok: true,
        faultType,
        lines: [
          `[Fault Injected] Corrupted batch gradient spike queued for next training step (max_grad_norm=${this._config.maxGradNorm}, precision=${this._config.precision}).`,
        ],
        snapshot: this.getSnapshot(),
      };
    }

    if (faultType === 'thermal_throttle') {
      this._thermalThrottleTicks = 12;
      return {
        ok: true,
        faultType,
        lines: [
          `[Fault Injected] GPU Thermal Throttling active for 12 steps (SW Thermal Slowdown: Temp > 85°C, Clocks -32%).`,
        ],
        snapshot: this.getSnapshot(),
      };
    }

    // dataloader_stall
    this._dataloaderStallTicks = 10;
    return {
      ok: true,
      faultType,
      lines: [
        `[Fault Injected] NFS / Disk I/O DataLoader Stall active for 10 steps (+145ms data fetch latency).`,
      ],
      snapshot: this.getSnapshot(),
    };
  }

  getSnapshot() {
    const cfg = this.getConfig();
    const totalSteps = cfg.epochs * cfg.stepsPerEpoch;
    const memory = this.estimateMemory();
    const profile = this.estimateStepProfile();
    const progressPct = totalSteps > 0 ? round((this.step / totalSteps) * 100, 1) : 0;
    const etaSeconds =
      this.status === 'running' || this.status === 'paused'
        ? round(((totalSteps - this.step) * profile.totalStepMs) / 1000, 1)
        : 0;

    return {
      status: this.status,
      config: cfg,
      epoch: this.epoch,
      step: this.step,
      stepInEpoch: this.stepInEpoch,
      totalSteps,
      progressPct,
      etaSeconds,
      elapsedSeconds: round(this.elapsedSeconds, 1),
      memory,
      profile,
      gpus: this._gpus.map((g) => ({ ...g })),
      metrics: { ...this.metrics },
      history: {
        steps: [...this.history.steps],
        trainLoss: [...this.history.trainLoss],
        valLoss: [...this.history.valLoss],
        trainMetric: [...this.history.trainMetric],
        valMetric: [...this.history.valMetric],
        lr: [...this.history.lr],
        gradNorm: [...this.history.gradNorm],
        gpuUtil: [...this.history.gpuUtil],
        throughput: [...this.history.throughput],
      },
      lastError: this.lastError
        ? {
            ...this.lastError,
            suggestions: (this.lastError.suggestions || []).map((s) => ({ ...s })),
          }
        : null,
      activeFaults: {
        thermalThrottleTicks: this._thermalThrottleTicks,
        dataloaderStallTicks: this._dataloaderStallTicks,
        gradSpikePending: this._gradSpikePending,
      },
    };
  }

  formatNvidiaSmi() {
    const gpuProfile = GPU_PROFILES[this._config.gpuId];
    const nowStr = new Date().toUTCString().replace('GMT', 'UTC');
    const lines = [
      nowStr,
      `+-----------------------------------------------------------------------------------------+`,
      `| NVIDIA-SMI ${gpuProfile.driverVersion}       Driver Version: ${gpuProfile.driverVersion}       CUDA Version: ${gpuProfile.cudaVersion}     |`,
      `|-----------------------------------------+------------------------+----------------------+`,
      `| GPU  Name                 Persistence-M | Bus-Id          Disp.A | Volatile Uncorr. ECC |`,
      `| Fan  Temp   Perf          Pwr:Usage/Cap |           Memory-Usage | GPU-Util  Compute M. |`,
      `|=========================================+========================+======================|`,
    ];

    for (const g of this._gpus) {
      const idxStr = String(g.index).padStart(3);
      const nameStr = g.name.slice(0, 26).padEnd(26);
      const fanStr = g.fanPct === null ? 'N/A' : `${String(Math.round(g.fanPct)).padStart(2)}%`;
      const tempStr = `${String(Math.round(g.tempC)).padStart(2)}C`;
      const pstateStr = g.pstate.padEnd(4);
      const pwrStr = `${String(Math.round(g.powerW)).padStart(3)}W / ${String(Math.round(g.tdpW)).padStart(3)}W`;
      const memUsedMiB = Math.round(g.vramUsedGB * 1024);
      const memTotalMiB = Math.round(g.vramTotalGB * 1024);
      const memStr = `${String(memUsedMiB).padStart(5)}MiB / ${String(memTotalMiB).padStart(5)}MiB`;
      const utilStr = `${String(Math.round(g.utilPct)).padStart(3)}%`;

      lines.push(`| ${idxStr}  ${nameStr}   On   | ${g.pciBusId} Off |                    0 |`);
      lines.push(`| ${fanStr.padStart(3)}  ${tempStr}    ${pstateStr}          ${pwrStr.padStart(12)} | ${memStr.padStart(20)}   |     ${utilStr}      Default |`);
      lines.push(`+-----------------------------------------+------------------------+----------------------+`);
    }

    lines.push(``);
    lines.push(`+-----------------------------------------------------------------------------------------+`);
    lines.push(`| Processes:                                                                              |`);
    lines.push(`|  GPU   GI   CI        PID   Type   Process name                              GPU Memory |`);
    lines.push(`|        ID   ID                                                               Usage      |`);
    lines.push(`|=========================================================================================|`);

    const activeProcs = this._gpus.filter((g) => g.pid !== null);
    if (activeProcs.length === 0) {
      lines.push(`|  No running processes found                                                             |`);
    } else {
      const procName = this._commandStr.slice(0, 41).padEnd(41);
      for (const g of activeProcs) {
        const memMiB = `${Math.round(g.vramUsedGB * 1024)}MiB`.padStart(10);
        lines.push(
          `|  ${String(g.index).padStart(3)}   N/A  N/A   ${String(g.pid).padStart(8)}      C   ${procName} ${memMiB} |`
        );
      }
    }
    lines.push(`+-----------------------------------------------------------------------------------------+`);
    return lines.join('\n');
  }

  _formatNvtop() {
    const profile = this.estimateStepProfile();
    const lines = [
      `NVTOP Snapshot — ${this._config.numGpus}x ${GPU_PROFILES[this._config.gpuId].shortName} | Status: ${this.status.toUpperCase()} | Bottleneck: ${profile.bottleneck}`,
      `─────────────────────────────────────────────────────────────────────────────`,
    ];
    for (const g of this._gpus) {
      const utilBar = makeProgressBar(g.utilPct, 16);
      const memBar = makeProgressBar(g.memUtilPct, 16);
      lines.push(
        `GPU ${g.index} | Util [${utilBar}] ${String(Math.round(g.utilPct)).padStart(3)}% | VRAM [${memBar}] ${g.vramUsedGB.toFixed(1)}/${g.vramTotalGB}GB | ${Math.round(g.tempC)}°C | ${Math.round(g.powerW)}W | ${Math.round(g.clockMHz)}MHz`
      );
    }
    lines.push(`─────────────────────────────────────────────────────────────────────────────`);
    lines.push(
      `Step: ${profile.totalStepMs.toFixed(1)}ms (Data ${profile.dataLoadMs}ms | Fwd ${profile.forwardMs}ms | Bwd ${profile.backwardMs}ms | Comm ${profile.commMs}ms | Opt ${profile.optimMs}ms) | MFU: ${profile.mfuPct}% | Throughput: ${profile.throughputSamplesPerSec} samples/s`
    );
    return lines;
  }

  _parseCliFlags(tokens) {
    const patch = {};
    const warnings = [];
    const flagMap = {
      '--gpu': 'gpuId',
      '--gpu-id': 'gpuId',
      '--num-gpus': 'numGpus',
      '--gpus': 'numGpus',
      '--model': 'modelId',
      '--model-id': 'modelId',
      '--precision': 'precision',
      '--batch-size': 'batchSize',
      '--batch_size': 'batchSize',
      '-b': 'batchSize',
      '--grad-accum': 'gradAccumSteps',
      '--grad-accum-steps': 'gradAccumSteps',
      '--grad_accum_steps': 'gradAccumSteps',
      '--epochs': 'epochs',
      '--steps-per-epoch': 'stepsPerEpoch',
      '--lr': 'lr',
      '--learning-rate': 'lr',
      '--warmup-ratio': 'warmupRatio',
      '--warmup_ratio': 'warmupRatio',
      '--scheduler': 'scheduler',
      '--optimizer': 'optimizer',
      '--weight-decay': 'weightDecay',
      '--weight_decay': 'weightDecay',
      '--dropout': 'dropout',
      '--max-grad-norm': 'maxGradNorm',
      '--max_grad_norm': 'maxGradNorm',
      '--zero-stage': 'zeroStage',
      '--zero_stage': 'zeroStage',
      '--num-workers': 'numWorkers',
      '--num_workers': 'numWorkers',
      '--dataset-size': 'datasetSize',
      '--seed': 'seed',
    };
    const boolTrueFlags = {
      '--grad-checkpointing': 'gradCheckpointing',
      '--grad_checkpointing': 'gradCheckpointing',
      '--lora': 'lora',
      '--grad-scaler': 'gradScaler',
      '--grad_scaler': 'gradScaler',
      '--pin-memory': 'pinMemory',
      '--pin_memory': 'pinMemory',
    };
    const boolFalseFlags = {
      '--no-grad-checkpointing': 'gradCheckpointing',
      '--no-lora': 'lora',
      '--no-grad-scaler': 'gradScaler',
      '--no-pin-memory': 'pinMemory',
    };

    for (let i = 0; i < tokens.length; i++) {
      let tok = tokens[i];
      let inlineVal = null;
      if (tok.includes('=')) {
        const idx = tok.indexOf('=');
        inlineVal = tok.slice(idx + 1);
        tok = tok.slice(0, idx);
      }

      if (boolTrueFlags[tok]) {
        const key = boolTrueFlags[tok];
        patch[key] = inlineVal === null ? true : !['false', '0', 'no'].includes(inlineVal.toLowerCase());
        continue;
      }
      if (boolFalseFlags[tok]) {
        patch[boolFalseFlags[tok]] = false;
        continue;
      }
      if (flagMap[tok]) {
        const key = flagMap[tok];
        const rawVal = inlineVal !== null ? inlineVal : tokens[++i];
        if (rawVal === undefined) {
          warnings.push(`Missing value for flag ${tok}`);
          continue;
        }
        if (['gpuId', 'modelId', 'precision', 'scheduler', 'optimizer'].includes(key)) {
          patch[key] = rawVal.toLowerCase();
        } else {
          const num = Number(rawVal);
          if (Number.isFinite(num)) {
            patch[key] = num;
          } else {
            warnings.push(`Invalid numeric value "${rawVal}" for ${tok}`);
          }
        }
        continue;
      }
      if (tok.startsWith('-')) {
        warnings.push(`Ignored unrecognized flag: ${tok}`);
      }
    }
    return { patch, warnings };
  }

  execCommand(cmdLine) {
    const trimmed = String(cmdLine ?? '').trim();
    if (!trimmed) {
      return { ok: true, lines: [] };
    }

    const tokens = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    const cleaned = tokens.map((t) => t.replace(/^["']|["']$/g, ''));
    const cmd = cleaned[0];

    if (cmd === 'clear') {
      return { ok: true, clear: true, lines: [] };
    }

    if (cmd === 'help') {
      return {
        ok: true,
        lines: [
          '可用 GPU 训练终端命令:',
          '  nvidia-smi                                  查看实时 GPU 状态、显存与进程表',
          '  nvtop                                       查看单步 Profiler 耗时与 GPU 利用率条',
          '  python train.py [flags...]                  使用当前或自定义参数启动训练',
          '    常用参数: --precision bf16|fp16|fp32  --batch-size N  --grad-accum N  --lr 3e-4',
          '             --lora  --grad-checkpointing  --grad-scaler  --max-grad-norm 1.0',
          '             --num-workers 8  --pin-memory  --weight-decay 0.05  --dropout 0.2',
          '             --scheduler cosine|linear|constant  --zero-stage 0|1|2|3',
          '  torchrun --nproc_per_node=N train.py [...]  启动 N 卡 DDP 分布式训练 (N=1..8)',
          '  kill                                        停止当前正在运行的训练进程',
          '  cat train.py                                查看当前生成的 PyTorch 训练脚本',
          '  ls                                          列出当前训练工作目录文件',
          '  clear                                       清空终端输出',
        ],
      };
    }

    if (cmd === 'ls') {
      const detailed = cleaned.includes('-l') || cleaned.includes('-la') || cleaned.includes('-al');
      if (detailed) {
        return {
          ok: true,
          lines: [
            'total 36',
            'drwxr-xr-x  2 ml-engineer ml  4096 Dec  2 13:10 checkpoints/',
            'drwxr-xr-x  2 ml-engineer ml  4096 Dec  2 13:10 configs/',
            'drwxr-xr-x  2 ml-engineer ml  4096 Dec  2 13:10 dataset/',
            'drwxr-xr-x  2 ml-engineer ml  4096 Dec  2 13:10 logs/',
            '-rw-r--r--  1 ml-engineer ml   412 Dec  2 13:10 requirements.txt',
            '-rw-r--r--  1 ml-engineer ml  2340 Dec  2 13:15 train.py',
          ],
        };
      }
      return {
        ok: true,
        lines: ['checkpoints/  configs/  dataset/  logs/  requirements.txt  train.py'],
      };
    }

    if (cmd === 'cat') {
      const file = cleaned[1];
      if (!file) {
        return { ok: false, lines: ['cat: missing file operand (try: cat train.py)'] };
      }
      if (file === 'train.py' || file === './train.py') {
        return { ok: true, lines: buildTrainPy(this._config).split('\n') };
      }
      if (file === 'requirements.txt') {
        return {
          ok: true,
          lines: ['torch==2.3.1+cu124', 'transformers==4.41.2', 'peft==0.11.1', 'deepspeed==0.14.2', 'tqdm==4.66.4'],
        };
      }
      return { ok: false, lines: [`cat: ${file}: No such file or directory`] };
    }

    if (cmd === 'nvidia-smi') {
      if (cleaned.includes('-L')) {
        const gpu = GPU_PROFILES[this._config.gpuId];
        return {
          ok: true,
          lines: this._gpus.map(
            (g) => `GPU ${g.index}: ${gpu.name} (UUID: GPU-9f4a21c0-000${g.index}-4b8e-a12d-77e01f3c00${g.index}a)`
          ),
        };
      }
      return { ok: true, lines: this.formatNvidiaSmi().split('\n') };
    }

    if (cmd === 'nvtop') {
      return { ok: true, lines: this._formatNvtop() };
    }

    if (cmd === 'kill' || cmd === 'pkill') {
      const res = this.stop();
      return { ok: true, action: 'stop', lines: res.lines };
    }

    if (cmd === 'python' || cmd === 'python3') {
      const scriptIdx = cleaned.findIndex((t, i) => i > 0 && t.endsWith('.py'));
      if (scriptIdx === -1 || !cleaned[scriptIdx].endsWith('train.py')) {
        return {
          ok: false,
          lines: [`python: can't open file '${cleaned[1] || ''}': [Errno 2] No such file or directory (try: python train.py)`],
        };
      }
      const { patch, warnings } = this._parseCliFlags(cleaned.slice(scriptIdx + 1));
      if (Object.keys(patch).length > 0) {
        this.updateConfig(patch);
      }
      const startRes = this.start(trimmed);
      const warnLines = warnings.map((w) => `[Warning] ${w}`);
      return {
        ok: startRes.ok,
        action: startRes.ok ? 'start' : 'error',
        errorType: startRes.errorType,
        lines: [...warnLines, ...startRes.lines],
      };
    }

    if (cmd === 'torchrun') {
      let nproc = this._config.numGpus;
      const remaining = [];
      for (let i = 1; i < cleaned.length; i++) {
        const tok = cleaned[i];
        if (tok.startsWith('--nproc_per_node=') || tok.startsWith('--nproc-per-node=')) {
          const val = Number(tok.split('=')[1]);
          if (Number.isFinite(val)) nproc = clamp(Math.round(val), 1, 8);
        } else if (tok === '--nproc_per_node' || tok === '--nproc-per-node') {
          const val = Number(cleaned[++i]);
          if (Number.isFinite(val)) nproc = clamp(Math.round(val), 1, 8);
        } else {
          remaining.push(tok);
        }
      }
      const scriptIdx = remaining.findIndex((t) => t.endsWith('train.py'));
      if (scriptIdx === -1) {
        return {
          ok: false,
          lines: ['torchrun: missing training script (example: torchrun --nproc_per_node=4 train.py)'],
        };
      }
      const { patch, warnings } = this._parseCliFlags(remaining.slice(scriptIdx + 1));
      this.updateConfig({ ...patch, numGpus: nproc });
      const startRes = this.start(trimmed);
      const warnLines = warnings.map((w) => `[Warning] ${w}`);
      return {
        ok: startRes.ok,
        action: startRes.ok ? 'start' : 'error',
        errorType: startRes.errorType,
        lines: [
          `[torchrun] Spawning ${nproc} distributed worker process(es) (MASTER_ADDR=127.0.0.1:29500)...`,
          ...warnLines,
          ...startRes.lines,
        ],
      };
    }

    return {
      ok: false,
      lines: [`bash: ${cmd}: command not found (输入 help 查看可用命令)`],
    };
  }

  getCompletions(partialInput) {
    const input = String(partialInput ?? '');
    const trimmed = input.trimStart();

    const baseCommands = [
      'nvidia-smi',
      'nvtop',
      'python train.py',
      'torchrun --nproc_per_node=4 train.py',
      'cat train.py',
      'kill',
      'ls',
      'clear',
      'help',
    ];

    if (!trimmed) return baseCommands;

    // Flag completion after python train.py or torchrun ... train.py
    if ((trimmed.startsWith('python ') || trimmed.startsWith('torchrun ')) && trimmed.includes('train.py')) {
      const parts = trimmed.split(/\s+/);
      const last = input.endsWith(' ') ? '' : parts[parts.length - 1];
      const prefix = input.endsWith(' ') ? input : input.slice(0, input.length - last.length);
      const flags = [
        '--precision bf16',
        '--precision fp16',
        '--precision fp32',
        '--batch-size ',
        '--grad-accum ',
        '--lr ',
        '--warmup-ratio ',
        '--scheduler cosine',
        '--optimizer adamw',
        '--weight-decay ',
        '--dropout ',
        '--max-grad-norm 1.0',
        '--lora',
        '--grad-checkpointing',
        '--grad-scaler',
        '--zero-stage 2',
        '--num-workers 8',
        '--pin-memory',
      ];
      return flags
        .filter((f) => f.startsWith(last))
        .map((f) => `${prefix}${f}`);
    }

    return baseCommands.filter((c) => c.startsWith(trimmed));
  }
}
