# 综合 Lab 练习站

零外部依赖的本地工程交互实验平台，基于原生 **Node.js (ES Modules)** + **Browser ES Modules** + **现代 CSS / SVG** 构建，无需 `npm install`，无需外网或 CDN，开箱即用。

集成两大高仿真工程实战实验室：

1. **Git 实战 Lab** — 真实三区模型、三方合并冲突解决器、SVG 提交图（Commit DAG）与交互式终端。
2. **GPU 训练模拟器** — 真实显存账本与 CUDA OOM、PyTorch Profiler、多卡 DDP / ZeRO、实时 `nvidia-smi`、训练监控图表与可编辑 `train.py`。

---

## 快速启动

### 方式 A：Windows 一键桌面启动器（推荐）

直接双击根目录或构建产物 `dist/` 中的 **`启动综合Lab练习站.bat`**：

- 若本机已安装 Node.js：自动在后台启动 `server.mjs`（若 `4173` 端口尚未监听），等待 `/api/health` 就绪后，以 Microsoft Edge / Google Chrome 桌面应用窗口模式（`--app=http://127.0.0.1:4173 --window-size=1440,900`）打开。
- 若本机未安装 Node.js：自动回退并以离线单文件模式打开 `dist\lab-standalone.html`，无需任何本地服务器即可直接使用。

### 方式 B：命令行启动本地服务

环境要求：Node.js v20+（推荐 v24+）

```bash
# 直接运行
node server.mjs

# 或使用 npm script
npm start
```

启动后在浏览器访问：

```text
http://127.0.0.1:4173
```

如需自定义端口或地址：

```bash
# PowerShell
$env:PORT=5173; node server.mjs

# Bash / macOS / Linux
PORT=5173 node server.mjs
```

健康检查接口：`GET /api/health` 返回 `{"ok":true,...}`。

---

## 生产构建与离线发布

使用零外部依赖的内置构建管线 `build.mjs` 一键生成可部署静态站点与单文件离线版：

```bash
npm run build
# 或
node build.mjs
```

构建过程会自动对 `server.mjs` 和全部 `public/js/**/*.js` 执行语法检查，并在打包后通过 Node `vm` 对单文件离线包进行实时冒烟验证。生成的产物位于 `dist/`：

| 产物路径 | 说明 |
| --- | --- |
| `dist/site/` | 完整的纯静态网站副本（`index.html`、`styles/*.css`、`js/**/*.js`），可直接部署到 Nginx / GitHub Pages / 任意静态托管服务 |
| `dist/lab-standalone.html` | **100% 自包含单文件离线版**（内联全部 CSS 与同步模块注册表 JS，无外部依赖与 CORS 限制），直接双击通过 `file://` 在任意浏览器中即可完整运行 |
| `dist/启动综合Lab练习站.bat` | 适配 `dist/` 目录的 Windows 一键桌面启动器 |
| `dist/build-manifest.json` | 构建产物清单（含版本号、构建时间、各文件字节大小与 SHA-256 校验和） |

---

## 运行测试

### 1. Node.js 单元测试

使用 Node.js 内置测试运行器（`node:test`）：

```bash
npm test
# 或
node --test tests/*.test.mjs
```

### 2. Python Pytest 端到端集成测试

覆盖 Node 单元测试、生产构建产物与 SHA-256 清单校验、本地 HTTP 服务实测、单文件离线包校验、核心引擎端到端流程与桌面启动器校验：

```bash
npm run test:py
# 或直接调用 pytest
D:\AI\Miniforge3\envs\ryzen-ai-1.7.1\python.exe -m pytest -v
```

---

## 核心功能一览

### 1. Git 实战 Lab（10 个进阶任务 + 自由沙盒）
- **核心引擎**：完整模拟工作区（Working Tree）、暂存区（Index/Staging）、对象库（Commits）、分支与标签、`HEAD`、`stash`、`reflog` 以及模拟远端 `origin`（支持 `fetch`、`pull --rebase`、`push` 非快进拦截与 `--force`）。
- **可视化 Commit DAG**：实时 SVG 提交历史图，清晰标注分支泳道、合并曲线、`HEAD`、本地/远端跟踪分支及未拉取提交，点击任意提交可查看统一 Diff。
- **代码编辑器 & 冲突解决器**：支持在线编辑工作区文件、对比暂存/未暂存 Diff，遇到三方合并冲突时支持 `采用当前更改 (Ours)` / `采用传入更改 (Theirs)` / `保留双方更改 (Both)` 可视化解决。
- **交互式终端**：支持真实 Git 命令与常用文件命令（`ls`、`cat`、`touch`、`echo >` 等），具备命令历史（`↑`/`↓`）、`Tab` 自动补全、`Ctrl+C` 中断与 `Ctrl+L` 清屏。

### 2. GPU 训练模拟器（5 个经典排障实验 + 自由沙盒）
- **硬件与模型建模**：内置 RTX 4090 (24GB)、A100-80GB、H100-80GB（单卡至 8 卡集群）及 ResNet-50、ViT-Base、BERT-Base、GPT-2 Medium、Llama-2-7B。
- **真实显存与性能剖析**：实时核算 CUDA Context、Weights、Gradients、Optimizer States 与 Activations，支持 FP32/FP16/BF16、GradScaler、LoRA、Gradient Checkpointing、ZeRO Stage 0-3 与 DataLoader I/O 瓶颈诊断。
- **五大典型故障实战**：
  1. 显存爆炸救援（CUDA OOM）
  2. 梯度爆炸与 FP16 NaN 排障
  3. GPU 算力饥饿排查（DataLoader 瓶颈）
  4. 严重过拟合治理（Regularization）
  5. 多卡 DDP 分布式加速
- **多视图联动**：TensorBoard 风格实时曲线、实时刷新 `nvidia-smi` 终端视图、与配置双向同步的可编辑 `train.py`，以及支持 `python train.py`、`torchrun`、`nvidia-smi` 与实时 `tqdm` 进度条的交互终端。

---

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Alt + 1` | 切换到 **总览 Hub** |
| `Alt + 2` | 切换到 **Git 实战 Lab** |
| `Alt + 3` | 切换到 **GPU 训练模拟器** |
| `Tab` | 终端命令/分支/文件自动补全 |
| `↑` / `↓` | 浏览终端历史命令 |
| `Ctrl + C` | 中断当前输入或停止正在运行的训练 |
| `Ctrl + L` | 清空终端输出 |
