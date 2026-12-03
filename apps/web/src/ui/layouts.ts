/**
 * Multi-chart layouts, like TradingView's: 1, 2, 3 or 4 charts in different arrangements.
 * Each layout is a CSS grid; cells are named a, b, c, d in reading order.
 */
import type { Timeframe } from '@fundedgym/engine';

export interface Layout {
  id: string;
  label: string;
  cells: number;
  columns: string;
  rows: string;
  areas: string;
}

const L = (id: string, label: string, areas: string[], columns: string, rows: string): Layout => ({
  id,
  label,
  cells: new Set(areas.join(' ').split(/\s+/)).size,
  columns,
  rows,
  areas: areas.map((r) => `"${r}"`).join(' '),
});

export const LAYOUTS: Layout[] = [
  L('1', 'Single chart', ['a'], '1fr', '1fr'),
  L('2v', '2 side by side', ['a b'], '1fr 1fr', '1fr'),
  L('2h', '2 stacked', ['a', 'b'], '1fr', '1fr 1fr'),
  L('3v', '3 columns', ['a b c'], '1fr 1fr 1fr', '1fr'),
  L('3h', '3 rows', ['a', 'b', 'c'], '1fr', '1fr 1fr 1fr'),
  L('3l', '1 large left, 2 right', ['a b', 'a c'], '1.6fr 1fr', '1fr 1fr'),
  L('3r', '2 left, 1 large right', ['a c', 'b c'], '1fr 1.6fr', '1fr 1fr'),
  L('3t', '1 large top, 2 below', ['a a', 'b c'], '1fr 1fr', '1.4fr 1fr'),
  L('3b', '2 on top, 1 large below', ['a b', 'c c'], '1fr 1fr', '1fr 1.4fr'),
  L('4', '2 × 2', ['a b', 'c d'], '1fr 1fr', '1fr 1fr'),
  L('4v', '4 columns', ['a b c d'], '1fr 1fr 1fr 1fr', '1fr'),
  L('4h', '4 rows', ['a', 'b', 'c', 'd'], '1fr', '1fr 1fr 1fr 1fr'),
  L('4l', '1 large left, 3 right', ['a b', 'a c', 'a d'], '1.6fr 1fr', '1fr 1fr 1fr'),
  L('4t', '1 large top, 3 below', ['a a a', 'b c d'], '1fr 1fr 1fr', '1.4fr 1fr'),
];

export const CELL_NAMES = ['a', 'b', 'c', 'd'];

/** Timeframes new cells start with: execution chart first, then higher timeframes. */
export const DEFAULT_CELL_TFS: Timeframe[] = ['1m', '5m', '1h', 'D'];

export function layoutById(id: string | undefined): Layout {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
}
