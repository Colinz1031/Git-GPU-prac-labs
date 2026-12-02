import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GPU_PROFILES,
  MODEL_PROFILES,
  GpuTrainingSimulator,
} from '../public/js/gpu/gpu-engine.js';
import {
  GPU_MISSIONS,
  generateTrainPy,
  parseTrainPyConfig,
  evaluateGpuMission,
} from '../public/js/gpu/gpu-missions.js';

function runToCompletion(sim, maxSteps = 500) {
  let lastTick = null;
  let count = 0;
  while (sim.status === 'running' && count < maxSteps) {
    lastTick = sim.stepTick();
    count += 1;
    if (lastTick.done) break;
  }
  return { lastTick, stepsExecuted: count, snapshot: sim.getSnapshot() };
}

test('GPU_PROFILES and MODEL_PROFILES expose all required hardware and model specs', () => {
  assert.deepEqual(Object.keys(GPU_PROFILES), ['rtx4090', 'a100_80g', 'h100_80g']);
  assert.equal(GPU_PROFILES.rtx4090.vramGB, 24);
  assert.equal(GPU_PROFILES.rtx4090.fp32Tflops, 82.6);
  assert.equal(GPU_PROFILES.rtx4090.bf16Tflops, 330);
  assert.equal(GPU_PROFILES.rtx4090.memBandwidthGBs, 1008);
  assert.equal(GPU_PROFILES.rtx4090.tdpW, 450);

  assert.equal(GPU_PROFILES.a100_80g.vramGB, 80);
  assert.equal(GPU_PROFILES.a100_80g.bf16Tflops, 312);
  assert.equal(GPU_PROFILES.a100_80g.interconnectGBs, 600);

  assert.equal(GPU_PROFILES.h100_80g.vramGB, 80);
  assert.equal(GPU_PROFILES.h100_80g.bf16Tflops, 989);
  assert.equal(GPU_PROFILES.h100_80g.tdpW, 700);
  assert.equal(GPU_PROFILES.h100_80g.interconnectGBs, 900);

  assert.deepEqual(Object.keys(MODEL_PROFILES), [
    'resnet50',
    'vit_base',
    'bert_base',
    'gpt2_medium',
    'llama_7b',
  ]);
  assert.equal(MODEL_PROFILES.resnet50.metricName, 'Acc');
  assert.equal(MODEL_PROFILES.gpt2_medium.metricName, 'PPL');
  assert.equal(MODEL_PROFILES.llama_7b.paramsM, 6738);
});

test('estimateMemory and estimateStepProfile match exact gpu-charts.js contract', () => {
  const sim = new GpuTrainingSimulator();
  const mem = sim.estimateMemory();
  assert.equal(typeof mem.totalGB, 'number');
  assert.equal(typeof mem.capacityGB, 'number');
  assert.equal(typeof mem.oom, 'boolean');
  assert.equal(typeof mem.headroomGB, 'number');
  assert.equal(typeof mem.effectiveBatchSize, 'number');
  assert.equal(typeof mem.trainableParamsM, 'number');
  assert.deepEqual(
    Object.keys(mem.breakdown).sort(),
    ['activationsGB', 'cudaContextGB', 'gradientsGB', 'optimizerGB', 'weightsGB']
  );

  const prof = sim.estimateStepProfile();
  for (const key of [
    'totalStepMs',
    'dataLoadMs',
    'forwardMs',
    'backwardMs',
    'commMs',
    'optimMs',
    'gpuUtilPct',
    'mfuPct',
    'throughputSamplesPerSec',
  ]) {
    assert.equal(typeof prof[key], 'number', `Expected number for profile.${key}`);
    assert.ok(Number.isFinite(prof[key]), `Expected finite profile.${key}`);
  }
  assert.ok(['compute', 'dataloader', 'communication', 'memory_bound'].includes(prof.bottleneck));
});

test('Seeded PRNG produces deterministic identical trajectories across runs', () => {
  const cfg = { modelId: 'vit_base', epochs: 2, stepsPerEpoch: 12, seed: 777 };
  const sim1 = new GpuTrainingSimulator(cfg);
  const sim2 = new GpuTrainingSimulator(cfg);

  assert.equal(sim1.start().ok, true);
  assert.equal(sim2.start().ok, true);

  const r1 = runToCompletion(sim1);
  const r2 = runToCompletion(sim2);

  assert.equal(r1.snapshot.status, 'completed');
  assert.deepEqual(r1.snapshot.history.trainLoss, r2.snapshot.history.trainLoss);
  assert.deepEqual(r1.snapshot.history.valLoss, r2.snapshot.history.valLoss);
  assert.deepEqual(r1.snapshot.history.gradNorm, r2.snapshot.history.gradNorm);
});

