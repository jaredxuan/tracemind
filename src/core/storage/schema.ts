import type { AiScanResult, TraceFollowUpTurn } from '../ai/types.ts';
import type { DrawTool, PaperBackground, ThemeMode, ToolSizes } from '../canvas/types.ts';
import type { AdaptiveControllerState } from '../evaluation/adaptiveController.ts';

export const DB_NAME = 'tracemind-db';
export const DB_VERSION = 3;

export const STORE_PAGES = 'pages';
export const STORE_FOLDERS = 'folders';
export const STORE_STROKES = 'strokes';
export const STORE_META = 'meta';
export const STORE_SESSIONS = 'sessions';

export const INDEX_PAGES_BY_ORDER = 'by_order';
export const INDEX_FOLDERS_BY_ORDER = 'by_order';
export const INDEX_STROKES_BY_PAGE_ID = 'by_pageId';

export const META_KEY_PREFERENCES = 'workspace_preferences';
export const META_KEY_FOLDERS = 'workspace_folders';

export type NewPageBackgroundMode = 'inherit' | PaperBackground;

export interface MetaRecord<T = unknown> {
  readonly key: string;
  readonly value: T;
}

export interface PersistedTraceSessionRecord {
  readonly pageId: string;
  readonly snapshotWidth: number;
  readonly snapshotHeight: number;
  readonly result: AiScanResult;
  readonly baselineStrokeIds: readonly string[];
  readonly createdAt: number;
  readonly anchorOffsets?: Readonly<Record<string, { readonly dx: number; readonly dy: number }>>;
  readonly vectorLayerOffset?: { readonly dx: number; readonly dy: number };
  readonly followUpHistory?: readonly TraceFollowUpTurn[];
  readonly adaptiveState?: AdaptiveControllerState;
  readonly practiceModeEnabled?: boolean;
  readonly highlightDeviations?: boolean;
  readonly updatedAt: number;
}

export interface WorkspacePreferences {
  readonly activePageId: string | null;
  readonly theme: ThemeMode;
  readonly activeTool: DrawTool;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;
  readonly showReferenceGrid?: boolean;
  readonly pressureSensitivity?: boolean;
  readonly strokeSmoothing?: number;
  readonly confirmBeforeClear?: boolean;
  readonly defaultNewPageBackground?: NewPageBackgroundMode;
  readonly rememberApiKeysInLocalStorage?: boolean;
}
