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
- **Multi-Provider AI Engine, Connectivity Probe & Unified Settings (`SettingsModal`)**
  - Supports **Google Gemini** (`gemini-3.8-flash` native vision), **SiliconFlow**, **Zhipu GLM-4V**, **Qwen-VL**, **OpenAI**, **OpenRouter**, **Moonshot Kimi**, **DeepSeek** (geometric digest mode with vision warning guardrails), local **Ollama**, and unlimited **custom OpenAI/Gemini-compatible endpoints**.
  - Dual-tab **Settings Center** consolidates **AI Model & Endpoint** (including minimal-token `testAiProviderConnection` probe) and **Canvas & Preferences** (paper style, default new-page paper, pressure sensitivity, stroke smoothing, deviation threshold `8px–40px`, playback speed, and theme), accessed via the top-right model status pill (`AiScanBar`).
  - All API keys and custom provider profiles remain strictly in browser `localStorage` and communicate directly from browser to provider.
- **Folders, Workspace Manager & Multi-Format Export (`WorkspaceManagerModal`, `PageSwitcher`)**
  - Organize pages inside collapsible **folders** (create, rename, filter, move pages, and safe non-empty folder deletion that atomically returns child pages to root without losing notes), plus page duplication and legacy IndexedDB migration.
  - Export current notes (with optional paper background and AI annotations) as HiDPI **PNG** (`1x / 2x / 3x` or copy to clipboard), crisp vector **SVG**, or folder-preserving **`.tracemind.json`** workspace/page backup bundles for round-trip import.
- **Pressure-Sensitive Ink, Bounded Zoom & Pan & Multi-Page IndexedDB Persistence**
  - Real stylus hardware pressure smoothing + velocity-modulated synthetic mouse pressure (`StrokeInputProcessor`), multi-layer HiDPI rendering (`dpr * scale`), paper backgrounds (`blank`, `dots`, `grid`, `ruled`), light/dark themes, and versionless IndexedDB recovery.
  - **Bounded Single-Sheet Viewport (`50%–300%`, `src/core/canvas/viewport.ts`)**: Mouse wheel / trackpad pinch zoom centered at cursor, Space+drag & middle-button pan (guarded against text inputs), two-finger touch pinch/pan with immediate single-finger trial-stroke rollback, `1 / scale` compensated eraser radius, `Ctrl/Cmd + 0` reset, `1:1` SVG `TraceLayer` sync, and a lightweight corner `ZoomControlCapsule`, while keeping all persisted strokes strictly in canonical Page Space.

### Core Engineering Architecture

1. **Offscreen 10×10 Invisible Reference Ruler Grid Alignment (`src/core/vision/gridSnapshot.ts`)**
   - When scanning, `captureGridSnapshot` renders user strokes onto a detached offscreen `<canvas>` overlaid with a faint `10×10` grid (`A1–J10` cell IDs and pixel ruler ticks matching viewport CSS dimensions), while keeping the visible canvas untouched.
   - This gives VLMs exact pixel-space anchors so returned SVG paths and text labels align `1:1` with the `TraceLayer` `viewBox`.
   - For text-only endpoints (such as `deepseek-chat`), `buildStrokeGeometrySummary` (`src/core/vision/strokeSummary.ts`) performs zero-dependency local geometric recognition (RDP simplification, primitive shape classification, bounding boxes, and vertex junction detection).
2. **Bidirectional Chamfer Distance Tracing Evaluator (`src/core/evaluation/traceScorer.ts`)**
   - Uses `SVGGeometryElement.getPointAtLength()` (`sampleSvgReferencePaths`) to uniformly discretize AI SVG paths into a reference point cloud, and resamples newly drawn user strokes (`resampleUserStrokes`) to uniform arc-length intervals.
   - Computes the bidirectional average minimum Euclidean distance (approximate **Chamfer Distance**: forward user→reference precision + backward reference→user coverage) normalized to a `0–100` fit score.
   - Contiguous segments drifting beyond the configurable threshold (default `18px`, adjustable `8px–40px` in Settings) are isolated into `DeviatedSegment` paths and highlighted with a blinking SVG overlay (`tracemind-deviation-blink`). Verified by Vitest unit tests in `src/core/evaluation/__tests__/traceScorer.test.ts`.

### Project Structure