test('Lifecycle controls (pause/resume/stop/reset) and formatNvidiaSmi work accurately', () => {
  const sim = new GpuTrainingSimulator({ epochs: 2, stepsPerEpoch: 10 });
  const smiIdle = sim.formatNvidiaSmi();
  assert.match(smiIdle, /NVIDIA-SMI/);
  assert.match(smiIdle, /No running processes found/);

  assert.equal(sim.start().ok, true);
  sim.stepTick();
  const smiRunning = sim.formatNvidiaSmi();
  assert.match(smiRunning, /python train\.py/);
  assert.match(smiRunning, /P0/);

  assert.equal(sim.pause().ok, true);
  assert.equal(sim.status, 'paused');
  const pausedStep = sim.step;
  sim.stepTick();
  assert.equal(sim.step, pausedStep);

  assert.equal(sim.resume().ok, true);
  sim.stepTick();
  assert.equal(sim.step, pausedStep + 1);

  const stopRes = sim.stop();
  assert.equal(stopRes.ok, true);
  assert.equal(sim.status, 'stopped');

  const snap = sim.reset();
  assert.equal(snap.status, 'idle');
  assert.equal(snap.step, 0);
  assert.equal(snap.history.steps.length, 0);
});

test('Mission 1 (oom_rescue): reproduces CUDA OOM on initialConfig and passes when fixed', () => {
  const mission = GPU_MISSIONS.find((m) => m.id === 'oom_rescue');
  assert.ok(mission);

  // 1. Reproduce OOM on initialConfig
  const simBroken = new GpuTrainingSimulator(mission.initialConfig);
  assert.equal(simBroken.estimateMemory().oom, true);
  const startBroken = simBroken.start();
  assert.equal(startBroken.ok, false);
  assert.equal(startBroken.errorType, 'oom');
  assert.equal(simBroken.status, 'oom');
  assert.equal(simBroken.lastError.type, 'oom');
  assert.ok(simBroken.lastError.suggestions.length >= 2);
  assert.equal(evaluateGpuMission(mission, simBroken.getSnapshot()).passed, false);

  // 2. Fix with BF16 + LoRA + GradCheckpointing + batch=2 & gradAccum=4 (effective batch = 8)
  const simFixed = new GpuTrainingSimulator(mission.initialConfig);
  simFixed.updateConfig({
    precision: 'bf16',
    lora: true,
    gradCheckpointing: true,
    batchSize: 2,
    gradAccumSteps: 4,
  });
  const memFixed = simFixed.estimateMemory();
  assert.equal(memFixed.oom, false);
  assert.ok(memFixed.totalGB < 24);
  assert.equal(memFixed.effectiveBatchSize, 8);

  assert.equal(simFixed.start().ok, true);
  const { snapshot } = runToCompletion(simFixed);
  assert.equal(snapshot.status, 'completed');
  const evalRes = evaluateGpuMission(mission, snapshot);
  assert.equal(evalRes.passed, true, JSON.stringify(evalRes.objectives));
});

test('Mission 2 (nan_explosion): reproduces FP16 NaN explosion and passes when stabilized', () => {
  const mission = GPU_MISSIONS.find((m) => m.id === 'nan_explosion');
  assert.ok(mission);

  // 1. Reproduce NaN explosion on initialConfig
  const simBroken = new GpuTrainingSimulator(mission.initialConfig);
  assert.equal(simBroken.start().ok, true);
  const brokenRun = runToCompletion(simBroken);
  assert.equal(brokenRun.snapshot.status, 'nan');
  assert.equal(brokenRun.snapshot.lastError.type, 'nan');
  assert.ok(Number.isNaN(brokenRun.snapshot.metrics.trainLoss));
  assert.equal(evaluateGpuMission(mission, brokenRun.snapshot).passed, false);

  // 2. Fix with BF16 + lower LR + warmup + cosine + grad clipping
  const simFixed = new GpuTrainingSimulator(mission.initialConfig);
  simFixed.updateConfig({
    precision: 'bf16',
    lr: 3e-4,
    warmupRatio: 0.1,
    scheduler: 'cosine',
    maxGradNorm: 1.0,
  });
  assert.equal(simFixed.start().ok, true);
  const fixedRun = runToCompletion(simFixed);
  assert.equal(fixedRun.snapshot.status, 'completed');
  assert.ok(Number.isFinite(fixedRun.snapshot.metrics.valLoss));
  assert.ok(fixedRun.snapshot.metrics.valMetric <= 45);
  const evalRes = evaluateGpuMission(mission, fixedRun.snapshot);
  assert.equal(evalRes.passed, true, JSON.stringify(evalRes.objectives));
});

