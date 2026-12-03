import { describe, expect, it } from 'vitest';
import { Drawing, FIB_LEVELS, geometry, hitTest, TOOLS } from '../src/chart/drawings';
import { IndicatorBook } from '../src/chart/indicatorBook';
import { TimeMap } from '../src/chart/timeMap';

const fmt = (p: number) => p.toFixed(2);

describe('TimeMap (real time <-> bar index)', () => {
  // Bars at 0,1,2 minutes, then a weekend-like gap to 10 minutes.
  const m = new TimeMap();
  m.set([0, 60_000, 120_000, 600_000], 60_000);

  it('maps bar times to their index', () => {
    expect(m.toLogical(60_000)).toBe(1);
    expect(m.toTime(3)).toBe(600_000);
  });

  it('interpolates inside gaps and round-trips', () => {
    const l = m.toLogical(360_000); // halfway through the gap
    expect(l).toBeCloseTo(2.5);
    expect(m.toTime(l)).toBeCloseTo(360_000);
  });

  it('extrapolates one timeframe per bar into the future and the past', () => {
    expect(m.toLogical(600_000 + 5 * 60_000)).toBe(8);
    expect(m.toTime(8)).toBe(900_000);
    expect(m.toLogical(-120_000)).toBe(-2);
  });
});

describe('drawing geometry and hit-testing', () => {
  const line: Drawing = { id: 'a', type: 'trendline', points: [{ time: 0, price: 0 }, { time: 1, price: 1 }] };

  it('a trend line is one segment with two handles', () => {
    const g = geometry(line, [{ x: 10, y: 10 }, { x: 110, y: 60 }], 800, 400, fmt);
    expect(g.segs).toHaveLength(1);
    expect(g.handles).toHaveLength(2);
    expect(hitTest(g, { x: 60, y: 35 })).toEqual({ kind: 'body' });
    expect(hitTest(g, { x: 111, y: 61 })).toEqual({ kind: 'handle', index: 1 });
    expect(hitTest(g, { x: 60, y: 80 })).toBeNull();
  });

  it('a ray extends past its second point, a segment does not', () => {
    const ray = geometry({ ...line, type: 'ray' }, [{ x: 0, y: 0 }, { x: 10, y: 0 }], 800, 400, fmt);
    expect(hitTest({ ...ray, handles: [] }, { x: 500, y: 2 })).toEqual({ kind: 'body' });
    const seg = geometry(line, [{ x: 0, y: 0 }, { x: 10, y: 0 }], 800, 400, fmt);
    expect(hitTest({ ...seg, handles: [] }, { x: 500, y: 2 })).toBeNull();
  });

  it('fib retracement: 1 at the start point, 0 at the end, prices labelled', () => {
    const fib: Drawing = { id: 'f', type: 'fib', points: [{ time: 0, price: 200 }, { time: 1, price: 100 }] };
    const g = geometry(fib, [{ x: 100, y: 0 }, { x: 300, y: 100 }], 800, 400, fmt);
    expect(g.labels.map((l) => l.text)).toEqual(FIB_LEVELS.map((f) => `${f.level} (${fmt(100 + 100 * f.level)})`));
    const level618 = g.segs.find((s) => s.color === '#089981')!;
    expect(level618.a.y).toBeCloseTo(100 - 100 * 0.618);
  });

  it('parallel channel copies the base line through the third point', () => {
    const ch: Drawing = { id: 'c', type: 'channel', points: [{ time: 0, price: 0 }, { time: 1, price: 0 }, { time: 0, price: 0 }] };
    const g = geometry(ch, [{ x: 0, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 140 }], 800, 400, fmt);
    const parallel = g.segs[1];
    expect([parallel.a.y, parallel.b.y]).toEqual([140, 140]);
    expect(hitTest({ ...g, handles: [] }, { x: 100, y: 120 })).toEqual({ kind: 'body' }); // inside the channel
  });

  it('a rectangle is selectable from inside', () => {
    const g = geometry({ ...line, type: 'rect' }, [{ x: 10, y: 10 }, { x: 110, y: 60 }], 800, 400, fmt);
    expect(hitTest({ ...g, handles: [] }, { x: 50, y: 30 })).toEqual({ kind: 'body' });
  });
});

describe('IndicatorBook (O(1) per replay step)', () => {
  const c = (t: number, close: number, volume = 10) => ({ timestamp: t, open: close, high: close, low: close, close, volume });

  it('updating the forming candle equals recomputing from scratch', () => {
    const inc = new IndicatorBook(() => 1);
    inc.reset([c(1, 10), c(2, 11)]);
    inc.upsert(c(3, 12));
    inc.upsert(c(3, 13)); // same candle, new close
    const full = new IndicatorBook(() => 1);
    full.reset([c(1, 10), c(2, 11), c(3, 13)]);
    expect(inc.ema9).toEqual(full.ema9);
    expect(inc.ema21).toEqual(full.ema21);
    expect(inc.vwap).toEqual(full.vwap);
  });

  it('VWAP restarts on a new trading day', () => {
    const b = new IndicatorBook((t) => (t < 3 ? 1 : 2));
    b.reset([c(1, 10), c(2, 20), c(3, 30)]);
    expect(b.vwap).toEqual([10, 15, 30]);
  });
});