```text
src/
├── core/
│   ├── canvas/       # Pressure smoothing, perfect-freehand Path2D renderer, vector eraser, Command history, bounded viewport zoom/pan
│   ├── vision/       # Offscreen 10x10 A1-J10 grid compositor & local stroke geometry summarizer
│   ├── ai/           # Multi-provider clients (Gemini + OpenAI-compatible), connectivity probe, prompts, schema parser, Commit converter
│   ├── evaluation/   # Bidirectional Chamfer Distance scorer & deviation detector
│   ├── export/       # HiDPI PNG/SVG renderer, thumbnails, and folder-aware .tracemind.json backup bundle serializer/parser
│   └── storage/      # Versionless IndexedDB folders/pages/strokes repository & legacy v1 migration
├── store/            # Zustand stores (canvas/folders/viewport/history/storage + AI scan/playback/evaluation)
└── components/       # Floating minimalist UI, PageSwitcher, WorkspaceManagerModal, unified SettingsModal, ZoomControlCapsule, TraceLayer, TraceControlPanel, TraceEvaluationHud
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
- **多模型服务商、连通性测试与统一设置中心（`SettingsModal`）**
  - 内置 **Google Gemini**（默认 `gemini-3.8-flash` 原生视觉）、**硅基流动 SiliconFlow**（`Qwen2.5-VL` 等）、**智谱 GLM-4V**、**通义千问 Qwen-VL**、**OpenAI**、**OpenRouter**、**Moonshot (Kimi)**、**DeepSeek**（纯文本几何摘要模式 + 视觉防呆提醒）、本地 **Ollama**（免 Key）及无限 **自定义 OpenAI/Gemini 兼容端点**。
  - 合并为双标签 **统一设置中心**：标签页 A 管理模型、端点与最小 Token 连通性探测（`testAiProviderConnection`），标签页 B 集中管理纸张底纹、新建页默认纸张、标尺网格、画笔/荧光笔/橡皮尺寸、压感灵敏度、防抖平滑、临摹偏离阈值（`8px–40px`）与亮/暗色主题；顶栏通过轻量模型状态胶囊一键直达。
  - 所有 API Key 仅存储于当前浏览器 `localStorage`，请求直连服务商接口，绝不经过第三方服务器。
- **文件夹层级管理、工作区与多格式导出（`WorkspaceManagerModal` / `PageSwitcher`）**
  - 支持 **文件夹** 新建、重命名、折叠/展开、按目录筛选与页面归类移动；删除非空文件夹时通过 IndexedDB 单事务原子将子页面自动移回根目录“未归类”，绝不误删笔记，并兼容旧版无文件夹数据的平滑迁移。
  - 支持页面复制、检索，以及一键导出 **高清 PNG**（`1x / 2x / 3x` 倍率、复制到剪贴板、可选叠加 AI 标注与纸张底纹）、矢量 **SVG** 与保留文件夹映射的 **`.tracemind.json`** 工作区/单页备份包回溯导入。
- **压感矢量画布、有界缩放平移与 IndexedDB 多页面持久化**
  - 支持触控笔硬件压感平滑、鼠标速度映射自然笔锋、空白/点阵/方格/横线纸张背景、亮/暗主题自适应墨色，以及无强制版本号的防卡死 IndexedDB 自动恢复。
  - **类 GoodNotes 单页有界缩放与平移（`50%–300%`，`src/core/canvas/viewport.ts`）**：支持鼠标滚轮 / 触控板捏合（以光标为中心缩放）、按住空格（自动屏蔽输入框防误触）或鼠标中键拖拽平移、触控双指缩放/平移（按下第二指瞬间自动回滚单指试画）、`1 / scale` 动态补偿橡皮擦、`Ctrl/Cmd + 0` 与切页自动复位、Canvas 2D `dpr * scale` 矩阵清晰重绘、`TraceLayer` SVG `1:1` 同步缩放及左下角极简 `ZoomControlCapsule` 缩放胶囊；所有落盘笔记坐标严格保持规范页面坐标系。

### 关键工程架构说明

1. **离屏 10×10 隐形标尺网格对齐机制（`src/core/vision/gridSnapshot.ts`）**
   - 点击“AI 扫描”时，后台通过脱离 DOM 的离屏 `<canvas>` 将用户画作与一层淡色 `10×10` 标尺网格（`A1–J10` 单元格编号与像素刻度）合成 Base64 PNG 发送给视觉模型，前端可见画布始终干净无感知。
   - 坐标刻度与 `TraceLayer` 的 SVG `viewBox` 严格保持 1:1 像素对齐，保证 AI 返回的引线箭头与标签精准落位。
   - 针对纯文本推理模型（如 `deepseek-chat`），通过 `buildStrokeGeometrySummary`（`src/core/vision/strokeSummary.ts`）在本地无依赖提取笔画包围盒、RDP 简化顶点、形状分类与网格占用摘要。
2. **基于双向倒角距离（Chamfer Distance）的临摹契合度评估（`src/core/evaluation/traceScorer.ts`）**
   - 利用 `SVGGeometryElement.getPointAtLength()` 将 AI 基准 SVG 路径均匀离散采样为参考点集，同时对临摹练习模式下新画的用户笔迹做等弧长重采样。
   - 计算用户采样点到基准点集的**双向平均最小欧氏距离**（前向落笔精准度 + 后向轨迹覆盖率），指数归一化为 `0–100` 的实时临摹契合度分数，并在局部偏离超过设定阈值（默认 `18px`，可在设置中调节 `8px–40px`）时切片提取偏离段，支持在画板上闪烁高亮提示。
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