test('Mission 3 (dataloader_starvation): reproduces <40% GPU Util and passes when DataLoader tuned', () => {
  const mission = GPU_MISSIONS.find((m) => m.id === 'dataloader_starvation');
  assert.ok(mission);

  // 1. Reproduce DataLoader starvation symptom
  const simBroken = new GpuTrainingSimulator(mission.initialConfig);
  const profBroken = simBroken.estimateStepProfile();
  assert.equal(profBroken.bottleneck, 'dataloader');
  assert.ok(profBroken.gpuUtilPct < 40, `Expected <40% GPU Util, got ${profBroken.gpuUtilPct}%`);
  assert.equal(simBroken.start().ok, true);
  const brokenRun = runToCompletion(simBroken);
  assert.equal(evaluateGpuMission(mission, brokenRun.snapshot).passed, false);

  // 2. Fix with numWorkers=8, pinMemory=true, batchSize=64, precision='bf16'
  const simFixed = new GpuTrainingSimulator(mission.initialConfig);
  simFixed.updateConfig({
    numWorkers: 8,
    pinMemory: true,
    batchSize: 64,
    precision: 'bf16',
  });
  const profFixed = simFixed.estimateStepProfile();
  assert.notEqual(profFixed.bottleneck, 'dataloader');
  assert.ok(profFixed.gpuUtilPct >= 80, `Expected >=80% GPU Util, got ${profFixed.gpuUtilPct}%`);
  assert.ok(profFixed.throughputSamplesPerSec >= 1000);

  assert.equal(simFixed.start().ok, true);
  const fixedRun = runToCompletion(simFixed);
  const evalRes = evaluateGpuMission(mission, fixedRun.snapshot);
  assert.equal(evalRes.passed, true, JSON.stringify(evalRes.objectives));
});

test('Mission 4 (overfitting_cure): reproduces severe overfitting gap and passes when regularized', () => {
  const mission = GPU_MISSIONS.find((m) => m.id === 'overfitting_cure');
  assert.ok(mission);

  // 1. Reproduce overfitting on initialConfig
  const simBroken = new GpuTrainingSimulator(mission.initialConfig);
  assert.equal(simBroken.start().ok, true);
  const brokenRun = runToCompletion(simBroken);
  assert.equal(brokenRun.snapshot.status, 'completed');
  assert.ok(
    brokenRun.snapshot.metrics.overfitGap > 0.7,
    `Expected strong overfitGap > 0.7, got ${brokenRun.snapshot.metrics.overfitGap}`
  );
  assert.ok(brokenRun.snapshot.metrics.valLoss > 1.0);
  assert.equal(evaluateGpuMission(mission, brokenRun.snapshot).passed, false);

  // 2. Fix with Weight Decay + Dropout + Cosine LR + Warmup + moderate LR
  const simFixed = new GpuTrainingSimulator(mission.initialConfig);
  simFixed.updateConfig({
    weightDecay: 0.05,
    dropout: 0.2,
    scheduler: 'cosine',
    warmupRatio: 0.1,
    lr: 2e-4,
  });
  assert.equal(simFixed.start().ok, true);
  const fixedRun = runToCompletion(simFixed);
  assert.equal(fixedRun.snapshot.status, 'completed');
  assert.ok(fixedRun.snapshot.metrics.valLoss <= 0.75);
  assert.ok(fixedRun.snapshot.metrics.overfitGap <= 0.30);
  const evalRes = evaluateGpuMission(mission, fixedRun.snapshot);
  assert.equal(evalRes.passed, true, JSON.stringify(evalRes.objectives));
});

