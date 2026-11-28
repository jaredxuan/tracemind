<div align="center">

# TraceMind

**AI Interactive Visual Q&A, Structural Annotation & Step-by-Step Tracing Canvas**  
**AI 互动扫描、看图问答标注与逐笔动画临摹画板**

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

**TraceMind** is a local-first, zero-backend AI interactive whiteboard and tracing studio built with **React 18 + TypeScript (Strict Mode) + Vite + Tailwind CSS + Zustand + perfect-freehand**. Draw freely with mouse or pressure-sensitive stylus, scan your canvas via multimodal AI models, watch step-by-step animated annotations (`tracePaths` + `traceLabels`), evaluate your freehand tracing accuracy in real time, and commit AI annotations straight into your permanent local notebook.

### Key Features

- **General Visual Q&A & Structural Annotation (`通用问答` / `理科辅助线` / `红线改图`)**
  - Persistent bottom AI prompt bar (`AiPromptBar`) supporting direct questions, structural labeling, STEM auxiliary lines, and art redline critiques.
  - Anti-redraw system instructions ensure the AI never traces over your existing strokes, generating only **additive** answers, pointer leader lines, and handwritten-style labels (`traceLabels`).
- **Animated Step-by-Step Trace Layer (`TraceLayer`)**
  - Non-blocking SVG overlay (`pointer-events: none`) animated via `stroke-dasharray` / `stroke-dashoffset` and `requestAnimationFrame`.
  - Interactive step bar, play/pause/replay controls, opacity slider (`0%–100%`), and visibility toggle.
- **One-Click Commit to Canvas (`确认写入笔记`)**
  - Converts AI SVG paths and text labels into first-class canvas `Stroke` records persisted in IndexedDB, supporting atomic `Ctrl/Cmd+Z` undo/redo and vector eraser removal.
- **Multi-Provider AI Engine & Local Privacy**
  - Supports **Google Gemini** (`gemini-3.8-flash` native vision), **SiliconFlow**, **Zhipu GLM-4V**, **Qwen-VL**, **OpenAI**, **OpenRouter**, **Moonshot Kimi**, **DeepSeek** (geometric digest mode with vision warning guardrails), local **Ollama**, and unlimited **custom OpenAI/Gemini-compatible endpoints**.
  - All API keys and custom provider profiles remain strictly in browser `localStorage` and communicate directly from browser to provider.
- **Pressure-Sensitive Ink & Multi-Page IndexedDB Persistence**
  - Real stylus hardware pressure smoothing + velocity-modulated synthetic mouse pressure (`StrokeInputProcessor`), multi-layer HiDPI rendering, paper backgrounds (`blank`, `dots`, `grid`, `ruled`), light/dark themes, and automatic per-page IndexedDB recovery.

### Core Engineering Architecture

1. **Offscreen 10×10 Invisible Reference Ruler Grid Alignment (`src/core/vision/gridSnapshot.ts`)**
   - When scanning, `captureGridSnapshot` renders user strokes onto a detached offscreen `<canvas>` overlaid with a faint `10×10` grid (`A1–J10` cell IDs and pixel ruler ticks matching viewport CSS dimensions), while keeping the visible canvas untouched.
   - This gives VLMs exact pixel-space anchors so returned SVG paths and text labels align `1:1` with the `TraceLayer` `viewBox`.
   - For text-only endpoints (such as `deepseek-chat`), `buildStrokeGeometrySummary` (`src/core/vision/strokeSummary.ts`) performs zero-dependency local geometric recognition (RDP simplification, primitive shape classification, bounding boxes, and vertex junction detection).
2. **Bidirectional Chamfer Distance Tracing Evaluator (`src/core/evaluation/traceScorer.ts`)**
   - Uses `SVGGeometryElement.getPointAtLength()` (`sampleSvgReferencePaths`) to uniformly discretize AI SVG paths into a reference point cloud, and resamples newly drawn user strokes (`resampleUserStrokes`) to uniform arc-length intervals.
   - Computes the bidirectional average minimum Euclidean distance (approximate **Chamfer Distance**: forward user→reference precision + backward reference→user coverage) normalized to a `0–100` fit score.
   - Contiguous segments drifting beyond the threshold (`18px`) are isolated into `DeviatedSegment` paths and highlighted with a blinking SVG overlay (`tracemind-deviation-blink`). Verified by Vitest unit tests in `src/core/evaluation/__tests__/traceScorer.test.ts`.

### Project Structure

