<img width="845" height="700" alt="屏幕截图 2026-12-02 210632" src="https://github.com/user-attachments/assets/e98b0267-557f-4afe-822c-604985c55516" />
<div align="center">

# TraceMind

**AI Interactive Spatial Callouts, Screenshot Q&A & Adaptive Socratic Tracing Whiteboard**  
**TraceMind — AI 空间锚点互动问答、截图精讲与苏格拉底自适应临摹白板**

[English](#english) · [简体中文](#简体中文)

[![CI](https://github.com/jaredxuan/tracemind/actions/workflows/ci.yml/badge.svg)](https://github.com/jaredxuan/tracemind/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6.svg)](tsconfig.app.json)
[![React 18](https://img.shields.io/badge/React-18-61DAFB.svg)](package.json)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18.svg)](vitest.config.ts)

</div>

---

## English

### Overview

**TraceMind** is a local-first, browser-only AI whiteboard and interactive learning canvas built with **React 18 + TypeScript (Strict Mode) + Vite + Tailwind CSS + Zustand + perfect-freehand**. Draw with pressure-mapped digital ink, create editable geometric shapes and text notes, import screenshots/reference photos directly onto paper pages, circle any local region with **Ink-as-Prompt** focus lassos (`Q`), receive **numbered spatial callout anchors (`① ② ③`) paired with linked step cards & a 2.2x optical magnifier loupe**, practice with **3-tier Socratic anti-spoiler scaffolding & 0.5x Micro-Drills**, and export crisp PNG/SVG/JSON notebooks from your permanent IndexedDB workspace.

### Key Features

- **Numbered Spatial Callouts (`① ② ③`), Linked Step Cards & Optical Magnifier Loupe (`TraceLayer.tsx`, `TraceAnchorPinsOverlay.tsx`, `TraceMagnifierLoupe.tsx`)**
  - Anti-redraw instructions prioritize **2–6 numbered anchor callouts (`traceAnchors`)** pinned directly onto key spots + clean **step cards** beside the canvas (`hover`/`click` highlights the matching canvas pin and reveals a **2.2x optical magnifier loupe**), keeping auxiliary vector overlays (`tracePaths`) limited to crisp straight lines rather than cluttered full-screen scribbles.
  - Both pins and the vector overlay layer support manual micro-adjustment dragging (`anchorOffsets` / `vectorLayerOffset`), step-by-step animation playback, and one-click commit into permanent canvas strokes (**「确认写入笔记」**).
- **XSS-Safe KaTeX Formula Rendering, Multi-Turn Anchor Follow-Up & Refresh Persistence (`RichMathText.tsx`, `followUpContext.ts`, `indexedDb.ts`)**
  - Step cards, diagnostic overviews, and follow-up replies render inline (`$...$`, `\(...\)`) and block (`$$...$$`, `\[...\]`) LaTeX via strictly sandboxed **KaTeX** (`trust: false`, `throwOnError: true`, pattern-checked) with graceful plain-text fallback.
  - Supports **multi-turn contextual follow-up** (`追问` vs `重扫`, up to 6 rounds with one-click `"追问"` step prefill) and **IndexedDB `v3` (`STORE_SESSIONS`) persistence** so active anchors, cards, Socratic progress, and follow-up history survive browser refreshes and page switches.
- **Whiteboard Object Tools & Screenshot Import (`FloatingToolbar`, `PageImageOverlay`, `objects.ts`)**
  - Supports freehand ink (`pen` / `highlighter` with hardware + velocity pressure smoothing and hold-to-shape snapping), swept vector `eraser`, **basic shape tools** (`rect`, `ellipse`, `line`, `arrow` with marquee/single selection, resize/fill/duplicate/undo), editable canvas text notes, and **PNG/JPEG/WebP screenshot import** (reposition, proportional corner resize, opacity adjustment, fit-to-canvas).
- **3-Tier Socratic Progressive Scaffolding & Real-Time Adaptive Loop (`adaptiveController.ts`, `traceScorer.ts`)**
  - Toggle between **Standard (`标准`)** and **Socratic (`苏格拉底`)** guidance: separates `traceAnchors`, `tracePaths`, and `traceLabels` cleanly into `Tier 1` (breakthrough keypoints & guiding clue) → `Tier 2` (directional trend & structural skeleton) → `Tier 3` (full derivation & answer), with balanced automatic fallback when models omit `tier` and strict tier filtering during both practice scoring and canvas commit.
  - **Restraint, Escalation & 0.5x Micro-Drill**: On each completed stroke, evaluates either Chamfer trajectory alignment (when vector guides exist) or anchor-region proximity (when anchor-only), praising on-track thinking without spoiling higher tiers, auto-unlocking the next tier after consecutive off-track attempts, and looping a `0.5x` localized corrective curve relative to playback speed (`偏离段慢放微练`).
- **"Ink-as-Prompt" Local Focus Lasso (`inkFocus.ts`, Hotkey `Q`)**
  - Activate the **Focus Lasso (`聚焦圈选`)** or hold/tap `Q` to circle any region on the canvas. Micro-taps are filtered out; the bounding box maps to `A1–J10` grid cells, spotlights `[FOCUS ...]` on the offscreen reference snapshot, and pops a compact zero-typing action bar (**「苏格拉底启发」** / **「直接局部解析」**).
- **Multi-Provider AI Engine, Hardened JSON Parsing, Privacy Isolation & Export**
  - Direct browser connections with **Google Gemini** (`gemini-2.5-flash` via `x-goog-api-key` header), **SiliconFlow**, **Zhipu GLM-4V**, **Qwen-VL**, **OpenAI**, **OpenRouter**, **Moonshot**, **DeepSeek** (geometric digest for stroke-only sketches; cleanly blocks screenshot pages with a prompt to switch to a vision model), **Ollama**/LAN private hosts (IPv4 private ranges & IPv6 `[::1]`), and custom endpoints—keeping API keys in `sessionStorage`/memory unless opt-in persistence is enabled, with balanced JSON extraction and automatic `response_format` relay fallback.
  - Keyless interactive geometry demo (`socraticDemoPreset.ts`), paper themes (blank / dots / grid / ruled in warm paper light & slate dark modes), collapsible folders, HiDPI **PNG** (`1x/2x/3x` + clipboard), **SVG** (including anchors, shapes, images, and paper patterns), and **`.tracemind.json`** backup bundles preserving text notes, shapes, and reference images.

### Project Structure

```text
src/
├── core/
│   ├── canvas/       # Pressure curves (pressure.ts), perfect-freehand + pattern-cached renderer (strokeRenderer.ts), eraser, objects/shapes/text, history, bounded viewport, image decode cache
│   ├── vision/       # Offscreen 10x10 A1-J10 grid compositor (gridSnapshot.ts), stroke geometry digest (strokeSummary.ts), Ink Focus lasso (inkFocus.ts)
│   ├── ai/           # Gemini & OpenAI-compatible clients, URL/key validation (settingsValidation.ts), follow-up context (followUpContext.ts), balanced JSON responseParser.ts, anchorSynthesis.ts, commitToCanvas.ts
│   ├── evaluation/   # Bidirectional Chamfer & anchor-zone scorer (traceScorer.ts), headless SVG parser, and Socratic adaptive controller (adaptiveController.ts)
│   ├── text/         # Pure AST Markdown + LaTeX tokenizer for XSS-safe rendering (richTextParser.ts)
│   ├── demo/         # Keyless offline interactive geometry & mode demo presets (socraticDemoPreset.ts, legacyModeDemos.ts)
│   ├── export/       # HiDPI PNG/SVG canvas & AI anchor/vector overlay exporters (canvasExport.ts, aiOverlayExport.ts) and .tracemind.json backup bundles
│   └── storage/      # IndexedDB v3 workspace repository (folders, pages, reference images, strokes, preferences & AI sessions)
├── hooks/            # Modular canvas layers, pointer/touch gestures, wheel pan/pinch & modal-guarded keyboard shortcuts
├── store/            # Zustand state stores: useCanvasStore, useAiTraceStore (+ modular action slices)
└── components/       # CanvasViewport, FloatingToolbar, RichMathText, TraceLayer, TraceAnchorPinsOverlay, TraceMagnifierLoupe, TraceControlPanel, TraceFollowUpList, TraceEvaluationHud, PageSwitcher, AiPromptBar, AiScanBar, SettingsModal, WorkspaceManagerModal
```

### Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (http://localhost:5173)
npm run dev

# 3. Run hygiene lint, TypeScript strict check & Vitest suite
npm run lint
npm run typecheck
npm test

# 4. Production build
npm run build
```

> **Windows PowerShell note**: If script execution policy blocks `npm.ps1`, run commands via `npm.cmd` (e.g., `npm.cmd install`, `npm.cmd run dev`).

---

## 简体中文

### 项目简介

**TraceMind** 是一款本地优先、纯前端驱动的 AI 互动学习白板与自适应临摹系统，基于 **React 18 + TypeScript（严格模式）+ Vite + Tailwind CSS + Zustand + perfect-freehand** 构建。支持压感与速度映射数字墨水、基础几何图形与可编辑文本标注、截图/参考图导入、快捷键 `Q` **“墨水即指令”局部圈选聚焦**、**① ② ③ 空间锚点圆标 + 步骤卡片联动 + 2.2x 局部光学放大镜**、**三层苏格拉底防剧透脚手架与 0.5x 偏离段慢放微练**，以及 IndexedDB 文件夹管理与高清 PNG / SVG / JSON 导出。

### 核心功能

- **① ② ③ 空间锚点圆标、步骤卡片联动与 2.2x 局部放大镜（`TraceLayer.tsx`, `TraceAnchorPinsOverlay.tsx`, `TraceMagnifierLoupe.tsx`）**
  - 提示词优先要求模型输出 **2–6 个带编号的空间锚点（`traceAnchors`）** 搭配右侧精讲卡片：悬停或点击步骤卡片，画布对应编号圆标同步脉冲高亮并呼出 **2.2x 局部光学放大镜**；矢量辅助层（`tracePaths`）严格克制为少量干净直线，告别满屏凌乱重描。
  - 支持对任意锚点或矢量辅助层拖拽微调位置、分步动画播放，以及点击 **「确认写入笔记」** 将已解锁层标注持久化为可擦除/可撤销的画布对象。
- **KaTeX 数学公式渲染、多轮上下文追问与刷新持久化（`RichMathText.tsx`, `followUpContext.ts`, `indexedDb.ts`）**
  - 诊断概览、步骤详解与追问回复支持行内（`$...$` / `\(...\)`）与块级（`$$...$$` / `\[...\]`）LaTeX 公式安全沙箱渲染（`trust: false`、`throwOnError: true` + XSS 拦截，异常自动优雅降级为原文），适配米暖纸亮色与石板灰暗色双主题。
  - 支持基于当前页锚点与诊断结论进行**多轮追问**（`追问` / `重扫` 切换、单步快捷追问预填、保留近 6 轮上下文），并通过 **IndexedDB `v3`（`STORE_SESSIONS`）** 持久化活跃会话，刷新浏览器或切换页面不丢失；清空画布/删除页面同步清理。
- **白板基础对象工具与截图导入（`FloatingToolbar`, `PageImageOverlay`, `objects.ts`）**
  - 除钢笔/荧光笔（含长按转正图形）、矢量橡皮擦与框选移动外，内置矩形、椭圆、直线、箭头图形工具与双模态文本框编辑，并支持导入本地截图（拖拽移动、等比角点缩放、透明度调节与自适应贴合画纸）。
- **三层苏格拉底防剧透与实时闭环微练（`adaptiveController.ts`, `traceScorer.ts`）**
  - 支持随时切换 **标准模式（`标准`）** 与 **苏格拉底模式（`苏格拉底`）**：`traceAnchors`、`tracePaths` 与 `traceLabels` 统一按 `Tier 1 -> Tier 2 -> Tier 3` 分层控制显隐；无论练习实时评分还是“确认写入笔记”，均严格锁定当前已解锁层级，防止剧透后续结论。
  - **契合克制退场、遇阻渐进解锁与真实 0.5x 微练**：每次落笔结束时，既有参考线路径匹配评分，也兼容纯锚点模式下的锚区落笔判定——落笔契合即鼓励不剧透，连续偏离自动解锁下一层，点击「偏离段慢放微练 (0.5x)」按当前倍速的一半循环演示纠偏子段。
- **“墨水即指令”局部圈选聚焦（`inkFocus.ts`, 快捷键 `Q`）**
  - 按 `Q` 或点击聚焦工具在画布圈出重点区域（自动过滤误触点），自动映射到 `10×10`（`A1–J10`）离屏标尺 `FOCUS` 框选，并在选区旁弹出快捷操作胶囊一键触发 **「苏格拉底启发」** 或 **「直接局部解析」**。
- **多引擎直连、JSON 容错解析、密钥安全隔离与工作区导出**
  - 浏览器直连 **Google Gemini**（默认 `gemini-2.5-flash`，通过 `x-goog-api-key` 请求头安全鉴权）、**硅基流动 SiliconFlow**、**智谱 GLM-4V**、**通义千问 Qwen-VL**、**OpenAI**、**OpenRouter**、**Moonshot**、**DeepSeek**（纯文本模型支持对纯手绘草图几何摘要输出 ①②③ 锚点；若页面包含导入截图则明确拦截并提示切换多模态模型）、**Ollama / 局域网私有地址**（支持 IPv4 私有网段与 IPv6 `[::1]` 免密豁免）及自定义端点；未开启“记住密钥”时严禁写入 `localStorage`，视觉请求支持平衡大括号 JSON 提取及 `response_format` 兼容无损重试。
  - 内置无 Key 几何辅助线离线互动演示、米暖纸亮色 / 石板灰暗色视觉规范、文件夹管理、高清 **PNG / SVG**（完整含锚点标注、矢量辅助线与背景纸纹）及保留文本标注、图形与参考图的 **`.tracemind.json`** 工作区备份。

### 工程目录结构

```text
src/
├── core/
│   ├── canvas/       # 压感平滑 (pressure.ts)、perfect-freehand 与点阵 Pattern 缓存渲染 (strokeRenderer.ts)、橡皮擦、图形/文本对象、Undo 历史、有界视口、图片解码缓存
│   ├── vision/       # 离屏 10x10 A1-J10 标尺图像合成 (gridSnapshot.ts)、几何特征摘要 (strokeSummary.ts) 与“墨水即指令”圈选 (inkFocus.ts)
│   ├── ai/           # Gemini 与 OpenAI 兼容客户端、端点/密钥校验 (settingsValidation.ts)、多轮追问上下文 (followUpContext.ts)、提示词、容错解析 (responseParser.ts)、锚点合成与笔记转换
│   ├── evaluation/   # 双向倒角与锚区评分 (traceScorer.ts)、无头 SVG 几何解析与苏格拉底自适应控制器 (adaptiveController.ts)
│   ├── text/         # 纯 AST Markdown + LaTeX 安全解析器 (richTextParser.ts)
│   ├── demo/         # 免 Key 离线互动几何演示预设 (socraticDemoPreset.ts, legacyModeDemos.ts)
│   ├── export/       # 高清 PNG/SVG 画布与 AI 锚点/矢量重叠加层导出 (canvasExport.ts, aiOverlayExport.ts) 及 .tracemind.json 备份
│   └── storage/      # IndexedDB v3 文件夹/页面/参考图/笔迹/偏好与 AI 会话本地持久化仓储
├── hooks/            # 画布图层、指针绘制、双指触控板平移捏合与模态窗快捷键拦截 Hook
├── store/            # Zustand 状态管理：useCanvasStore, useAiTraceStore（含模块化 action 切片）
└── components/       # CanvasViewport、FloatingToolbar、RichMathText、TraceLayer、TraceAnchorPinsOverlay、TraceMagnifierLoupe、TraceControlPanel、TraceFollowUpList、TraceEvaluationHud、PageSwitcher、AiPromptBar、AiScanBar、SettingsModal、WorkspaceManagerModal
```

### 本地启动与验证

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（默认端口 5173）
npm run dev

# 3. 运行静态规范检查、TypeScript 严格校验与 Vitest 单元测试
npm run lint
npm run typecheck
npm test

# 4. 生产环境打包构建
npm run build
```

> **Windows PowerShell 提示**：若系统执行策略禁止直接运行 `npm.ps1`，请改用 `npm.cmd`（例如 `npm.cmd install`、`npm.cmd run dev`）。

---

## License

This project is licensed under the [MIT License](LICENSE) © 2026 Jared Xuan.
