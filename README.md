<div align="center">

# TraceMind

**AI Interactive Visual Q&A, Cognitive Friction Telemetry & Adaptive Socratic Tracing Canvas**  
**AI 互动扫描、认知过程遥测与苏格拉底自适应临摹画板**

[English](#english) · [简体中文](#简体中文)

![TraceMind Demo](docs/demo.gif)

[![CI](https://github.com/jaredxuan/tracemind/actions/workflows/ci.yml/badge.svg)](https://github.com/jaredxuan/tracemind/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6.svg)](tsconfig.app.json)
[![React 18](https://img.shields.io/badge/React-18-61DAFB.svg)](package.json)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18.svg)](vitest.config.ts)

</div>

---

## English

### Overview

**TraceMind** is a local-first, zero-backend AI interactive whiteboard and adaptive cognitive tutor built with **React 18 + TypeScript (Strict Mode) + Vite + Tailwind CSS + Zustand + perfect-freehand**. Draw freely with mouse or pressure-sensitive stylus, capture silent **4D cognitive friction telemetry** (erasures, hesitation pauses, kinematic jitter), circle any sketch with **Ink-as-Prompt** focus lassos for zero-typing local queries, receive **3-tier Socratic progressive scaffolding** powered by multimodal or text-only models, practice with **real-time Chamfer adaptive restraint/escalation & 0.5x micro-drills**, and commit AI annotations straight into your permanent IndexedDB notebook.

### Key Features

- **4D Cognitive Friction Telemetry & Heatmap Overlay (`processTracker.ts`, `FrictionHeatmapLayer`)**
  - Silently records four lightweight in-memory session signals without polluting IndexedDB stroke storage:
    1. **Erase / Undo Hotzones**: Detects repeated erasing or `Ctrl+Z` undos in the same `A1–J10` grid cell within a 30s rolling window (`>= 2` hits).
    2. **Thinking Pause Gaps**: Captures inter-stroke pauses exceeding `3s` mapped to the next landing grid cell.
    3. **Kinematic Anomalies**: Analyzes velocity variance / sudden acceleration surges or drops and sharp stylus pressure spikes along each stroke.
    4. **Recent Focus Window**: Tracks the spatial grid bounding span of the latest 3 strokes/edits.
  - Compiles deterministically via `compileTelemetryDigest()` into normalized `0–1` cell heat scores (rendered via a non-blocking, viewport-synchronized radial heatmap toggleable in the bottom corner) and an automatic Chinese `promptDigest` injected into AI requests (toggleable under **Settings → 画布与偏好**).
- **3-Tier Socratic Progressive Scaffolding & Real-Time Adaptive Loop (`adaptiveController.ts`)**
  - Switch seamlessly between **Standard Mode (`标准`)** (reveals all AI steps immediately) and **Socratic Mode (`苏格拉底`)** (breaks guidance into `Tier 1` key anchor clues & questions → `Tier 2` directional trend skeleton → `Tier 3` full solution paths, with balanced fallback partitioning in `responseParser.ts` for small/legacy models that omit `tier`).
  - **Smooth Restraint & Auto-Awakening**: On each completed practice stroke (`onStrokeEnd`), compares local forward Chamfer precision and tangent cosine alignment against current/next-tier paths — praising on-track reasoning (`"思路契合，继续自主推导"`) without spoiling higher tiers, while automatically unlocking the next tier upon repeated off-track strokes or new erase/undo friction hotzones in the target area.
  - **0.5x Localized Micro-Drill (`偏离段慢放微练`)**: Isolates the exact corrective reference curve slice matching any `DeviatedSegment` and loops a slow `0.5x` animated guide in `TraceLayer` for targeted correction.
- **"Ink-as-Prompt" Local Focus Lasso (`inkFocus.ts`, Hotkey `Q`)**
  - Activate the **Focus Lasso (`聚焦圈选`)** toolbar button or use `Q` (tap to toggle or hold-drag-release to restore previous tool; safely bypassed whenever focus is inside any text input or textarea).
  - Draw a glowing dashed lasso around any local region (never persisted to IndexedDB); micro-taps and jitter are automatically filtered out. Maps the viewport-transformed Page Space bounding box to `A1–J10` grid coordinates, slices out the **local 4D friction telemetry subset**, spotlights `[FOCUS ...]` directly on the offscreen grid snapshot, and displays an overflow-safe floating action pill with zero-typing one-click actions: **「苏格拉底启发」**, **「直接局部解析」**, and **「取消」**.
- **Keyless Offline Interactive Demo (`socraticDemoPreset.ts`, 「体验 v1.1 演示」)**
  - Click **「体验 v1.1 演示」** in the top switcher bar to spin up a brand-new independent demo page (never overwriting existing notes) featuring a `△ABC` auxiliary-line geometry problem, simulated 4D heatmap zones around `E6`, and live Tier 1/2/3 adaptive feedback with zero API key setup.
- **Multi-Mode Visual Q&A, Step Animation & One-Click Commit (`通用问答` / `理科辅助线` / `红线改图`)**
  - Anti-redraw instructions ensure AI generates only additive annotations (`tracePaths` + `traceLabels`), streamed step-by-step on `TraceLayer` and atomically converted to IndexedDB vector strokes via **「确认写入笔记」**.
- **Multi-Provider AI Engine, Folders, Export & Bounded Viewport (`SettingsModal`, `WorkspaceManagerModal`)**
  - Supports **Google Gemini** (`gemini-3.8-flash` native vision), **SiliconFlow**, **Zhipu GLM-4V**, **Qwen-VL**, **OpenAI**, **OpenRouter**, **Moonshot Kimi**, **DeepSeek** (geometric digest mode), local **Ollama**, and custom endpoints — all keys stored strictly in `localStorage`.
  - Collapsible folder workspace manager, atomic folder deletion preserving child pages, HiDPI **PNG** (`1x/2x/3x` & clipboard), vector **SVG**, **`.tracemind.json`** backup bundles, pressure-sensitive `perfect-freehand` rendering, and **50%–300% bounded viewport zoom/pan** (`src/core/canvas/viewport.ts`).

### Architecture & Closed-Loop Data Flow

```mermaid
flowchart LR
    subgraph Canvas["1. Canvas Input & 4D Telemetry"]
        A1["Pointer / Stylus Ink & Erase / Undo"] --> A2["CanvasStore (Canonical Page Space & Viewport 50%-300%)"]
        A1 --> A3["4D ProcessTracker (Erase Heat, Pauses, Velocity/Pressure Jitter)"]
        A3 --> A4["FrictionHeatmapLayer (0-1 Cell Glow Overlay)"]
    end

    subgraph Vision["2. 10x10 Grid Snapshot & Ink Focus"]
        A2 --> B1["Ink Focus Lasso (Q / Toolbar, Box -> A1-J10 Range)"]
        B1 --> B2["Local Telemetry Slicer (extractLocalTelemetryDigest)"]
        A3 --> B2
        A2 --> B3["Offscreen 10x10 A1-J10 Grid Compositor (+ FOCUS Highlight)"]
        A2 --> B4["Local Geometry Digest (strokeSummary.ts for Text Models)"]
    end

    subgraph VLM["3. Multi-Provider VLM (Tier 1/2/3)"]
        B2 --> C1["Unified Prompts & Schema (Gemini Native / OpenAI-Compatible)"]
        B3 --> C1
        B4 --> C1
        C1 --> C2["responseParser.ts (Tier 1/2/3 Parsing + Balanced Fallback)"]
    end

    subgraph Loop["4. Adaptive Chamfer Scorer & Socratic Loop"]
        C2 --> D1["selectTraceForTier (Anti-Spoiler Tier Visibility in TraceLayer)"]
        A2 --> D2["TraceEvaluationHud & Bidirectional Chamfer Scorer"]
        A3 --> D3["AdaptiveController (Restraint on Fit vs Auto-Escalate on Block/Heat)"]
        D1 --> D2
        D2 --> D3
        D3 --> D1
        D2 --> D4["0.5x Micro-Drill Corrective Slice Animation"]
    end
```

1. **Offscreen 10×10 Invisible Reference Ruler Grid & Ink Focus (`src/core/vision/gridSnapshot.ts`, `inkFocus.ts`)**
   - `captureGridSnapshot` composites committed strokes onto a detached `<canvas>` overlaid with a faint `10×10` grid (`A1–J10` cells + pixel ticks) synchronized `1:1` with `TraceLayer`. When launched from an Ink Focus Lasso, a subtle `[FOCUS ...]` highlight frame spotlights the circled sub-region on the offscreen image without touching the live canvas.
2. **Bidirectional Chamfer Scorer & Adaptive Socratic Controller (`src/core/evaluation/traceScorer.ts`, `adaptiveController.ts`)**
   - Discretizes AI reference SVG paths via `SVGGeometryElement.getPointAtLength()`, evaluates bidirectional Chamfer precision & coverage plus local directional cosine alignment on every stroke end, exercises smooth restraint when strokes align, auto-unlocks tiers on repeated deviations or guidance-zone erasures, and extracts localized corrective reference slices for `0.5x` micro-drills.

### Project Structure

```text
src/
├── core/
│   ├── canvas/       # Pressure smoothing (pressure.ts), perfect-freehand Path2D renderer (strokeRenderer.ts), vector eraser (eraser.ts), Command history (history.ts), bounded zoom/pan (viewport.ts)
│   ├── telemetry/    # 4D cognitive friction tracker (processTracker.ts: erase/undo heat, >3s pauses, velocity/pressure kinematics, compileTelemetryDigest)
│   ├── vision/       # Offscreen 10x10 A1-J10 grid compositor (gridSnapshot.ts), local stroke geometry summarizer (strokeSummary.ts), and Ink-as-Prompt lasso analyzer (inkFocus.ts)
│   ├── ai/           # Multi-provider clients (geminiClient.ts, openAiCompatibleClient.ts), connectivity probe, 3-tier Socratic prompts, schema/fallback parser (responseParser.ts), Commit converter
│   ├── evaluation/   # Bidirectional Chamfer Distance scorer (traceScorer.ts) & closed-loop Socratic controller / 0.5x Micro-Drill slicer (adaptiveController.ts)
│   ├── demo/         # Keyless offline interactive v1.1 demo scenario generator (socraticDemoPreset.ts)
│   ├── export/       # HiDPI PNG/SVG renderer, thumbnails, and folder-aware .tracemind.json backup serializer/parser
│   └── storage/      # Versionless IndexedDB folders/pages/strokes repository & legacy v1 migration
├── store/            # Zustand stores: useCanvasStore, useAiTraceStore, useTelemetryStore
└── components/       # CanvasViewport (with Ink Focus overlay & action bar), FloatingToolbar, FrictionHeatmapLayer, PageSwitcher, AiPromptBar, AiScanBar, TraceLayer, TraceControlPanel, TraceEvaluationHud, SettingsModal, WorkspaceManagerModal, ZoomControlCapsule
```

### Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (http://localhost:5173)
npm run dev

# 3. Run TypeScript strict check & Vitest suite
npm run typecheck
npm test

# 4. Production build
npm run build
```

> **Windows PowerShell note**: If script execution policy blocks `npm.ps1`, run commands via `npm.cmd` (e.g., `npm.cmd install`, `npm.cmd run dev`).

---

## 简体中文

### 项目简介

**TraceMind** 是一款本地优先、纯前端驱动的 AI 互动学习白板与自适应临摹系统，基于 **React 18 + TypeScript（严格模式）+ Vite + Tailwind CSS + Zustand + perfect-freehand** 构建。支持真实压感与速度映射笔锋书写、无感采集 **4D 认知摩擦遥测与思维热力图**、**“墨水即指令”免打字局部圈选聚焦**、**三层苏格拉底防剧透渐进脚手架**、基于双向倒角距离与局部切线一致性的**实时自适应闭环反馈 + 偏离段 0.5x 慢放微练**，以及**免 API Key 一键离线交互演示**与 IndexedDB 多页/文件夹本地持久化。

### 核心功能亮点

- **4D 认知过程遥测与思维摩擦热力图（`processTracker.ts`, `FrictionHeatmapLayer`）**
  - 在不改动原有 IndexedDB 笔迹结构的前提下，于会话内存中无感追踪四维作画过程信号：
    1. **擦除 / 撤销热区**：统计 30 秒滚动窗口内同一 `A1–J10` 网格单元格的橡皮擦除与 `Ctrl+Z` 撤销频次（`>= 2` 次自动标为高摩擦热区）。
    2. **思考停顿间隙**：捕捉相邻两笔间超过 `3s` 的停顿时长，并绑定下一笔落笔网格定位卡壳位置。
    3. **运笔动力学异常**：基于笔迹点序列时间戳与压感数值，识别单笔速率骤变/抖动与压感剧烈突变段。
    4. **近期聚焦窗口**：持续跟踪最近 3 次重点修改所覆盖的网格包围范围。
  - 纯函数 `compileTelemetryDigest()` 同步编译出 `0~1` 归一化网格热度矩阵（通过右下角开关以 `pointer-events: none` 暖色径向渐变热力图叠层显示，1:1 跟随视口缩放平移）以及结构化中文遥测摘要 `promptDigest`，自动注入 AI 请求链路（可在 **设置中心 → 画布与偏好** 独立开关）。
- **三层苏格拉底渐进脚手架与自适应闭环控制器（`adaptiveController.ts`）**
  - 支持随时切换 **标准模式（`标准`）** 与 **苏格拉底模式（`苏格拉底`）**：AI 输出按 `Tier 1`（破题锚点与启发短问句）→ `Tier 2`（方向趋势与骨架辅助线）→ `Tier 3`（完整精解路径）分层组织；对于未返回 `tier` 字段的第三方或小模型，`responseParser.ts` 自动按步骤顺序均匀降级划分为 1/2/3 层，保证 100% 向后兼容。
  - **顺畅退场克制 vs 遇阻自动唤醒**：每次用户在画布完成落笔（`onStrokeEnd`）时，控制器结合 `traceScorer.ts` 局部精准度与路径切线方向余弦判定契合度——思路正确时弹出「思路契合，继续自主推导」轻量提示并主动克制不剧透；若检测到连续偏离阈值或在引导区附近产生新的高频擦除热区，则自动渐进开启下一层引导线，亦可随时手动点击「下一层提示」。
  - **偏离段慢放微练（`0.5x Micro-Drill`）**：当 `traceScorer` 检出偏离段（`deviatedSegments`）时，可点击「偏离段慢放微练 (0.5x)」，在 `TraceLayer` 中仅针对该偏离曲线对应的正确参考子段进行慢速循环动态演示。
- **“墨水即指令”局部圈选聚焦（`inkFocus.ts`, 工具栏按钮 + 快捷键 `Q`）**
  - 点击画笔工具栏「聚焦圈选」图标或使用快捷键 `Q`（短按快速切换聚焦状态，长按圈选后松开自动恢复原工具；光标在任意输入框/文本域中自动放行 `Q` 键打字）。
  - 在画布任意区域画出闭合或半闭合发光虚线圈（不写入 IndexedDB 持久笔迹，并自动过滤极小误触点与手抖），按当前 `viewport` 缩放平移矩阵精确映射回规范页面坐标与 `A1–J10` 网格范围（如 `C3–F6`），提取该局部的 4D 遥测子集并在离屏标尺图上高亮标记 `FOCUS` 选区；在选区旁防溢出弹出紧凑悬浮栏，一键触发 **「苏格拉底启发」**、**「直接局部解析」** 或 **「取消」**，全程零打字指哪问哪。
- **免 API Key 离线互动演示（`socraticDemoPreset.ts`, 「体验 v1.1 演示」）**
  - 点击顶栏「体验 v1.1 演示」，立即创建一页独立演示画板（不覆盖任何现有笔记），内置经典几何辅助线例题（`△ABC` 中 `∠B = 45°`, `AB = 6√2` 构作垂高 `AH`）、在 `E6` 等格位预置模拟 4D 摩擦热力图与 Tier 1 破题锚点，支持零 Key 现场试画触发自适应评分、0.5x 微练与一键写入笔记。
- **多模式看图问答、多模型直连与文件/导出工作区**
  - 支持 `通用问答` / `理科辅助线` / `红线改图` 与严禁重描规范、一步「确认写入笔记」、多模型直连配置与连通性测试（Google Gemini、SiliconFlow、智谱 GLM-4V、通义千问 Qwen-VL、OpenAI、OpenRouter、Moonshot、DeepSeek、Ollama 及自定义端点，密钥仅存本地 `localStorage`）、文件夹归类与 `.tracemind.json` / PNG / SVG 导出，以及 `50%–300%` 类 GoodNotes 单页有界缩放与平移。

### 核心工程架构与闭环数据流

```mermaid
flowchart LR
    subgraph Input["1. 画布采集与 4D 认知遥测"]
        A1["手写笔画 / 擦除 / 撤销"] --> A2["CanvasStore (规范页面坐标与 50%-300% 视口)"]
        A1 --> A3["4D ProcessTracker (擦除热区 / 思考停顿 / 动力学抖动)"]
        A3 --> A4["FrictionHeatmapLayer (A1-J10 暖色径向热力浮层)"]
    end

    subgraph Focus["2. 10x10 离屏标尺与墨水圈选"]
        A2 --> B1["Ink Focus 发光套索 (Q 键/工具栏 -> A1-J10 区间)"]
        B1 --> B2["局部遥测切片器 (extractLocalTelemetryDigest)"]
        A3 --> B2
        A2 --> B3["离屏 10x10 标尺图像合成 (+ FOCUS 局部高亮框)"]
        A2 --> B4["本地几何摘要 (strokeSummary.ts 供纯文本模型)"]
    end

    subgraph Model["3. 多引擎 VLM 推理 (Tier 1/2/3)"]
        B2 --> C1["统一提示词与 Schema (Gemini 原生 / OpenAI 兼容)"]
        B3 --> C1
        B4 --> C1
        C1 --> C2["responseParser.ts (3 层解析与小模型均分兜底)"]
    end

    subgraph Adaptive["4. Chamfer 评估与苏格拉底自适应闭环"]
        C2 --> D1["selectTraceForTier (TraceLayer 分层显隐与防剧透)"]
        A2 --> D2["TraceEvaluationHud & 双向倒角距离评分器"]
        A3 --> D3["AdaptiveController (契合克制退场 / 遇阻自动唤醒)"]
        D1 --> D2
        D2 --> D3
        D3 --> D1
        D2 --> D4["偏离段 0.5x 慢动作微练局部切片演示"]
    end
```

### 工程目录结构

```text
src/
├── core/
│   ├── canvas/       # 压感平滑 (pressure.ts)、perfect-freehand 渲染 (strokeRenderer.ts)、矢量橡皮擦 (eraser.ts)、命令历史 (history.ts)、有界缩放平移 (viewport.ts)
│   ├── telemetry/    # 4D 认知摩擦遥测引擎 (processTracker.ts：短时擦除/撤销热区、>3s 停顿、速度/压感异常、compileTelemetryDigest)
│   ├── vision/       # 离屏 10x10 A1-J10 标尺图像合成 (gridSnapshot.ts)、几何特征摘要 (strokeSummary.ts) 与“墨水即指令”局部圈选聚焦 (inkFocus.ts)
│   ├── ai/           # 多模型请求客户端 (geminiClient.ts, openAiCompatibleClient.ts)、连通性检测、3 层苏格拉底提示词、防报错降级解析 (responseParser.ts)、笔记转换器
│   ├── evaluation/   # 双向倒角距离评分器 (traceScorer.ts) 与实时自适应闭环控制器 / 0.5x 偏离段微练切片 (adaptiveController.ts)
│   ├── demo/         # 免 API Key 离线互动演示预设 (socraticDemoPreset.ts)
│   ├── export/       # 高清 PNG/SVG 导出、缩略图渲染与 .tracemind.json 文件夹级备份序列化/解析
│   └── storage/      # IndexedDB 无版本号防卡死持久化仓储与旧版数据自动迁移
├── store/            # Zustand 状态管理：useCanvasStore, useAiTraceStore, useTelemetryStore
└── components/       # CanvasViewport（含发光圈选浮层与快捷操作条）、FloatingToolbar、FrictionHeatmapLayer、PageSwitcher、AiPromptBar、AiScanBar、TraceLayer、TraceControlPanel、TraceEvaluationHud、SettingsModal、WorkspaceManagerModal、ZoomControlCapsule
```

### 本地安装与启动步骤

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（默认端口 5173）
npm run dev

# 3. 运行 TypeScript 严格模式检查与 Vitest 单元测试
npm run typecheck
npm test

# 4. 生产环境打包构建
npm run build
```

> **Windows PowerShell 提示**：若系统执行策略禁止直接运行 `npm.ps1`，请改用 `npm.cmd`（如 `npm.cmd install`、`npm.cmd run dev`）。

---

## License

This project is licensed under the [MIT License](LICENSE) © 2026 Jared Xuan.
