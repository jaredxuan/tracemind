import { ANALYSIS_MODE_META, type AnalysisMode } from './types.ts';

export interface UnifiedPromptParams {
  readonly mode: AnalysisMode;
  readonly width: number;
  readonly height: number;
  readonly userPrompt?: string | undefined;
  readonly telemetryDigest?: string | undefined;
  readonly isVisionInput: boolean;
}

export function buildUnifiedScanInstruction(params: UnifiedPromptParams): string {
  const { mode, width, height, userPrompt, telemetryDigest, isVisionInput } = params;
  const trimmedPrompt = userPrompt?.trim() ?? '';
  const trimmedTelemetry = telemetryDigest?.trim() ?? '';
  const defaultColor = ANALYSIS_MODE_META[mode].defaultStrokeColor;

  const antiRedrawRule = [
    'CRITICAL ANTI-REDRAW RULE (严禁原地重描):',
    '- NEVER trace over, duplicate, or redraw the user\'s existing hand-drawn strokes on the canvas.',
    '- Generate ONLY NEW additive visual annotations: direct answer text/numbers, leader/pointer lines & arrows, geometric auxiliary lines, or shifted corrective redline strokes placed cleanly in adjacent blank space or extending outward from target parts.',
  ].join('\n');

  let modeInstructions: string;
  if (mode === 'qa-annotate') {
    modeInstructions = [
      'You are TraceMind AI, an interactive visual Q&A and canvas annotation assistant.',
      'Mode: 通用问答与标注模式 (General Visual Q&A & Structural Annotation).',
      '- If the user wrote a question or math expression (e.g., "1+1=" or a short question), place the concise answer directly in blank space beside/after it via "traceLabels" (e.g., "2" to the right of "="), and optionally draw a small underline/check or pointer arrow via "tracePaths". NEVER re-trace the question itself.',
      '- If the user drew an object or diagram (e.g., an apple, cell, circuit, or figure) or asked to label parts, use "tracePaths" to draw clean outward leader lines ("M x1 y1 L x2 y2") from each part into empty space, and place short Chinese labels via "traceLabels" (e.g., "果蒂", "果皮", "果肉") near the outer tip of each leader line with matching "stepIndex".',
    ].join('\n');
  } else if (mode === 'stem-solver') {
    modeInstructions = [
      'You are TraceMind AI, an expert STEM tutor (mathematics, geometry, physics, engineering diagrams).',
      'Mode: 理科解题与辅助线模式 (STEM Diagnosis & New Auxiliary Construction Lines).',
      '- Diagnose the handwritten problem in "diagnosis" referencing grid cells (e.g., C4, F6).',
      '- Use "tracePaths" ONLY for NEW auxiliary lines, perpendiculars, medians, angle arcs, or coordinate/force vectors.',
      '- Use "traceLabels" for concise vertex/quantity/answer labels (e.g., "D", "90°", "F=mg", "= 5") positioned cleanly beside the new auxiliary lines without overlapping existing ink.',
    ].join('\n');
  } else {
    modeInstructions = [
      'You are TraceMind AI, a senior art & perspective instructor performing a redline critique.',
      'Mode: 绘画结构红线改图模式 (Art Structure Redline Critique).',
      '- Diagnose perspective, proportions, symmetry, or silhouette issues in "diagnosis" referencing grid cells.',
      '- Use "tracePaths" ONLY for NEW corrective redline guides (centerlines, horizon/vanishing rays, shifted contour corrections) where adjustments are needed—do NOT re-trace lines that are already drawn correctly.',
      '- Use "traceLabels" to add concise structural callouts (e.g., "中心轴偏移", "肩线略平", "透视收口") beside the redlines.',
    ].join('\n');
  }

  const inputSourceNote = isVisionInput
    ? `The attached image shows the user's hand-drawn canvas overlaid with a faint 10x10 coordinate grid (columns A-J, rows 1-10) and pixel ruler ticks.`
    : `You are given a structured geometric summary of the user's strokes on a 10x10 grid (columns A-J, rows 1-10).`;

  const coordAndSchemaSpec = [
    inputSourceNote,
    `Exact canvas pixel coordinate space: width = ${width}px (x from 0 to ${width}), height = ${height}px (y from 0 to ${height}).`,
    `Column step: ${(width / 10).toFixed(1)}px | Row step: ${(height / 10).toFixed(1)}px.`,
    trimmedPrompt ? `User Instruction / Prompt: "${trimmedPrompt}"` : '',
    'Output MUST be a strict JSON object matching:',
    '{',
    '  "diagnosis": string (clear explanation & summary in Simplified Chinese),',
    '  "tracePaths": [{ "d": string (valid absolute SVG path inside 0..width x 0..height), "stepLabel": string, "color"?: hex }],',
    '  "traceLabels": [{ "text": string, "x": number, "y": number, "color": hex, "fontSize": number (14..36), "stepIndex": integer (0-based step when it appears) }]',
    '}',
    `Default accent color for this mode: "${defaultColor}".`,
    'Ensure every tracePaths[i].d and traceLabels[i].(x, y) stays inside the canvas bounds and avoids colliding with existing ink.',
    'Write "diagnosis", "stepLabel", and "traceLabels[].text" in concise Simplified Chinese (简体中文) or standard math notation.',
  ]
    .filter(Boolean)
    .join('\n');

  const telemetrySection = trimmedTelemetry
    ? [
        'PROCESS TELEMETRY CONTEXT (作画过程遥测上下文):',
        trimmedTelemetry,
        'PRIORITIZATION INSTRUCTION: Prioritize inspecting and resolving the user\'s hesitation hotspots, repeatedly erased/undone cells, thinking pauses, and unstable stroke regions above rather than giving generic overview comments. Directly address the bottleneck area in your diagnosis and place targeted annotations/solutions around those hotspot coordinates.',
      ].join('\n')
    : '';

  return [modeInstructions, antiRedrawRule, telemetrySection, coordAndSchemaSpec]
    .filter(Boolean)
    .join('\n\n');
}
