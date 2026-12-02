import type { PaperBackground } from '../../core/canvas/index.ts';

export interface ManagerStatusBanner {
  readonly kind: 'success' | 'error';
  readonly text: string;
}

export const PAPER_LABELS: Record<PaperBackground, string> = {
  blank: '空白',
  dots: '点阵',
  grid: '方格',
  ruled: '横线',
};

export function formatShortTime(ts: number): string {
  const date = new Date(ts);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hours}:${mins}`;
}