test('Mission 5 (ddp_scaling): reproduces low 1x FP32 throughput and passes with 4x DDP torchrun', () => {
  const mission = GPU_MISSIONS.find((m) => m.id === 'ddp_scaling');
  assert.ok(mission);

  // 1. Reproduce slow 1x A100 FP32 throughput
  const simBroken = new GpuTrainingSimulator(mission.initialConfig);
  const profBroken = simBroken.estimateStepProfile();
  assert.ok(
    profBroken.throughputSamplesPerSec < 25,
    `Expected slow 1x FP32 throughput, got ${profBroken.throughputSamplesPerSec}`
  );
  assert.equal(evaluateGpuMission(mission, simBroken.getSnapshot()).passed, false);

  // 2. Scale via torchrun CLI to 4x A100 + BF16 + batch 8 + lr 4e-4
  const simFixed = new GpuTrainingSimulator(mission.initialConfig);
  const cmdRes = simFixed.execCommand(
    'torchrun --nproc_per_node=4 train.py --precision bf16 --batch-size 8 --lr 4e-4'
  );
  assert.equal(cmdRes.ok, true);
  assert.equal(cmdRes.action, 'start');
  assert.equal(simFixed.getConfig().numGpus, 4);

  const fixedRun = runToCompletion(simFixed);
  assert.equal(fixedRun.snapshot.status, 'completed');
  assert.ok(fixedRun.snapshot.profile.throughputSamplesPerSec >= 150);
  const evalRes = evaluateGpuMission(mission, fixedRun.snapshot);
  assert.equal(evalRes.passed, true, JSON.stringify(evalRes.objectives));
});

test('Mission 6 (sandbox) exists and evaluates cleanly as sandbox', () => {
  const sandbox = GPU_MISSIONS.find((m) => m.id === 'sandbox');
  assert.ok(sandbox);
  assert.equal(sandbox.isSandbox, true);
  assert.equal(GPU_MISSIONS.filter((m) => !m.isSandbox).length, 5);

  const sim = new GpuTrainingSimulator(sandbox.initialConfig);
  const evalRes = evaluateGpuMission(sandbox, sim.getSnapshot());
  assert.equal(evalRes.isSandbox, true);
  assert.equal(evalRes.passed, false);
});

test('Fault injection triggers realistic oom_spike, grad_spike, thermal_throttle, and dataloader_stall', () => {
  // OOM spike
  const sim1 = new GpuTrainingSimulator();
  sim1.start();
  const oomRes = sim1.injectFault('oom_spike');
  assert.equal(oomRes.ok, true);
  assert.equal(sim1.status, 'oom');
  assert.equal(sim1.lastError.type, 'oom');

  // Grad spike clipped safely when maxGradNorm > 0 and BF16
  const sim2 = new GpuTrainingSimulator({ precision: 'bf16', maxGradNorm: 1.0 });
  sim2.start();
  sim2.injectFault('grad_spike');
  const tickClipped = sim2.stepTick();
  assert.equal(sim2.status, 'running');
  assert.ok(tickClipped.logLines.some((l) => l.includes('Gradient spike detected')));

  // Grad spike causes NaN when maxGradNorm === 0
  const sim3 = new GpuTrainingSimulator({ precision: 'bf16', maxGradNorm: 0 });
  sim3.start();
  sim3.injectFault('grad_spike');
  const tickNan = sim3.stepTick();
  assert.equal(tickNan.event, 'nan');
  assert.equal(sim3.status, 'nan');

  // Thermal throttle & DataLoader stall
  const sim4 = new GpuTrainingSimulator({ gpuId: 'rtx4090', modelId: 'vit_base' });
  const baseProfile = sim4.estimateStepProfile();
  sim4.start();
  sim4.injectFault('thermal_throttle');
  const throttledProfile = sim4.estimateStepProfile();
  assert.ok(throttledProfile.forwardMs > baseProfile.forwardMs);
  sim4.stepTick();
  assert.equal(sim4.getSnapshot().gpus[0].throttled, true);

  sim4.injectFault('dataloader_stall');
  const stalledProfile = sim4.estimateStepProfile();
  assert.equal(stalledProfile.bottleneck, 'dataloader');
  assert.ok(stalledProfile.dataLoadMs > baseProfile.dataLoadMs + 100);
});

