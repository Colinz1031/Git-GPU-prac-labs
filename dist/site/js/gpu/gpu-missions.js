/**
 * GPU Training Simulator — 5 Fault-Diagnosis Missions + Free Sandbox,
 * PyTorch `train.py` Generator & Safe Pure-Regex Parser, and Mission Evaluator.
 * Zero external dependencies. NEVER uses eval() or Function().
 */

import {
  DEFAULT_CONFIG,
  GPU_PROFILES,
  MODEL_PROFILES,
  buildTrainPy,
  sanitizeConfig,
} from './gpu-engine.js';

export const GPU_MISSIONS = [
  {
    id: 'oom_rescue',
    index: 1,
    isSandbox: false,
    title: '显存爆炸救援 (CUDA OOM)',
    shortTitle: '显存爆炸救援',
    category: '显存优化',
    difficulty: '入门',
    badge: 'OOM',
    symptom:
      '在单卡 RTX 4090 (24 GB) 上以 FP32 全量微调 LLaMA-7B，启动瞬间直接抛出 torch.cuda.OutOfMemoryError（单卡显存需求超过 140 GB）。',
    description:
      '在保持单卡 RTX 4090 与 LLaMA-7B 模型不变的前提下，组合使用 BF16 混合精度、LoRA 微调、Gradient Checkpointing 与梯度累积，将单卡显存压进 24 GB 以内，保持 Effective Batch Size ≥ 8 并顺利跑完训练。',
    hints: [
      '先看单卡显存分解条：FP32 下 6.7B 模型的权重 (25GB)、梯度 (25GB) 与 AdamW 优化器状态 (50GB) 远超 24GB。',
      '切换到 BF16 可将权重减半至 ~12.6GB；开启 LoRA 冻结主干后，梯度与优化器状态会从 ~88GB 骤降至 <0.6GB！',
      '开启 Gradient Checkpointing 压缩激活值，并将 Batch Size 调小（如 2）配合 Grad Accum（如 4），即可维持 Effective Batch Size = 8 且显存安全。',
    ],
    recommendedCmd:
      'python train.py --precision bf16 --lora --grad-checkpointing --batch-size 2 --grad-accum 4',
    initialConfig: sanitizeConfig({
      gpuId: 'rtx4090',
      numGpus: 1,
      modelId: 'llama_7b',
      precision: 'fp32',
      gradScaler: false,
      batchSize: 8,
      gradAccumSteps: 1,
      epochs: 3,
      stepsPerEpoch: 20,
      lr: 2e-4,
      warmupRatio: 0.1,
      scheduler: 'cosine',
      optimizer: 'adamw',
      weightDecay: 0.01,
      dropout: 0.05,
      maxGradNorm: 1.0,
      gradCheckpointing: false,
      lora: false,
      zeroStage: 0,
      numWorkers: 4,
      pinMemory: true,
      datasetSize: 4000,
      speedMultiplier: 3,
      seed: 101,
    }),
  },
  {
    id: 'nan_explosion',
    index: 2,
    isSandbox: false,
    title: '梯度爆炸与 FP16 NaN 排障',
    shortTitle: 'FP16 NaN 排障',
    category: '数值稳定',
    difficulty: '进阶',
    badge: 'NaN',
    symptom:
      '训练 GPT-2 Medium 时使用了无 GradScaler 的 FP16 精度、过高的学习率 (5e-3)，且关闭了 Warmup 与梯度裁剪，运行十几步后梯度剧烈飙升、Loss 直接发散为 NaN！',
    description:
      '定位并修复引发梯度爆炸与 FP16 数值上溢的根因（如切换 BF16 或开启 GradScaler、降低学习率、启用 Warmup 与梯度裁剪），使 GPT-2 Medium 稳定完成训练并将验证集 PPL 压低至 45 以下。',
    hints: [
      'FP16 的最大表示范围仅 65504，不开启 GradScaler 且学习率过高时，梯度极易上溢变为 Inf/NaN。',
      '建议切换为 BF16（或 FP16 + GradScaler），将 lr 降至 2e-4 ~ 5e-4 区间。',
      '同时设置 warmup_ratio ≥ 0.05、scheduler = cosine、max_grad_norm = 1.0，可彻底消除早期梯度尖峰。',
    ],
    recommendedCmd:
      'python train.py --precision bf16 --lr 3e-4 --warmup-ratio 0.1 --scheduler cosine --max-grad-norm 1.0',
    initialConfig: sanitizeConfig({
      gpuId: 'rtx4090',
      numGpus: 1,
      modelId: 'gpt2_medium',
      precision: 'fp16',
      gradScaler: false,
      batchSize: 8,
      gradAccumSteps: 2,
      epochs: 4,
      stepsPerEpoch: 25,
      lr: 5e-3,
      warmupRatio: 0,
      scheduler: 'constant',
      optimizer: 'adamw',
      weightDecay: 0.01,
      dropout: 0.1,
      maxGradNorm: 0,
      gradCheckpointing: true,
      lora: false,
      zeroStage: 0,
      numWorkers: 4,
      pinMemory: true,
      datasetSize: 8000,
      speedMultiplier: 3,
      seed: 202,
    }),
  },
  {
    id: 'dataloader_starvation',
    index: 3,
    isSandbox: false,
    title: 'GPU 算力饥饿排查 (DataLoader 瓶颈)',
    shortTitle: 'GPU 算力饥饿',
    category: 'IO 调优',
    difficulty: '进阶',
    badge: 'I/O',
    symptom:
      '昂贵的 A100-80GB 上训练 ResNet-50，GPU 利用率却长期徘徊在 35% 以下！Profiler 显示单步耗时绝大部分卡在 DataLoader I/O。',
    description:
      '在不增加 GPU 数量的前提下，排查并消除 CPU 数据加载与 Host-to-Device 拷贝瓶颈（调高 num_workers、开启 pin_memory、适度增大 Batch Size / 混合精度），让单卡 A100 利用率 ≥ 80% 且吞吐量 ≥ 750 samples/s，完成训练。',
    hints: [
      '打开 Step Profiler 观察黄色 DataLoader I/O 条：num_workers=0 意味着主进程同步解码图片，GPU 一直在干等！',
      '将 num_workers 调至 4~8 并开启 pin_memory=True（锁页内存异步 DMA 传输），可立即释放 GPU 算力。',
      '搭配增大 Batch Size（如 64）或开启 BF16 混合精度，可进一步将吞吐量推高至 1500~3000 samples/s。',
    ],
    recommendedCmd:
      'python train.py --num-workers 8 --pin-memory --batch-size 64 --precision bf16',
    initialConfig: sanitizeConfig({
      gpuId: 'a100_80g',
      numGpus: 1,
      modelId: 'resnet50',
      precision: 'fp32',
      gradScaler: false,
      batchSize: 16,
      gradAccumSteps: 1,
      epochs: 4,
      stepsPerEpoch: 25,
      lr: 1e-3,
      warmupRatio: 0.1,
      scheduler: 'cosine',
      optimizer: 'adamw',
      weightDecay: 0.01,
      dropout: 0.1,
      maxGradNorm: 1.0,
      gradCheckpointing: false,
      lora: false,
      zeroStage: 0,
      numWorkers: 0,
      pinMemory: false,
      datasetSize: 10000,
      speedMultiplier: 3,
      seed: 303,
    }),
  },
  {
    id: 'overfitting_cure',
    index: 4,
    isSandbox: false,
    title: '严重过拟合治理 (小样本泛化)',
    shortTitle: '严重过拟合治理',
    category: '正则调参',
    difficulty: '中级',
    badge: 'Overfit',
    symptom:
      '在仅 2000 张图片的小数据集上训练 ViT-Base，Train Loss 一路狂跌至 0.25 以下，Val Loss 却先降后升画出典型“U 型反弹曲线”，泛化差距超过 1.0！',
    description:
      '保持数据集规模 ≤ 2000 不变，通过引入 Weight Decay、Dropout、学习率衰减策略与合适学习率抑制记忆化，跑完训练后将 Val Loss 压至 ≤ 0.75 且泛化差距 (Val - Train) ≤ 0.30。',
    hints: [
      '当前 weight_decay=0、dropout=0、scheduler=constant 且 lr=8e-4 偏高，模型在小数据集上疯狂死记硬背。',
      '开启 Weight Decay (如 0.05 ~ 0.1) 与 Dropout (如 0.2)，并切换为 Cosine 学习率衰减 + 10% Warmup。',
      '将学习率微调回 ViT-Base 的舒适区 (2e-4 ~ 3e-4)，观察 Val Loss 曲线是否平稳收敛不再反弹。',
    ],
    recommendedCmd:
      'python train.py --weight-decay 0.05 --dropout 0.2 --scheduler cosine --warmup-ratio 0.1 --lr 2e-4',
    initialConfig: sanitizeConfig({
      gpuId: 'rtx4090',
      numGpus: 1,
      modelId: 'vit_base',
      precision: 'bf16',
      gradScaler: false,
      batchSize: 32,
      gradAccumSteps: 1,
      epochs: 8,
      stepsPerEpoch: 20,
      lr: 8e-4,
      warmupRatio: 0,
      scheduler: 'constant',
      optimizer: 'adamw',
      weightDecay: 0,
      dropout: 0,
      maxGradNorm: 1.0,
      gradCheckpointing: false,
      lora: false,
      zeroStage: 0,
      numWorkers: 4,
      pinMemory: true,
      datasetSize: 2000,
      speedMultiplier: 4,
      seed: 404,
    }),
  },
  {
    id: 'ddp_scaling',
    index: 5,
    isSandbox: false,
    title: '多卡 DDP 分布式加速',
    shortTitle: '多卡 DDP 加速',
    category: '分布式训练',
    difficulty: '挑战',
    badge: 'DDP',
    symptom:
      '单张 A100 以 FP32、Batch Size=4 训练 GPT-2 Medium，吞吐量不足 10 samples/s，训练耗时漫长且 Tensor Core 算力完全闲置。',
    description:
      '通过界面或终端命令 `torchrun --nproc_per_node=4 train.py` 扩展至 4 卡及以上 A100/H100 集群，结合 BF16 混合精度与合适 Batch Size / 学习率，将集群吞吐量提升至 ≥ 150 samples/s、GPU 利用率 ≥ 75%，并稳定收敛至 Val PPL ≤ 40。',
    hints: [
      '可以直接在下方终端执行 `torchrun --nproc_per_node=4 train.py --precision bf16 --batch-size 8 --lr 4e-4` 一键拉起 4 卡 DDP！',
      'A100 的 BF16 Tensor Core 峰值算力 (312 TFLOPS) 是 FP32 (19.5 TFLOPS) 的 16 倍，务必启用 BF16！',
      '多卡集群增大了全局 Effective Batch Size，适当将学习率调至 3e-4 ~ 5e-4 并使用 NVLink 集群 (A100/H100) 可保持低通信占比。',
    ],
    recommendedCmd:
      'torchrun --nproc_per_node=4 train.py --precision bf16 --batch-size 8 --lr 4e-4',
    initialConfig: sanitizeConfig({
      gpuId: 'a100_80g',
      numGpus: 1,
      modelId: 'gpt2_medium',
      precision: 'fp32',
      gradScaler: false,
      batchSize: 4,
      gradAccumSteps: 1,
      epochs: 4,
      stepsPerEpoch: 25,
      lr: 2e-4,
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
      datasetSize: 12000,
      speedMultiplier: 3,
      seed: 505,
    }),
  },
  {
    id: 'sandbox',
    index: 6,
    isSandbox: true,
    title: '自由训练沙盒 (Free Sandbox)',
    shortTitle: '自由训练沙盒',
    category: '自由探索',
    difficulty: '自由',
    badge: 'SANDBOX',
    symptom: '无预设故障限制。你可以自由搭配 RTX 4090 / A100 / H100 集群与任意模型，观察显存分解、Profiler 轨迹、故障注入与训练曲线变化。',
    description:
      '尝试切换不同 GPU 架构、开启 ZeRO Stage 1/2/3、注入热节流或梯度尖峰故障，或在 train.py 编辑器与终端命令行中实验各种超参组合。',
    hints: [
      '试试用 RTX 4090 x4 跑大模型观察 PCIe 通信瓶颈，再切到 A100/H100 感受 NVLink 差异。',
      '试试在运行中点击顶栏「注入故障」触发梯度尖峰，对比开启/关闭 max_grad_norm 的防护效果。',
    ],
    recommendedCmd: 'python train.py',
    initialConfig: sanitizeConfig({ ...DEFAULT_CONFIG }),
  },
];

