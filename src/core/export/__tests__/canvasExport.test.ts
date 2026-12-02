import { describe, expect, it } from 'vitest';
import { computeStrokeBoundingBox } from '../../canvas/eraser.ts';
import type { FolderDocument, PageDocument, Stroke } from '../../canvas/types.ts';
import { buildAiOverlaySvgFragment } from '../aiOverlayExport.ts';
import {
  exportPageToSvgString,
  parseWorkspaceBackup,
  parseWorkspaceBackupBundle,
  sanitizeExportFileName,
  serializeWorkspaceBackup,
} from '../canvasExport.ts';

function samplePage(): PageDocument {
  return {
    id: 'page-orig-1',
    title: '几何推导笔记',
    order: 0,
    background: 'grid',
    createdAt: 1000,
    updatedAt: 2000,
  };
}

function sampleStrokes(): Stroke[] {
  const pts = [
    { x: 100, y: 120, pressure: 0.5, t: 0 },
    { x: 240, y: 180, pressure: 0.6, t: 16 },
    { x: 320, y: 200, pressure: 0.5, t: 32 },
  ];
  return [
    {
      id: 'stroke-1',
      pageId: 'page-orig-1',
      points: pts,
      style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
      bbox: computeStrokeBoundingBox(pts, 4),
      createdAt: 100,
    },
    {
      id: 'stroke-2',
      pageId: 'page-orig-1',
      points: [
        { x: 360, y: 200, pressure: 0.5, t: 0 },
        { x: 420, y: 200, pressure: 0.5, t: 8 },
      ],
      style: { tool: 'pen', color: '#10b981', size: 12, opacity: 1 },
      bbox: { minX: 350, minY: 185, maxX: 430, maxY: 215 },
      createdAt: 200,
      textAnnotation: {
        text: '直角 90°',
        x: 390,
        y: 200,
        fontSize: 18,
        color: '#10b981',
      },
    },
  ];
}