```text
src/
├── core/
│   ├── canvas/       # Pressure smoothing, perfect-freehand Path2D renderer, vector eraser, Command history
│   ├── vision/       # Offscreen 10x10 A1-J10 grid compositor & local stroke geometry summarizer
│   ├── ai/           # Multi-provider clients (Gemini + OpenAI-compatible), prompts, schema parser, Commit converter
│   ├── evaluation/   # Bidirectional Chamfer Distance scorer & deviation detector
│   └── storage/      # IndexedDB multi-page & incremental stroke repository
├── store/            # Zustand stores (canvas/history/storage + AI scan/playback/evaluation)
└── components/       # Floating minimalist UI, TraceLayer, TraceEvaluationHud, ApiSettingsModal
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

**TraceMind** 是一款本地优先、纯前端驱动的 AI 互动扫描、看图问答标注与临摹画板，基于 **React 18 + TypeScript（严格模式）+ Vite + Tailwind CSS + Zustand + perfect-freehand** 构建。支持鼠标准速度伪压感与触控笔真实压感书写、多模态 AI 识图问答与结构引线标注、逐笔动画演示、实时临摹契合度评分，以及一键将 AI 标注合并写入永久本地笔记。

### 核心功能亮点

- **通用看图问答与结构标注（`通用问答` / `理科辅助线` / `红线改图`）**
  - 默认启用 **通用问答与标注** 模式（置于切换栏最左侧），配合底部常驻 **AI 提示词输入框**，可直接针对画板提问（如“直接回答画板上的问题”、“请帮我标注这个苹果的各部分结构”）。
  - 全模式统一注入 **严禁原地重描原画** 提示词规范，AI 仅生成新增的答案、引线箭头、辅助线与手写风格文字标签（`traceLabels`）。
- **逐笔动画临摹层（`TraceLayer`）**
  - 覆盖于手写画布之上且固定 `pointer-events: none`，不阻挡任何书写操作；借助 SVG `stroke-dasharray` / `stroke-dashoffset` 实现 60fps 逐笔绘制动画与文字标签同步浮现。
  - 提供播放/暂停/重播、交互式步骤条、透明度滑块（`0%–100%`）与显隐开关。
- **一键确认写入笔记（`确认写入笔记`）**
  - 将当前临摹层的 SVG 路径与 `traceLabels` 文字标签一键转换为标准画布笔划记录，原子提交至 IndexedDB 并自动关闭临摹层；写入后支持一步 `Ctrl/Cmd+Z` 整批撤销、重做及常规橡皮擦擦除。
- **多模型服务商双引擎自由切换**
  - 内置 **Google Gemini**（默认 `gemini-3.8-flash` 原生视觉）、**硅基流动 SiliconFlow**（`Qwen2.5-VL` 等）、**智谱 GLM-4V**、**通义千问 Qwen-VL**、**OpenAI**、**OpenRouter**、**Moonshot (Kimi)**、**DeepSeek**（纯文本几何摘要模式 + 视觉防呆提醒）、本地 **Ollama**（免 Key）及无限 **自定义 OpenAI/Gemini 兼容端点**。
  - 所有 API Key 仅存储于当前浏览器 `localStorage`，请求直连服务商接口，绝不经过第三方服务器。
- **压感矢量画布与 IndexedDB 多页面持久化**
  - 支持触控笔硬件压感平滑、鼠标速度映射自然笔锋、空白/点阵/方格/横线纸张背景、亮/暗主题自适应墨色、多页面管理与刷新自动恢复。

### 关键工程架构说明

1. **离屏 10×10 隐形标尺网格对齐机制（`src/core/vision/gridSnapshot.ts`）**
   - 点击“AI 扫描”时，后台通过脱离 DOM 的离屏 `<canvas>` 将用户画作与一层淡色 `10×10` 标尺网格（`A1–J10` 单元格编号与像素刻度）合成 Base64 PNG 发送给视觉模型，前端可见画布始终干净无感知。
   - 坐标刻度与 `TraceLayer` 的 SVG `viewBox` 严格保持 1:1 像素对齐，保证 AI 返回的引线箭头与标签精准落位。
   - 针对纯文本推理模型（如 `deepseek-chat`），通过 `buildStrokeGeometrySummary`（`src/core/vision/strokeSummary.ts`）在本地无依赖提取笔画包围盒、RDP 简化顶点、形状分类与网格占用摘要。
2. **基于双向倒角距离（Chamfer Distance）的临摹契合度评估（`src/core/evaluation/traceScorer.ts`）**
   - 利用 `SVGGeometryElement.getPointAtLength()` 将 AI 基准 SVG 路径均匀离散采样为参考点集，同时对临摹练习模式下新画的用户笔迹做等弧长重采样。
   - 计算用户采样点到基准点集的**双向平均最小欧氏距离**（前向落笔精准度 + 后向轨迹覆盖率），指数归一化为 `0–100` 的实时临摹契合度分数，并在局部偏离超过阈值（`18px`）时切片提取偏离段，支持在画板上闪烁高亮提示。
   - 算法逻辑已在 `src/core/evaluation/__tests__/traceScorer.test.ts` 中通过 Vitest 单元测试验证。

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
