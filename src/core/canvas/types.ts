export type PointerKind = 'pen' | 'mouse' | 'touch';

export type StrokeTool = 'pen' | 'highlighter';
export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';
export type DrawTool = StrokeTool | ShapeKind | 'select' | 'text' | 'eraser';

export type ThemeMode = 'light' | 'dark';
export type PaperBackground = 'blank' | 'dots' | 'grid' | 'ruled';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface StrokePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly t: number;
}

export interface BoundingBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface StrokeStyle {
  readonly tool: StrokeTool;
  readonly color: string;
  readonly size: number;
  readonly opacity: number;
}

export interface CanvasShapeData {
  readonly kind: ShapeKind;
  readonly x: number;
  readonly y: number;
  /** Signed delta for `line` / `arrow` (x2 = x + width), non-negative extent for `rect` / `ellipse`. */
  readonly width: number;
  /** Signed delta for `line` / `arrow` (y2 = y + height), non-negative extent for `rect` / `ellipse`. */
  readonly height: number;
  readonly filled?: boolean;
}

export interface TextAnnotationData {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly color: string;
  /** Default `'center'` preserves AI label alignment; interactive canvas text boxes use `'left'`. */
  readonly align?: 'left' | 'center';
}

export interface Stroke {
  readonly id: string;
  readonly pageId: string;
  readonly points: readonly StrokePoint[];
  readonly style: StrokeStyle;
  readonly bbox: BoundingBox;
  readonly createdAt: number;
  readonly shape?: CanvasShapeData;
  readonly textAnnotation?: TextAnnotationData;
}

export interface FolderDocument {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly isExpanded?: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export const DEFAULT_CANONICAL_PAGE_WIDTH = 1280;
export const DEFAULT_CANONICAL_PAGE_HEIGHT = 720;

export type PagePaperPreset = 'board-16x9' | 'standard-16x10' | 'a4-portrait';

export const PAGE_PAPER_PRESETS: Record<
  PagePaperPreset,
  { readonly width: number; readonly height: number; readonly label: string }
> = {
  'board-16x9': { width: 1280, height: 720, label: '宽屏板书 (1280×720)' },
  'standard-16x10': { width: 1440, height: 900, label: '标准宽幅 (1440×900)' },
  'a4-portrait': { width: 1000, height: 1414, label: 'A4 竖版笔记 (1000×1414)' },
};

export interface PageReferenceImage {
  readonly id: string;
  readonly dataUrl: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity: number;
  readonly name?: string;
  readonly importedAt: number;
}

export interface PageDocument {
  readonly id: string;
  readonly title: string;
  readonly order: number;
  readonly background: PaperBackground;
  readonly folderId?: string | null;
  readonly pageWidth?: number;
  readonly pageHeight?: number;
  readonly referenceImages?: readonly PageReferenceImage[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ToolSizes {
  readonly pen: number;
  readonly highlighter: number;
  readonly eraser: number;
  readonly shape?: number;
}

export interface RawPointerSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly pointerType: string;
  readonly t: number;
}

export const DEFAULT_TOOL_SIZES: ToolSizes = {
  pen: 4,
  highlighter: 22,
  eraser: 18,
  shape: 4,
};

export interface ToolSizeRangeSpec {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly presets: readonly number[];
  readonly label: string;
}

export const TOOL_SIZE_LIMITS: Record<keyof ToolSizes, ToolSizeRangeSpec> = {
  pen: {
    min: 1.5,
    max: 20,
    step: 0.5,
    presets: [2, 4, 8, 14],
    label: '钢笔粗细',
  },
  highlighter: {
    min: 10,
    max: 48,
    step: 1,
    presets: [14, 22, 32, 42],
    label: '荧光笔宽度',
  },
  eraser: {
    min: 8,
    max: 56,
    step: 2,
    presets: [12, 20, 32, 46],
    label: '橡皮擦直径',
  },
  shape: {
    min: 1.5,
    max: 16,
    step: 0.5,
    presets: [2, 3, 5, 8],
    label: '图形线宽',
  },
};

export const STROKE_SMOOTHING_LIMITS = {
  min: 0.15,
  max: 0.85,
  step: 0.05,
} as const;

export const PEN_HIGHLIGHTER_DEFAULT_OPACITY: Record<StrokeTool, number> = {
  pen: 1,
  highlighter: 0.34,
};

export const LIGHT_INK_PALETTE: readonly string[] = [
  '#18181b',
  '#1d4ed8',
  '#dc2626',
  '#059669',
  '#d97706',
  '#7c3aed',
];

export const DARK_INK_PALETTE: readonly string[] = [
  '#f4f4f5',
  '#60a5fa',
  '#f87171',
  '#34d399',
  '#fbbf24',
  '#a78bfa',
];

export const HIGHLIGHTER_PALETTE: readonly string[] = [
  '#fde047',
  '#86efac',
  '#7dd3fc',
  '#f9a8d4',
  '#fdba74',
  '#c4b5fd',
];
