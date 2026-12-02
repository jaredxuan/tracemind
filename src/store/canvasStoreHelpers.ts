import {
  DARK_INK_PALETTE,
  LIGHT_INK_PALETTE,
  PAGE_PAPER_PRESETS,
  resolvePageDimensions,
  type DrawTool,
  type PageDocument,
  type PagePaperPreset,
  type PaperBackground,
  type ThemeMode,
  type ToolSizes,
} from '../core/canvas/index.ts';
import type { NewPageBackgroundMode, WorkspacePreferences } from '../core/storage/index.ts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type WorkspaceManagerTab = 'files' | 'export';

export interface ViewportDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CreatePageOptions {
  readonly title?: string;
  readonly background?: PaperBackground;
  readonly folderId?: string | null;
  readonly pageWidth?: number;
  readonly pageHeight?: number;
  readonly paperPreset?: PagePaperPreset;
}

export interface CanvasPrefsInput {
  readonly activePageId: string;
  readonly theme: ThemeMode;
  readonly activeTool: DrawTool;
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly toolSizes: ToolSizes;
  readonly showReferenceGrid: boolean;
  readonly pressureSensitivity: boolean;
  readonly strokeSmoothing: number;
  readonly confirmBeforeClear: boolean;
  readonly defaultNewPageBackground: NewPageBackgroundMode;
}

export function syncDocumentThemeClass(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function buildPreferencesSnapshot(state: CanvasPrefsInput): WorkspacePreferences {
  return {
    activePageId: state.activePageId || null,
    theme: state.theme,
    activeTool: state.activeTool,
    penColor: state.penColor,
    highlighterColor: state.highlighterColor,
    toolSizes: state.toolSizes,
    showReferenceGrid: state.showReferenceGrid,
    pressureSensitivity: state.pressureSensitivity,
    strokeSmoothing: state.strokeSmoothing,
    confirmBeforeClear: state.confirmBeforeClear,
    defaultNewPageBackground: state.defaultNewPageBackground,
  };
}

export function adaptDefaultInkOnThemeSwitch(penColor: string, nextTheme: ThemeMode): string {
  const lightDefault = LIGHT_INK_PALETTE[0] ?? '#18181b';
  const darkDefault = DARK_INK_PALETTE[0] ?? '#f4f4f5';

  if (nextTheme === 'dark' && penColor.toLowerCase() === lightDefault.toLowerCase()) {
    return darkDefault;
  }
  if (nextTheme === 'light' && penColor.toLowerCase() === darkDefault.toLowerCase()) {
    return lightDefault;
  }
  return penColor;
}

export function resolveCreatePageDimensions(
  options: CreatePageOptions | undefined,
  currentPage: PageDocument | undefined,
): { readonly pageWidth: number; readonly pageHeight: number } {
  if (options?.paperPreset) {
    const preset = PAGE_PAPER_PRESETS[options.paperPreset];
    return { pageWidth: preset.width, pageHeight: preset.height };
  }
  if (
    typeof options?.pageWidth === 'number' &&
    options.pageWidth >= 320 &&
    typeof options?.pageHeight === 'number' &&
    options.pageHeight >= 320
  ) {
    return {
      pageWidth: Math.round(options.pageWidth),
      pageHeight: Math.round(options.pageHeight),
    };
  }
  return resolvePageDimensions(currentPage);
}

export function resolveActivePageSize(
  pages: readonly PageDocument[],
  activePageId: string,
  fallbackViewport: ViewportDimensions,
): { readonly pageWidth: number; readonly pageHeight: number } {
  const active = pages.find((p) => p.id === activePageId);
  return resolvePageDimensions(active, fallbackViewport);
}