describe('every drawing tool', () => {
  const candles = Array.from({ length: 50 }, (_, i) => ({ timestamp: i * 60_000, open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 10 }));
  const ctx = {
    qty: 1,
    pointValue: 20,
    tickSize: 0.25,
    candles: (t0: number, t1: number) => candles.filter((c) => c.timestamp >= t0 && c.timestamp <= t1),
    toPx: (t: number, p: number) => ({ x: t / 60_000 * 10, y: 500 - p * 2 }),
    bars: (t0: number, t1: number) => (t1 - t0) / 60_000,
    tfMs: 60_000,
  };
  const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ time: (i * 7 + 2) * 60_000, price: 110 + (i % 2 ? -5 : 5) + i }));

  it.each(TOOLS.map((t) => [t.type, t.points] as const))('%s draws valid geometry', (type, mode) => {
    const n = typeof mode === 'number' ? (type === 'long' || type === 'short' ? 3 : mode) : 6;
    const d: Drawing = { id: 'x', type, points: pts(n), text: 'hi' };
    const px = d.points.map((p) => ctx.toPx(p.time, p.price));
    const g = geometry(d, px, 800, 500, (v) => v.toFixed(2), ctx);
    expect(g.segs.length + g.fills.length + g.labels.length).toBeGreaterThan(0);
    const nums = [...g.segs.flatMap((s) => [s.a.x, s.a.y, s.b.x, s.b.y]), ...g.fills.flatMap((f) => f.pts.flatMap((q) => [q.x, q.y])), ...g.labels.flatMap((l) => [l.x, l.y])];
    expect(nums.every(Number.isFinite)).toBe(true);
  });

  it('trend-based fib extension projects the AB move from C', () => {
    const d: Drawing = { id: 'e', type: 'fibext', points: [{ time: 0, price: 100 }, { time: 1, price: 120 }, { time: 2, price: 110 }] };
    const g = geometry(d, [{ x: 0, y: 300 }, { x: 50, y: 260 }, { x: 100, y: 280 }], 800, 500, (v) => v.toFixed(2));
    expect(g.labels.map((l) => l.text)).toContain('1 (130.00)');
    expect(g.labels.map((l) => l.text)).toContain('1.618 (142.36)');
  });

  it('price range reports the move, percent and ticks', () => {
    const d: Drawing = { id: 'r', type: 'pricerange', points: [{ time: 0, price: 100 }, { time: 60_000, price: 102.5 }] };
    const g = geometry(d, [{ x: 0, y: 300 }, { x: 50, y: 295 }], 800, 500, (v) => v.toFixed(2), { qty: 1, pointValue: 20, tickSize: 0.25 });
    expect(g.labels[0].text).toBe('+2.50 (+2.50%) 10 ticks');
  });

  it('regression trend fits a straight line exactly to linear closes', () => {
    const d: Drawing = { id: 'g', type: 'regression', points: [{ time: 0, price: 0 }, { time: 49 * 60_000, price: 0 }] };
    const g = geometry(d, [{ x: 0, y: 0 }, { x: 490, y: 0 }], 800, 500, (v) => v.toFixed(2), ctx);
    const mid = g.segs[0];
    expect(mid.a).toEqual(ctx.toPx(0, 100));
    expect(mid.b).toEqual(ctx.toPx(49 * 60_000, 149));
  });

  it('XABCD shows leg ratios', () => {
    const d: Drawing = {
      id: 'h',
      type: 'xabcd',
      points: [
        { time: 0, price: 100 },
        { time: 1, price: 200 },
        { time: 2, price: 138.2 },
        { time: 3, price: 180 },
        { time: 4, price: 120 },
      ],
    };
    const px = d.points.map((p, i) => ({ x: i * 50, y: 400 - p.price }));
    const texts = geometry(d, px, 800, 500, (v) => v.toFixed(2)).labels.map((l) => l.text);
    expect(texts).toContain('0.618');
  });
});

