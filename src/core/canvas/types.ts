export type PointerKind = 'pen' | 'mouse' | 'touch';

export type StrokeTool = 'pen' | 'highlighter';
export type DrawTool = StrokeTool | 'eraser';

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

export interface TextAnnotationData {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly color: string;
}

export interface Stroke {
  readonly id: string;
  readonly pageId: string;
  readonly points: readonly StrokePoint[];
  readonly style: StrokeStyle;
  readonly bbox: BoundingBox;
  readonly createdAt: number;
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

export interface PageDocument {
  readonly id: string;
  readonly title: string;
  readonly order: number;
  readonly background: PaperBackground;
  readonly folderId?: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ToolSizes {
  readonly pen: number;
  readonly highlighter: number;
  readonly eraser: number;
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
};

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
