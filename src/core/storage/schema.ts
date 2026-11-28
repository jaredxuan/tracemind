import type { DrawTool, ThemeMode, ToolSizes } from '../canvas/types.ts';

export const DB_NAME = 'tracemind-db';
export const DB_VERSION = 1;

export const STORE_PAGES = 'pages';
export const STORE_STROKES = 'strokes';
export const STORE_META = 'meta';

export const INDEX_PAGES_BY_ORDER = 'by_order';
export const INDEX_STROKES_BY_PAGE_ID = 'by_pageId';

export const META_KEY_PREFERENCES = 'workspace_preferences';

export interface MetaRecord<T = unknown> {
  readonly key: string;
  readonly value: T;
}

export interface WorkspacePreferences {
  readonly activePageId: string | null;
  readonly theme: ThemeMode;
  readonly activeTool: DrawTool;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;
}