describe('drawing settings (double-click window)', () => {
  // Fib from 100 (start, level 1) at y=100 down to 0 (end, level 0) at y=200.
  const fib: Drawing = { id: 'f', type: 'fib', points: [{ time: 0, price: 100 }, { time: 60_000, price: 0 }] };
  const px = [{ x: 100, y: 100 }, { x: 300, y: 200 }];
  const levelYs = (d: Drawing) => geometry(d, px, 800, 400, fmt).segs.filter((s) => s.a.y === s.b.y).map((s) => s.a.y);

  it('fib: default levels, own levels (switched off ones are not drawn), and a new level', async () => {
    const { defaultLevels } = await import('../src/chart/drawings');
    expect(levelYs(fib)).toHaveLength(7); // 0 … 1; 1.618+ are listed but off
    const lv = defaultLevels('fib').map((l) => (l.value === 0.5 ? { ...l, on: false } : l.value === 1.618 ? { ...l, on: true } : l));
    const ys = levelYs({ ...fib, levels: lv });
    expect(ys).toHaveLength(7);
    expect(ys).not.toContain(150); // 0.5 is off
    expect(ys).toContainEqual(expect.closeTo(200 - 100 * 1.618, 6)); // 1.618 is on
  });

  it('fib: labels show value and price, on the chosen side, or not at all', () => {
    const g = geometry(fib, px, 800, 400, fmt);
    expect(g.labels.find((l) => l.text.startsWith('0.618'))).toMatchObject({ text: '0.618 (61.80)', align: 'right', x: 96 });
    const right = geometry({ ...fib, labelsLeft: false, showPrices: false }, px, 800, 400, fmt);
    expect(right.labels.find((l) => l.text === '0.618')).toMatchObject({ align: 'left', x: 304 });
    expect(geometry({ ...fib, showLabels: false, showPrices: false }, px, 800, 400, fmt).labels).toHaveLength(0);
  });

  it('fib: reverse swaps the ends, extend reaches the chart edges, background and trend line switch off', () => {
    const rev = geometry({ ...fib, reverse: true }, px, 800, 400, fmt);
    expect(rev.labels.find((l) => l.text.startsWith('0 '))!.text).toBe('0 (100.00)');
    const ext = geometry({ ...fib, extendLeft: true, extendRight: true }, px, 800, 400, fmt);
    expect(ext.segs[0].a.x).toBeLessThan(-1000);
    expect(ext.segs[0].b.x).toBeGreaterThan(1000);
    expect(geometry(fib, px, 800, 400, fmt).fills.length).toBe(6);
    const bare = geometry({ ...fib, fill: false, showTrend: false }, px, 800, 400, fmt);
    expect(bare.fills).toHaveLength(0);
    expect(bare.segs.every((s) => !s.dash)).toBe(true);
  });

  it('trend line extends left / right; shapes take a background colour and opacity or none', () => {
    const tl: Drawing = { id: 't', type: 'trendline', points: [{ time: 0, price: 1 }, { time: 1, price: 2 }] };
    const g = geometry({ ...tl, extendRight: true }, [{ x: 0, y: 0 }, { x: 10, y: 0 }], 800, 400, fmt);
    expect(g.segs[0].a.x).toBe(0);
    expect(g.segs[0].b.x).toBeGreaterThan(1000);
    const rect: Drawing = { id: 'r', type: 'rect', points: [{ time: 0, price: 1 }, { time: 1, price: 2 }], color: '#2962ff' };
    const rpx = [{ x: 0, y: 0 }, { x: 10, y: 10 }];
    expect(geometry(rect, rpx, 800, 400, fmt).fills[0].color).toBe('rgba(41,98,255,0.15)');
    expect(geometry({ ...rect, fillColor: '#ff0000', fillOpacity: 0.4 }, rpx, 800, 400, fmt).fills[0].color).toBe('rgba(255,0,0,0.4)');
    expect(geometry({ ...rect, fill: false }, rpx, 800, 400, fmt).fills[0].color).toBe('rgba(0,0,0,0)');
  });

  it('text takes size, bold, italic and colour; style is everything but position and content', async () => {
    const { styleOf } = await import('../src/chart/drawings');
    const t: Drawing = { id: 'x', type: 'text', points: [{ time: 0, price: 1 }], text: 'Hi', fontSize: 20, bold: true, italic: true, textColor: '#000000', color: '#ffeb3b' };
    expect(geometry(t, [{ x: 5, y: 5 }], 800, 400, fmt).labels[0]).toMatchObject({ text: 'Hi', size: 20, bold: true, italic: true, textColor: '#000000', color: '#ffeb3b' });
    expect(styleOf(t)).toEqual({ color: '#ffeb3b', fontSize: 20, bold: true, italic: true, textColor: '#000000' });
  });
});

describe('selecting a fib', () => {
  it('a click between the levels (not only on a line) selects it, fib retracement and extension alike', async () => {
    const fib: Drawing = { id: 'f', type: 'fib', points: [{ time: 0, price: 100 }, { time: 60_000, price: 0 }] };
    expect(hitTest(geometry(fib, [{ x: 100, y: 100 }, { x: 300, y: 200 }], 800, 400, fmt), { x: 200, y: 128 })).toEqual({ kind: 'body' });
    expect(hitTest(geometry(fib, [{ x: 100, y: 100 }, { x: 300, y: 200 }], 800, 400, fmt), { x: 400, y: 128 })).toBeNull();
    const ext: Drawing = { id: 'e', type: 'fibext', points: [{ time: 0, price: 0 }, { time: 1, price: 10 }, { time: 2, price: 5 }] };
    expect(hitTest(geometry(ext, [{ x: 0, y: 200 }, { x: 50, y: 100 }, { x: 100, y: 150 }], 800, 400, fmt), { x: 120, y: 90 })).toEqual({ kind: 'body' });
    const { defaultLevels } = await import('../src/chart/drawings');
    expect(defaultLevels('fibext').filter((l) => !l.on).map((l) => l.value)).toEqual([1.272, 1.414, 2, 3]);
  });
});