/**
 * Generate an authentic, editable PyTorch train.py script from simulator config.
 */
export function generateTrainPy(config) {
  return buildTrainPy(config);
}

/**
 * Safely parse an edited train.py script into a validated simulator config.
 * Uses pure regex key-value extraction — NEVER eval() or Function().
 */
export function parseTrainPyConfig(code, currentConfig = DEFAULT_CONFIG) {
  const base = sanitizeConfig(currentConfig);
  const warnings = [];

  if (typeof code !== 'string' || !code.trim()) {
    return {
      ok: false,
      config: base,
      warnings: ['脚本内容为空，已保留当前配置。'],
      changedKeys: [],
    };
  }

  // Strip full-line comments while keeping inline code safely parseable
  const cleanedLines = code
    .split(/\r?\n/)
    .map((line) => {
      // Remove comment after # if outside quotes
      let inSingle = false;
      let inDouble = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (ch === '#' && !inSingle && !inDouble) return line.slice(0, i);
      }
      return line;
    });
  const text = cleanedLines.join('\n');

  // Map both snake_case and camelCase keys to canonical config fields
  const keyAliases = {
    gpu_id: 'gpuId',
    gpuId: 'gpuId',
    num_gpus: 'numGpus',
    numGpus: 'numGpus',
    model_id: 'modelId',
    modelId: 'modelId',
    precision: 'precision',
    grad_scaler: 'gradScaler',
    gradScaler: 'gradScaler',
    batch_size: 'batchSize',
    batchSize: 'batchSize',
    grad_accum_steps: 'gradAccumSteps',
    gradAccumSteps: 'gradAccumSteps',
    epochs: 'epochs',
    steps_per_epoch: 'stepsPerEpoch',
    stepsPerEpoch: 'stepsPerEpoch',
    lr: 'lr',
    learning_rate: 'lr',
    warmup_ratio: 'warmupRatio',
    warmupRatio: 'warmupRatio',
    scheduler: 'scheduler',
    optimizer: 'optimizer',
    weight_decay: 'weightDecay',
    weightDecay: 'weightDecay',
    dropout: 'dropout',
    max_grad_norm: 'maxGradNorm',
    maxGradNorm: 'maxGradNorm',
    grad_checkpointing: 'gradCheckpointing',
    gradCheckpointing: 'gradCheckpointing',
    lora: 'lora',
    zero_stage: 'zeroStage',
    zeroStage: 'zeroStage',
    num_workers: 'numWorkers',
    numWorkers: 'numWorkers',
    pin_memory: 'pinMemory',
    pinMemory: 'pinMemory',
    dataset_size: 'datasetSize',
    datasetSize: 'datasetSize',
    speed_multiplier: 'speedMultiplier',
    speedMultiplier: 'speedMultiplier',
    seed: 'seed',
  };

  const extracted = {};

  // 1. Extract dictionary entries: "key": value  or  'key': value
  const dictEntryRe = /["']([a-zA-Z_][a-zA-Z0-9_]*)["']\s*:\s*([^,\n}\]]+)/g;
  let match;
  while ((match = dictEntryRe.exec(text)) !== null) {
    const rawKey = match[1];
    const canonical = keyAliases[rawKey];
    if (canonical) {
      extracted[canonical] = match[2].trim();
    }
  }

  // 2. Fallback: top-level or argument assignments like `batch_size = 32` (only if not already in CONFIG dict)
  const assignRe = /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([a-zA-Z0-9_.+-]+|["'][^"']*["'])/g;
  while ((match = assignRe.exec(text)) !== null) {
    const rawKey = match[1];
    const canonical = keyAliases[rawKey];
    if (canonical && extracted[canonical] === undefined) {
      const val = match[2].trim();
      // Skip references to CONFIG[...] or variables like `cfg["..."]`
      if (!val.startsWith('CONFIG') && !val.startsWith('cfg')) {
        extracted[canonical] = val;
      }
    }
  }

  if (Object.keys(extracted).length === 0) {
    return {
      ok: false,
      config: base,
      warnings: ['未在代码中解析到可识别的 CONFIG 参数项，已保留当前配置。'],
      changedKeys: [],
    };
  }

  const next = { ...base };

  const parseString = (raw) => {
    const m = raw.match(/^["']([^"']+)["']$/);
    return m ? m[1].trim() : null;
  };

  const parseBool = (raw) => {
    const clean = raw.replace(/^["']|["']$/g, '').trim().toLowerCase();
    if (clean === 'true' || clean === '1') return true;
    if (clean === 'false' || clean === '0') return false;
    return null;
  };

  const parseNum = (raw) => {
    const clean = raw.replace(/_/g, '').trim();
    if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(clean)) return null;
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  };

  const enumRules = {
    gpuId: Object.keys(GPU_PROFILES),
    modelId: Object.keys(MODEL_PROFILES),
    precision: ['fp32', 'fp16', 'bf16'],
    scheduler: ['cosine', 'linear', 'constant', 'step'],
    optimizer: ['adamw', 'adam', 'sgd'],
  };

  const boolFields = new Set(['gradScaler', 'gradCheckpointing', 'lora', 'pinMemory']);

  const numericBounds = {
    numGpus: { min: 1, max: 8, integer: true },
    batchSize: { min: 1, max: 512, integer: true },
    gradAccumSteps: { min: 1, max: 64, integer: true },
    epochs: { min: 1, max: 50, integer: true },
    stepsPerEpoch: { min: 5, max: 200, integer: true },
    lr: { min: 1e-7, max: 1.0, integer: false },
    warmupRatio: { min: 0, max: 0.5, integer: false },
    weightDecay: { min: 0, max: 1.0, integer: false },
    dropout: { min: 0, max: 0.8, integer: false },
    maxGradNorm: { min: 0, max: 100, integer: false },
    zeroStage: { min: 0, max: 3, integer: true },
    numWorkers: { min: 0, max: 32, integer: true },
    datasetSize: { min: 100, max: 1000000, integer: true },
    speedMultiplier: { min: 0.5, max: 20, integer: false },
    seed: { min: 0, max: 9999999, integer: true },
  };

  for (const [key, rawVal] of Object.entries(extracted)) {
    if (enumRules[key]) {
      const str = parseString(rawVal);
      if (!str || !enumRules[key].includes(str)) {
        warnings.push(
          `参数 ${key} 的值 ${rawVal} 无效（可选: ${enumRules[key].join(' / ')}），已保留原值 "${base[key]}"。`
        );
      } else {
        next[key] = str;
      }
      continue;
    }

    if (boolFields.has(key)) {
      const b = parseBool(rawVal);
      if (b === null) {
        warnings.push(`参数 ${key} 的布尔值 ${rawVal} 无效（请使用 True/False），已保留原值。`);
      } else {
        next[key] = b;
      }
      continue;
    }

    if (numericBounds[key]) {
      const num = parseNum(rawVal);
      if (num === null) {
        warnings.push(`参数 ${key} 的数值 ${rawVal} 无法解析，已保留原值 ${base[key]}。`);
      } else {
        const { min, max, integer } = numericBounds[key];
        let val = integer ? Math.round(num) : num;
        if (val < min || val > max) {
          const clamped = Math.max(min, Math.min(max, val));
          warnings.push(`参数 ${key}=${val} 超出安全范围 [${min}, ${max}]，已自动裁剪为 ${clamped}。`);
          val = clamped;
        }
        next[key] = val;
      }
    }
  }

  const sanitized = sanitizeConfig(next, base);
  const changedKeys = Object.keys(sanitized).filter((k) => sanitized[k] !== base[k]);

  return {
    ok: true,
    config: sanitized,
    warnings,
    changedKeys,
  };
}

/**
 * Evaluate a mission against a live or completed simulator snapshot.
 */
export function evaluateGpuMission(missionOrId, snapshot) {
  const mission =
    typeof missionOrId === 'string'
      ? GPU_MISSIONS.find((m) => m.id === missionOrId)
      : missionOrId;

  if (!mission || !snapshot) {
    return {
      passed: false,
      isSandbox: false,
      progressPct: 0,
      completedCount: 0,
      totalCount: 0,
      summary: '等待实验初始化...',
      objectives: [],
    };
  }

  const cfg = snapshot.config || DEFAULT_CONFIG;
  const mem = snapshot.memory || {};
  const prof = snapshot.profile || {};
  const met = snapshot.metrics || {};
  const status = snapshot.status || 'idle';
  const completed = status === 'completed';

  if (mission.id === 'sandbox' || mission.isSandbox) {
    const objectives = [
      {
        id: 'vram_ok',
        label: '显存配置安全 (无 CUDA OOM)',
        done: !mem.oom,
        detail: `${(mem.totalGB ?? 0).toFixed(1)} / ${(mem.capacityGB ?? 0).toFixed(0)} GB`,
      },
      {
        id: 'run_any',
        label: '自由运行并观察实时监控曲线与 Profiler',
        done: (snapshot.step || 0) > 0,
        detail: `已运行 ${snapshot.step || 0} / ${snapshot.totalSteps || 0} steps`,
      },
    ];
    return {
      passed: false,
      isSandbox: true,
      progressPct: completed ? 100 : (snapshot.step || 0) > 0 ? 50 : 0,
      completedCount: objectives.filter((o) => o.done).length,
      totalCount: objectives.length,
      summary: '自由沙盒模式：无通关限制，随意探索集群配置与故障注入。',
      objectives,
    };
  }

  let objectives = [];

  if (mission.id === 'oom_rescue') {
    const hwOk = cfg.gpuId === 'rtx4090' && cfg.numGpus === 1 && cfg.modelId === 'llama_7b';
    const memOk = !mem.oom && (mem.totalGB ?? Infinity) <= (mem.capacityGB ?? 24);
    const effBs = mem.effectiveBatchSize ?? cfg.batchSize * cfg.gradAccumSteps * cfg.numGpus;
    const effBsOk = effBs >= 8;
    const optCount =
      (cfg.precision !== 'fp32' ? 1 : 0) +
      (cfg.lora ? 1 : 0) +
      (cfg.gradCheckpointing ? 1 : 0) +
      (cfg.gradAccumSteps >= 2 ? 1 : 0);
    const techOk = optCount >= 2;
    const finishedOk = completed && !snapshot.lastError;

    objectives = [
      {
        id: 'hw_lock',
        label: '保持单卡 RTX 4090 + LLaMA-7B',
        done: hwOk,
        detail: `${cfg.numGpus}x ${GPU_PROFILES[cfg.gpuId]?.shortName || cfg.gpuId} · ${MODEL_PROFILES[cfg.modelId]?.name || cfg.modelId}`,
      },
      {
        id: 'mem_fit',
        label: '单卡显存 ≤ 24 GB (解除 CUDA OOM)',
        done: memOk,
        detail: `${(mem.totalGB ?? 0).toFixed(2)} / ${(mem.capacityGB ?? 24).toFixed(0)} GB`,
      },
      {
        id: 'eff_bs',
        label: '保持 Effective Batch Size ≥ 8',
        done: effBsOk,
        detail: `当前 Effective Batch = ${effBs}`,
      },
      {
        id: 'mem_tech',
        label: '启用 ≥ 2 项显存优化技术 (BF16/LoRA/GradCkpt/Accum)',
        done: techOk,
        detail: `已启用 ${optCount} 项`,
      },
      {
        id: 'finish_ok',
        label: '无 OOM 完整跑完训练',
        done: finishedOk,
        detail: finishedOk ? '已完成' : `当前状态: ${status}`,
      },
    ];
  } else if (mission.id === 'nan_explosion') {
    const modelOk = cfg.modelId === 'gpt2_medium';
    const numericSafe =
      cfg.precision === 'bf16' || cfg.precision === 'fp32' || (cfg.precision === 'fp16' && cfg.gradScaler);
    const lrSafe = cfg.lr <= 1e-3 && (cfg.warmupRatio > 0 || cfg.maxGradNorm > 0);
    const noNanFinished =
      completed && Number.isFinite(met.trainLoss) && Number.isFinite(met.valLoss) && !snapshot.lastError;
    const pplVal = met.valMetric;
    const pplOk = noNanFinished && Number.isFinite(pplVal) && pplVal <= 45;

    objectives = [
      {
        id: 'model_lock',
        label: '模型保持 GPT-2 Medium',
        done: modelOk,
        detail: MODEL_PROFILES[cfg.modelId]?.name || cfg.modelId,
      },
      {
        id: 'precision_safe',
        label: '修复数值精度风险 (BF16 / FP32 / FP16+GradScaler)',
        done: numericSafe,
        detail: `${cfg.precision.toUpperCase()}${cfg.precision === 'fp16' ? ` (GradScaler=${cfg.gradScaler ? 'ON' : 'OFF'})` : ''}`,
      },
      {
        id: 'stability_cfg',
        label: '合理学习率 (≤ 1e-3) 并启用 Warmup 或梯度裁剪',
        done: lrSafe,
        detail: `lr=${cfg.lr}, warmup=${Math.round(cfg.warmupRatio * 100)}%, clip=${cfg.maxGradNorm}`,
      },
      {
        id: 'no_nan',
        label: '全程无 NaN / 梯度爆炸，完成训练',
        done: noNanFinished,
        detail: noNanFinished
          ? `Max GradNorm=${(met.maxGradNormSeen ?? 0).toFixed(2)}`
          : `当前状态: ${status}`,
      },
      {
        id: 'target_ppl',
        label: '最终验证集困惑度 Val PPL ≤ 45',
        done: pplOk,
        detail: Number.isFinite(pplVal) ? `Val PPL = ${pplVal.toFixed(2)}` : 'Val PPL = --',
      },
    ];
  } else if (mission.id === 'dataloader_starvation') {
    const hwOk = cfg.gpuId === 'a100_80g' && cfg.numGpus === 1 && cfg.modelId === 'resnet50';
    const loaderOk = cfg.numWorkers >= 4 && cfg.pinMemory === true && prof.bottleneck !== 'dataloader';
    const utilVal = completed && met.avgGpuUtilPct > 0 ? met.avgGpuUtilPct : prof.gpuUtilPct ?? 0;
    const utilOk = utilVal >= 80;
    const tpVal = prof.throughputSamplesPerSec ?? 0;
    const tpOk = tpVal >= 750;
    const finishedOk = completed && !snapshot.lastError;

    objectives = [
      {
        id: 'hw_lock',
        label: '保持单卡 A100-80GB + ResNet-50',
        done: hwOk,
        detail: `${cfg.numGpus}x ${GPU_PROFILES[cfg.gpuId]?.shortName || cfg.gpuId} · ${MODEL_PROFILES[cfg.modelId]?.name || cfg.modelId}`,
      },
      {
        id: 'loader_opt',
        label: '优化 DataLoader (num_workers ≥ 4 & pin_memory=True)',
        done: loaderOk,
        detail: `workers=${cfg.numWorkers}, pin_memory=${cfg.pinMemory}, 瓶颈=${prof.bottleneck || '--'}`,
      },
      {
        id: 'gpu_util',
        label: 'GPU 利用率 ≥ 80%',
        done: utilOk,
        detail: `当前 ${utilVal.toFixed(1)}%`,
      },
      {
        id: 'throughput',
        label: '训练吞吐量 ≥ 750 samples/s',
        done: tpOk,
        detail: `当前 ${tpVal.toFixed(0)} samples/s`,
      },
      {
        id: 'finish_ok',
        label: '完成全部 Epoch 训练',
        done: finishedOk,
        detail: finishedOk ? '已完成' : `当前状态: ${status}`,
      },
    ];
  } else if (mission.id === 'overfitting_cure') {
    const scopeOk = cfg.modelId === 'vit_base' && cfg.datasetSize <= 2000;
    const regOk = cfg.weightDecay >= 0.02 && cfg.dropout >= 0.1 && cfg.scheduler !== 'constant';
    const valLoss = met.valLoss;
    const gap = met.overfitGap;
    const valOk = completed && Number.isFinite(valLoss) && valLoss <= 0.75;
    const gapOk = completed && Number.isFinite(gap) && gap <= 0.30;
    const finishedOk = completed && !snapshot.lastError;

    objectives = [
      {
        id: 'scope_lock',
        label: '保持 ViT-Base 模型与小样本集 (≤ 2000)',
        done: scopeOk,
        detail: `${MODEL_PROFILES[cfg.modelId]?.name || cfg.modelId} · ${cfg.datasetSize} 样本`,
      },
      {
        id: 'regularization',
        label: '启用正则化 (WD ≥ 0.02, Dropout ≥ 0.1, 非 Constant 衰减)',
        done: regOk,
        detail: `WD=${cfg.weightDecay}, Drop=${cfg.dropout}, Sched=${cfg.scheduler}`,
      },
      {
        id: 'val_loss',
        label: '最终验证集损失 Val Loss ≤ 0.75',
        done: valOk,
        detail: Number.isFinite(valLoss) ? `Val Loss = ${valLoss.toFixed(3)}` : 'Val Loss = --',
      },
      {
        id: 'overfit_gap',
        label: '控制过拟合差距 (Val - Train) ≤ 0.30',
        done: gapOk,
        detail: Number.isFinite(gap) ? `Gap = ${gap.toFixed(3)}` : 'Gap = --',
      },
      {
        id: 'finish_ok',
        label: '完成全部 Epoch 验证',
        done: finishedOk,
        detail: finishedOk ? '已完成' : `当前状态: ${status}`,
      },
    ];
  } else if (mission.id === 'ddp_scaling') {
    const ddpOk = cfg.numGpus >= 4 && cfg.modelId === 'gpt2_medium';
    const tpVal = prof.throughputSamplesPerSec ?? 0;
    const tpOk = tpVal >= 150;
    const commHealthy = prof.bottleneck !== 'communication' && (prof.gpuUtilPct ?? 0) >= 75;
    const pplVal = met.valMetric;
    const convergedOk = completed && !snapshot.lastError && Number.isFinite(pplVal) && pplVal <= 40;

    objectives = [
      {
        id: 'ddp_gpus',
        label: '扩展至 ≥ 4 卡 DDP 训练 GPT-2 Medium',
        done: ddpOk,
        detail: `当前 ${cfg.numGpus}x ${GPU_PROFILES[cfg.gpuId]?.shortName || cfg.gpuId}`,
      },
      {
        id: 'cluster_tp',
        label: '集群总吞吐量 ≥ 150 samples/s',
        done: tpOk,
        detail: `当前 ${tpVal.toFixed(1)} samples/s`,
      },
      {
        id: 'comm_health',
        label: '多卡通信健康且 GPU 利用率 ≥ 75%',
        done: commHealthy,
        detail: `GPU Util=${(prof.gpuUtilPct ?? 0).toFixed(1)}%, 瓶颈=${prof.bottleneck || '--'}`,
      },
      {
        id: 'converged',
        label: '完成训练且验证集 Val PPL ≤ 40',
        done: convergedOk,
        detail: Number.isFinite(pplVal) ? `Val PPL = ${pplVal.toFixed(2)}` : `状态: ${status}`,
      },
    ];
  }

  const completedCount = objectives.filter((o) => o.done).length;
  const totalCount = objectives.length;
  const passed = totalCount > 0 && completedCount === totalCount;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  let summary;
  if (passed) {
    summary = `🎉 关卡通过！已达成全部 ${totalCount} 项排障与优化目标。`;
  } else if (status === 'oom') {
    summary = '💥 触发 CUDA OOM，请根据显存分解条调整精度、LoRA、Checkpointing 或 Batch。';
  } else if (status === 'nan') {
    summary = '🔥 触发梯度爆炸 / Loss NaN，请检查混合精度、GradScaler、学习率与梯度裁剪。';
  } else {
    summary = `已完成 ${completedCount}/${totalCount} 项条件，调整参数并运行完整训练以通关。`;
  }

  return {
    passed,
    isSandbox: false,
    progressPct,
    completedCount,
    totalCount,
    summary,
    objectives,
  };
}