test('generateTrainPy and parseTrainPyConfig round-trip losslessly and clamp invalid values safely', () => {
  const customCfg = {
    gpuId: 'h100_80g',
    numGpus: 4,
    modelId: 'llama_7b',
    precision: 'bf16',
    gradScaler: false,
    batchSize: 4,
    gradAccumSteps: 8,
    epochs: 6,
    stepsPerEpoch: 40,
    lr: 1.5e-4,
    warmupRatio: 0.08,
    scheduler: 'linear',
    optimizer: 'adamw',
    weightDecay: 0.05,
    dropout: 0.15,
    maxGradNorm: 0.5,
    gradCheckpointing: true,
    lora: true,
    zeroStage: 2,
    numWorkers: 8,
    pinMemory: true,
    datasetSize: 25000,
    speedMultiplier: 2,
    seed: 1234,
  };

  const script = generateTrainPy(customCfg);
  assert.match(script, /CONFIG = \{/);
  assert.match(script, /torch\.bfloat16/);
  assert.match(script, /DistributedDataParallel/);

  const parsed = parseTrainPyConfig(script);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.warnings.length, 0);
  for (const [k, v] of Object.entries(customCfg)) {
    assert.equal(parsed.config[k], v, `Round-trip mismatch on key ${k}`);
  }

  // Test invalid values & safe clamping (NO eval!)
  const badCode = `
CONFIG = {
    "gpu_id": "invalid_gpu",
    "num_gpus": 999,
    "precision": "fp4",
    "batch_size": -10,
    "lr": "not_a_number",
    "grad_checkpointing": True,
    "pin_memory": maybe,
    "weight_decay": 0.05,
}
`;
  const parsedBad = parseTrainPyConfig(badCode, customCfg);
  assert.equal(parsedBad.ok, true);
  assert.ok(parsedBad.warnings.length >= 5);
  assert.equal(parsedBad.config.gpuId, 'h100_80g'); // preserved fallback
  assert.equal(parsedBad.config.numGpus, 8); // clamped to max 8
  assert.equal(parsedBad.config.precision, 'bf16'); // preserved fallback
  assert.equal(parsedBad.config.batchSize, 1); // clamped to min 1
  assert.equal(parsedBad.config.lr, 1.5e-4); // preserved fallback
  assert.equal(parsedBad.config.gradCheckpointing, true);
  assert.equal(parsedBad.config.weightDecay, 0.05);
});

test('execCommand and getCompletions handle all CLI commands properly', () => {
  const sim = new GpuTrainingSimulator();

  assert.equal(sim.execCommand('help').ok, true);
  assert.equal(sim.execCommand('ls').ok, true);
  assert.equal(sim.execCommand('ls -la').ok, true);
  assert.equal(sim.execCommand('clear').clear, true);
  assert.match(sim.execCommand('cat train.py').lines.join('\n'), /CONFIG = \{/);
  assert.match(sim.execCommand('nvidia-smi').lines.join('\n'), /NVIDIA-SMI/);
  assert.match(sim.execCommand('nvtop').lines.join('\n'), /NVTOP Snapshot/);

  const pyRes = sim.execCommand('python train.py --precision fp32 --batch-size 16 --lr 1e-4 --lora');
  assert.equal(pyRes.ok, true);
  assert.equal(pyRes.action, 'start');
  assert.equal(sim.getConfig().precision, 'fp32');
  assert.equal(sim.getConfig().batchSize, 16);
  assert.equal(sim.getConfig().lora, true);
  assert.match(sim.formatNvidiaSmi(), /python train\.py --precision fp32/);

  const killRes = sim.execCommand('kill');
  assert.equal(killRes.ok, true);
  assert.equal(killRes.action, 'stop');
  assert.equal(sim.status, 'stopped');

  assert.equal(sim.execCommand('unknown_cmd_xyz').ok, false);

  const c1 = sim.getCompletions('nv');
  assert.ok(c1.includes('nvidia-smi'));
  assert.ok(c1.includes('nvtop'));

  const c2 = sim.getCompletions('python train.py --prec');
  assert.ok(c2.some((s) => s.includes('--precision bf16')));
});

test('Alternative valid engineering fixes pass Missions 2 and 3', () => {
  // Mission 2 fixed with FP16 + GradScaler (instead of BF16)
  const m2 = GPU_MISSIONS.find((m) => m.id === 'nan_explosion');
  const sim2 = new GpuTrainingSimulator(m2.initialConfig);
  sim2.updateConfig({
    precision: 'fp16',
    gradScaler: true,
    lr: 3e-4,
    warmupRatio: 0.1,
    scheduler: 'cosine',
    maxGradNorm: 1.0,
  });
  assert.equal(sim2.start().ok, true);
  const run2 = runToCompletion(sim2);
  assert.equal(evaluateGpuMission(m2, run2.snapshot).passed, true);

  // Mission 3 fixed in FP32 with numWorkers=4, pinMemory=true, batchSize=64
  const m3 = GPU_MISSIONS.find((m) => m.id === 'dataloader_starvation');
  const sim3 = new GpuTrainingSimulator(m3.initialConfig);
  sim3.updateConfig({
    numWorkers: 4,
    pinMemory: true,
    batchSize: 64,
  });
  assert.equal(sim3.start().ok, true);
  const run3 = runToCompletion(sim3);
  assert.equal(evaluateGpuMission(m3, run3.snapshot).passed, true);
});