describe('canvasExport utilities', () => {
  it('sanitizes filenames across OS-restricted characters cleanly', () => {
    expect(sanitizeExportFileName('  代数 / 第 1 页:测试*?  ')).toBe('代数-第-1-页-测试');
    expect(sanitizeExportFileName('   ', 'fallback-note')).toBe('fallback-note');
  });

  it('exports SVG with paper background pattern, stroke paths, text annotations, and AI anchors/overlay', () => {
    const svg = exportPageToSvgString({
      width: 1000,
      height: 800,
      strokes: sampleStrokes(),
      background: 'grid',
      theme: 'light',
      includeBackground: true,
      title: '几何测试',
      aiOverlay: {
        defaultColor: '#06b6d4',
        vectorOffset: { dx: 12, dy: -8 },
        traceAnchors: [
          {
            id: 'a1',
            number: 1,
            x: 220,
            y: 160,
            radius: 36,
            title: '辅助线锚点',
            detail: '观察中点连线',
            stepIndex: 0,
          },
        ],
        tracePaths: [{ id: 't1', d: 'M 100 120 L 320 200', stepLabel: '连线' }],
        traceLabels: [
          {
            id: 'l1',
            text: '辅助线',
            x: 210,
            y: 145,
            color: '#06b6d4',
            fontSize: 16,
            stepIndex: 0,
          },
        ],
      },
    });

    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="800"');
    expect(svg).toContain('url(#tm-grid)');
    expect(svg).toContain('<g id="tracemind-strokes">');
    expect(svg).toContain('直角 90°');
    expect(svg).toContain('M 100 120 L 320 200');
    expect(svg).toContain('辅助线');
    expect(svg).toContain('id="tracemind-ai-anchors"');
    expect(svg).toContain('data-anchor-number="1"');
    expect(svg).toContain('辅助线锚点');
    expect(svg).toContain('translate(12.0 -8.0)');
  });

  it('exports transparent SVG cleanly when includeBackground is false', () => {
    const svg = exportPageToSvgString({
      width: 800,
      height: 600,
      strokes: sampleStrokes(),
      background: 'dots',
      theme: 'dark',
      includeBackground: false,
    });

    expect(svg).not.toContain('url(#tm-dots)');
    // Dark theme neutral primary ink adapts #18181b -> #f4f4f5
    expect(svg).toContain('#f4f4f5');
  });

  it('round-trips workspace JSON backup with fresh non-colliding UUIDs and folder mapping', () => {
    const folder: FolderDocument = {
      id: 'folder-orig-1',
      name: '数学笔记',
      order: 0,
      isExpanded: true,
      createdAt: 900,
      updatedAt: 900,
    };
    const page: PageDocument = {
      ...samplePage(),
      folderId: folder.id,
    };
    const strokes = sampleStrokes();
    const json = serializeWorkspaceBackup([{ page, strokes }], 'workspace', [folder]);
    const bundle = parseWorkspaceBackupBundle(json, 3, 2);

    expect(bundle.folders).toHaveLength(1);
    expect(bundle.folders[0]?.name).toBe('数学笔记');
    expect(bundle.folders[0]?.id).not.toBe(folder.id);
    expect(bundle.folders[0]?.order).toBe(2);

    const imported = bundle.pages;
    expect(imported).toHaveLength(1);
    const restored = imported[0]!;
    expect(restored.page.title).toBe('几何推导笔记');
    expect(restored.page.folderId).toBe(bundle.folders[0]?.id);
    expect(restored.page.background).toBe('grid');
    expect(restored.page.order).toBe(3);
    expect(restored.page.id).not.toBe(page.id);
    expect(restored.strokes).toHaveLength(2);
    expect(restored.strokes[0]?.pageId).toBe(restored.page.id);
    expect(restored.strokes[0]?.id).not.toBe(strokes[0]?.id);
    expect(restored.strokes[1]?.textAnnotation?.text).toBe('直角 90°');

    // Backward-compatible flat array parser still returns pages
    expect(parseWorkspaceBackup(json, 0)).toHaveLength(1);
  });

  it('rejects invalid backup files with clear error messages and clamps text annotation fontSize', () => {
    expect(() => parseWorkspaceBackup('not-json')).toThrow();
    expect(() => parseWorkspaceBackup(JSON.stringify({ format: 'other' }))).toThrow();

    const json = serializeWorkspaceBackup(
      [
        {
          page: samplePage(),
          strokes: [
            {
              ...sampleStrokes()[1]!,
              textAnnotation: {
                text: '极大字号测试',
                x: 100,
                y: 100,
                fontSize: 999,
                color: '#10b981',
              },
            },
          ],
        },
      ],
      'page',
    );
    const parsed = parseWorkspaceBackupBundle(json);
    expect(parsed.pages[0]?.strokes[0]?.textAnnotation?.fontSize).toBe(96);
  });

  it('preserves empty-points textAnnotation and shape objects on JSON backup roundtrip', () => {
    const emptyPointText: Stroke = {
      id: 'txt-no-pts',
      pageId: 'page-orig-1',
      points: [],
      style: { tool: 'pen', color: '#18181b', size: 4, opacity: 1 },
      bbox: { minX: 90, minY: 140, maxX: 210, maxY: 170 },
      createdAt: 100,
      textAnnotation: {
        text: '纯文本标注无 points',
        x: 100,
        y: 150,
        fontSize: 18,
        color: '#0284c7',
        align: 'left',
      },
    };
    const emptyPointRect: Stroke = {
      id: 'rect-no-pts',
      pageId: 'page-orig-1',
      points: [],
      style: { tool: 'pen', color: '#18181b', size: 3, opacity: 1 },
      bbox: { minX: 300, minY: 200, maxX: 460, maxY: 320 },
      createdAt: 101,
      shape: { kind: 'rect', x: 300, y: 200, width: 160, height: 120, filled: true },
    };

    const json = serializeWorkspaceBackup(
      [{ page: samplePage(), strokes: [emptyPointText, emptyPointRect] }],
      'page',
    );
    const parsed = parseWorkspaceBackupBundle(json);
    expect(parsed.pages[0]?.strokes).toHaveLength(2);
    expect(parsed.pages[0]?.strokes[0]?.textAnnotation?.text).toBe('纯文本标注无 points');
    expect(parsed.pages[0]?.strokes[0]?.textAnnotation?.align).toBe('left');
    expect(parsed.pages[0]?.strokes[1]?.shape?.kind).toBe('rect');
    expect(parsed.pages[0]?.strokes[1]?.shape?.filled).toBe(true);
  });

  it('uses high-contrast dark numerals on light anchor badge fills in dark mode SVG export', () => {
    const darkSvg = buildAiOverlaySvgFragment(1000, 600, 'dark', '#1e2126', {
      defaultColor: '#f4f4f5',
      traceAnchors: [
        {
          id: 'a-light',
          number: 1,
          x: 200,
          y: 200,
          radius: 36,
          title: '浅色高亮',
          detail: '暗色主题反差验证',
          color: '#18181b',
          stepIndex: 0,
        },
        {
          id: 'a-dark',
          number: 2,
          x: 400,
          y: 200,
          radius: 36,
          title: '深蓝描边',
          detail: '白字反差验证',
          color: '#0284c7',
          stepIndex: 1,
        },
      ],
      tracePaths: [],
      traceLabels: [],
    });

    // `#18181b` resolves to `#f4f4f5` in dark theme, so badge numeral switches to `#18181b`
    expect(darkSvg).toContain('fill="#f4f4f5"');
    expect(darkSvg).toContain('fill="#18181b"');
    // `#0284c7` stays dark enough to keep crisp white `#ffffff` numeral
    expect(darkSvg).toContain('fill="#ffffff"');
  });
});
