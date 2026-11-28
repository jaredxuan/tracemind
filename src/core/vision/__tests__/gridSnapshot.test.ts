import { describe, expect, it } from 'vitest';
import { GRID_COLS, GRID_COLUMN_LABELS, GRID_ROWS, computeGridMetrics } from '../gridSnapshot.ts';

describe('gridSnapshot computeGridMetrics', () => {
  it('computes 10x10 cells labeled A1 through J10 with exact pixel dimensions', () => {
    const metrics = computeGridMetrics(1000, 800);

    expect(metrics.width).toBe(1000);
    expect(metrics.height).toBe(800);
    expect(metrics.cellWidth).toBe(100);
    expect(metrics.cellHeight).toBe(80);
    expect(metrics.colTicks).toHaveLength(GRID_COLS);
    expect(metrics.rowTicks).toHaveLength(GRID_ROWS);
    expect(metrics.cells).toHaveLength(100);

    expect(metrics.cells[0]).toMatchObject({
      label: 'A1',
      col: 0,
      row: 0,
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });

    const lastCell = metrics.cells[metrics.cells.length - 1];
    expect(lastCell).toMatchObject({
      label: 'J10',
      col: 9,
      row: 9,
      x: 900,
      y: 720,
    });
  });

  it('produces accurate pixel ruler offsets across non-round viewport sizes', () => {
    const metrics = computeGridMetrics(978.4, 943.2);
    expect(metrics.width).toBe(978);
    expect(metrics.height).toBe(943);
    expect(metrics.colTicks.map((t) => t.label)).toEqual([...GRID_COLUMN_LABELS]);
    expect(metrics.colTicks[0]?.pixelOffset).toBe(0);
    expect(metrics.colTicks[5]?.pixelOffset).toBe(489);
    expect(metrics.rowTicks[5]?.pixelOffset).toBe(472);
  });
});
