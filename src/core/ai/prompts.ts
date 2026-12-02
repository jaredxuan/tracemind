import { ANALYSIS_MODE_META, type AnalysisMode, type GuidanceMode } from './types.ts';

export interface UnifiedPromptParams {
  readonly mode: AnalysisMode;
  readonly width: number;
  readonly height: number;
  readonly userPrompt?: string | undefined;
  readonly strokeAnchorContext?: string | undefined;
  readonly guidanceMode?: GuidanceMode | undefined;
  readonly isVisionInput: boolean;
  readonly hasReferenceImages?: boolean | undefined;
}

export function buildUnifiedScanInstruction(params: UnifiedPromptParams): string {
  const {
    mode,
    width,
    height,
    userPrompt,
    strokeAnchorContext,
    guidanceMode = 'standard',
    isVisionInput,
    hasReferenceImages = false,
  } = params;
  const trimmedPrompt = userPrompt?.trim() ?? '';
  const trimmedAnchors = strokeAnchorContext?.trim() ?? '';
  const defaultColor = ANALYSIS_MODE_META[mode].defaultStrokeColor;

  const antiRedrawRule = [
    'SPATIAL CALLOUT & CRITICAL ANTI-REDRAW RULE (重要呈图与严禁重描原则):',
    '- NEVER trace over, duplicate, or cover the user\'s strokes with messy freehand SVG squiggles.',
    '- PRIMARY OUTPUT = `traceAnchors`: pinpoint 2 to 6 key regions/vertices/answer spots using numbered callout badges (`number: 1, 2, 3...`, `x`, `y`, `radius`) + crisp `title` + detailed clear step-by-step explanation in `detail`.',
    '- SECONDARY OPTIONAL OUTPUT = `tracePaths`: emit ONLY 0 to 3 clean straight geometric vectors/auxiliary lines (`M x1 y1 L x2 y2` or a crisp rectangular focus frame) when geometry construction truly benefits from a straight line. Leave `tracePaths` as `[]` for conceptual/Q&A answers instead of forcing crooked hand-drawn paths.',
  ].join('\n');

  let modeInstructions: string;
  if (mode === 'qa-annotate') {
    modeInstructions = [
      'You are TraceMind AI, an interactive spatial Q&A and canvas annotation assistant.',
      'Mode: 通用问答与锚点精讲模式 (General Visual Q&A & Spatial Callouts).',
      '- Use `traceAnchors` to pin numbered badges (`1, 2, 3...`) right on the key parts of the diagram/problem or beside answers, and explain each step clearly inside `detail`.',
      '- Use optional `traceLabels` only for concise answer tokens (e.g., "= 2", "果蒂") and optional `tracePaths` only if a crisp straight pointer line (`M x1 y1 L x2 y2`) helps connect to blank space.',
    ].join('\n');
  } else if (mode === 'stem-solver') {
    modeInstructions = [
      'You are TraceMind AI, an expert STEM tutor (mathematics, geometry, physics, engineering diagrams).',
      'Mode: 理科解题与辅助定位模式 (STEM Diagnosis & Keypoint Callouts).',
      '- Diagnose the handwritten/screenshot problem in `diagnosis` referencing grid cells (e.g., C4, F6).',
      '- Pin `traceAnchors` at crucial vertices, critical points, or error spots (e.g., ① 关键顶点 A / 已知角度, ② 垂线构造方向, ③ 结论计算结果) with clear mathematical derivations in `detail`.',
      '- Use `tracePaths` strictly for at most 1-3 straight auxiliary/vector segments (`M x1 y1 L x2 y2`) if an auxiliary construction line is needed.',
    ].join('\n');
  } else {
    modeInstructions = [
      'You are TraceMind AI, a senior art & perspective instructor performing a structured spatial critique.',
      'Mode: 绘画结构定点精评模式 (Art Structure Spatial Callouts).',
      '- Use `traceAnchors` to pin numbered focus circles (`radius: 30..65`) directly on areas needing proportion, perspective, tilt, or silhouette refinement, explaining exact fixes in `detail`.',
      '- Optionally include 1-2 clean straight plumb/axis/vanishing guide lines in `tracePaths` (`M x1 y1 L x2 y2`). Do NOT redraw the whole sketch.',
    ].join('\n');
  }

  const inputSourceNote = isVisionInput
    ? hasReferenceImages
      ? `The attached image contains imported screenshot/reference photo(s) plus any user strokes overlaid with a faint 10x10 coordinate grid (columns A-J, rows 1-10) and pixel ruler ticks. Read any problem text, diagrams, or objects inside the imported image(s) accurately and place numbered callout anchors directly onto the target coordinates.`
      : `The attached image shows the user's hand-drawn canvas overlaid with a faint 10x10 coordinate grid (columns A-J, rows 1-10) and pixel ruler ticks.`
    : `You are given a structured geometric summary of the user's strokes on a 10x10 grid (columns A-J, rows 1-10).`;

  const coordAndSchemaSpec = [
    inputSourceNote,
    `Exact canvas pixel coordinate space: width = ${width}px (x from 0 to ${width}), height = ${height}px (y from 0 to ${height}).`,
    `Column step: ${(width / 10).toFixed(1)}px | Row step: ${(height / 10).toFixed(1)}px.`,
    trimmedAnchors ? `Mathematical Ink Landmarks: ${trimmedAnchors}` : '',
    trimmedPrompt ? `User Instruction / Prompt: "${trimmedPrompt}"` : '',
    'Output MUST be a strict JSON object matching:',
    '{',
    '  "diagnosis": string (clear overall summary in Simplified Chinese),',
    '  "traceAnchors": [{ "number": integer (1,2,3...), "x": number, "y": number, "radius"?: number (24..72 spotlight circle), "title": string (concise heading), "detail": string (clear step explanation in Simplified Chinese), "color"?: hex, "stepIndex": integer (0-based matching index), "tier"?: 1|2|3, "hint"?: string }],',
    '  "tracePaths": [{ "d": string (ONLY crisp straight vectors M x1 y1 L x2 y2 if truly needed, otherwise []), "stepLabel": string, "color"?: hex, "tier"?: 1|2|3, "hint"?: string }],',
    '  "traceLabels": [{ "text": string, "x": number, "y": number, "color": hex, "fontSize": number (14..32), "stepIndex": integer, "tier"?: 1|2|3, "hint"?: string }]',
    '}',
    `Default accent color for this mode: "${defaultColor}".`,
    'Ensure every anchor (x, y) lands accurately on the referenced element inside canvas bounds.',
    'Write "diagnosis", "traceAnchors[].title", "traceAnchors[].detail", "stepLabel", and "hint" in clear Simplified Chinese (简体中文). Format mathematical expressions cleanly using KaTeX-compatible inline `$...$` or block `$$...$$` LaTeX syntax (for example `$\\angle B = 45^\\circ$`, `$AH = 6\\sqrt{2}$`) rather than broken plain ASCII.',
  ]
    .filter(Boolean)
    .join('\n');

  const socraticSection =
    guidanceMode === 'socratic'
      ? [
          'SOCRATIC 3-TIER SCAFFOLDING PROTOCOL (苏格拉底三层渐进脚手架规范):',
          '- The user selected Socratic Guided Mode: NEVER spoil the complete solution or final contour at once in early steps.',
          '- Structure ALL "traceAnchors", "tracePaths", and "traceLabels" in ascending order of "tier" (1 -> 2 -> 3) with a short Socratic guiding question/clue in "hint":',
          '  * tier: 1 = 破题锚点 / 关键落脚点 (tier-1 keypoint anchors, key vertex/part cues, plus an inspiring guiding question in "hint" — NO full answer yet).',
          '  * tier: 2 = 方向趋势 / 过渡锚点与骨架辅助线 (tier-2 directional anchors, trend vector, center axis, structural trend line with a scaffold "hint").',
          '  * tier: 3 = 完整精解锚点、最终结论标签与辅助线 (tier-3 solution anchors, complete auxiliary lines, final numeric/text answer, full redline fix).',
          '- Ensure every tier (1, 2, 3) is represented cleanly across `traceAnchors` (and any optional `tracePaths` / `traceLabels`) when multiple steps are returned.',
        ].join('\n')
      : '';

  return [
    modeInstructions,
    antiRedrawRule,
    socraticSection,
    coordAndSchemaSpec,
  ]
    .filter(Boolean)
    .join('\n\n');
}
