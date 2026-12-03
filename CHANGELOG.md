# Changelog

All notable changes to TraceMind are documented in this file.

## [1.1.0] - 2026-12-03

### Added
- **KaTeX Formula & Markdown Rendering (`RichMathText.tsx`, `richTextParser.ts`)**: Renders inline (`$...$`, `\(...\)`) and block (`$$...$$`, `\[...\]`) math expressions safely in diagnosis overviews, step cards, and follow-up turns (`trust: false`, `throwOnError: true`, pattern-checked XSS guard, graceful fallback to raw text).
- **Multi-Turn Follow-Up Conversations (`followUpContext.ts`, `TraceFollowUpList.tsx`, `AiPromptBar.tsx`)**: Retains up to 6 rounds of contextual Q&A per page (`追问` vs `重扫`), one-click `"追问"` step prefill from step cards, and preservation of active canvas pins when conversational answers return empty overlays.
- **IndexedDB `v3` AI Session Persistence (`STORE_SESSIONS`, `indexedDb.ts`, `persistence.ts`)**: Persists active page `TraceSession` records, Socratic progress, spatial offsets, and follow-up history across browser refreshes and page switches, clearing atomically on canvas clear or page deletion.
- **"Ink-as-Prompt" Local Focus Lasso (`inkFocus.ts`, `InkFocusOverlay.tsx`)**: Activate via toolbar or `Q` hotkey to circle any canvas region, highlight grid bounds on the AI vision snapshot, and trigger localized Socratic or direct explanations.
- **3-Tier Socratic Scaffolding & Keyless Interactive Demo (`adaptiveController.ts`, `socraticDemoPreset.ts`)**: Progressive `Tier 1 -> Tier 2 -> Tier 3` anchor/vector/label unlocking, restraint & escalation feedback, pure-anchor practice evaluation (`evaluateAnchorZonePractice`), and speed-relative `0.5x` localized micro-drills.

### Fixed & Improved
- **Privacy & Endpoint Validation (`settings.ts`, `settingsValidation.ts`, `providers.ts`, `geminiClient.ts`)**: Fixed session-only API keys leaking to `localStorage` via `saveStoredModel` / profile saves when remember-keys is unchecked; added IPv6 `[::1]` and private LAN IP exemptions alongside Gemini URL security validation.
- **Data Integrity & Vision Guards (`canvasExport.ts`, `strokeSummary.ts`, `useAiTraceStore.ts`)**: Fixed `.tracemind.json` import dropping `textAnnotation` / empty-point `shape` objects; rendered `referenceImages` in file manager thumbnails; prioritized latest 32 strokes in text geometry summaries; blocked text-only models when screenshot pages contain `referenceImages`.
- **VLM JSON Resilience (`openAiCompatibleClient.ts`, `responseParser.ts`)**: Added vision JSON instructions with lossless single retry without `response_format` for incompatible relays, plus `<think>` stripping and brace-balanced JSON extraction from prose-wrapped replies.
- **UI & 60Hz Performance (`CanvasViewport.tsx`, `TraceAnchorPinsOverlay.tsx`, `TraceMagnifierLoupe.tsx`, `strokeRenderer.ts`)**: Split `CanvasViewport.tsx` (883 -> 346 lines) into `useCanvasLayers` and `useCanvasPointerDrawing`; eliminated high-frequency React re-renders during brush tracking and image/anchor/vector dragging; cached dot-paper `CanvasPattern` tiles; improved dark-mode badge contrast, `z-[35]` magnifier clearance, narrow viewport stacking, modal shortcut interception, and trackpad 2-finger pan vs pinch zoom.

## [1.0.2] - 2026-11-28
- Bounded single-sheet zoom and pan (`50%–300%`), HiDPI Canvas 2D transforms, synced SVG `TraceLayer`, and `ZoomControlCapsule`.

## [1.0.1] - 2026-11-28
- Folder hierarchy, unified AI/canvas settings modal, PNG/SVG/JSON export modal, provider connectivity probe, and IndexedDB switch-page concurrency fixes.

## [1.0.0] - 2026-11-28
- Initial public release: pressure-sensitive digital ink canvas, 10×10 coordinate-aligned AI visual Q&A & tracing, and GitHub Actions CI.
