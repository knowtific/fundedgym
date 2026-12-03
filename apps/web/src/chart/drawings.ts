/**
 * Drawing model, tool catalogue and geometry. No chart-library code here: drawings are stored
 * in data space (UTC time + price) and turned into pixel geometry by `geometry()`, which the
 * renderer paints and the controller hit-tests. Saved drawings therefore stay valid across
 * timeframes, zoom levels and a chart-library swap.
 *
 * The catalogue mirrors TradingView's left toolbar groups: lines, Fibonacci & Gann, patterns,
 * forecasting & measurement, shapes and annotations.
 */
import type { StudyCandle } from '@fundedgym/engine';

export type DrawingType =
  // lines
  | 'trendline'
  | 'ray'
  | 'infoline'
  | 'extended'
  | 'trendangle'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'crossline'
  | 'channel'
  | 'regression'
  | 'pitchfork'
  | 'schiff'
  | 'modschiff'
  // fibonacci & gann
  | 'fib'
  | 'fibext'
  | 'fibchannel'
  | 'fibtime'
  | 'fibfan'
  | 'fibcircles'
  | 'gannbox'
  | 'gannsquare'
  | 'gannfan'
  // patterns
  | 'xabcd'
  | 'abcd'
  | 'headshoulders'
  | 'trianglepattern'
  | 'threedrives'
  | 'elliottimpulse'
  | 'elliottcorrection'
  | 'elliotttriangle'
  | 'cycliclines'
  | 'timecycles'
  | 'sineline'
  // forecasting & measurement
  | 'long'
  | 'short'
  | 'pricerange'
  | 'daterange'
  | 'datepricerange'
  | 'avwap'
  | 'volprofile'
  // shapes
  | 'brush'
  | 'highlighter'
  | 'arrow'
  | 'arrowup'
  | 'arrowdown'
  | 'rect'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'path'
  | 'polyline'
  | 'curve'
  // annotations
  | 'text'
  | 'note'
  | 'callout'
  | 'pricelabel'
  | 'flag';

export interface DrawPoint {
  /** UTC epoch ms. */
  time: number;
  price: number;
}

/** One level of a Fibonacci tool (value 0.618 = 61.8%). */
export interface FibLevel {
  value: number;
  color: string;
  on: boolean;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: DrawPoint[];
  text?: string;
  color?: string;
  /** Line width in px (default 1.5). */
  width?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  // ---- settings (the drawing's Settings window; all optional, defaults as TradingView) ----
  /** Fibonacci levels (fib, fib extension, fib channel). Missing = the tool's defaults. */
  levels?: FibLevel[];
  extendLeft?: boolean;
  extendRight?: boolean;
  /** Fib retracement measured from the other end. */
  reverse?: boolean;
  /** Level values (e.g. "0.618") next to the lines. Default on. */
  showLabels?: boolean;
  /** Prices next to the lines. Default on. */
  showPrices?: boolean;
  /** Labels on the left (default) or the right of the levels. */
  labelsLeft?: boolean;
  /** The dashed line between a fib's two points. Default on. */
  showTrend?: boolean;
  /** Background of shapes, channels and fib bands. Default on. */
  fill?: boolean;
  fillColor?: string;
  /** 0–1. */
  fillOpacity?: number;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
}

/** Everything about a drawing that is style (saved as a tool's default), not position or content. */
export const STYLE_KEYS = [
  'color', 'width', 'dash', 'levels', 'extendLeft', 'extendRight', 'reverse', 'showLabels', 'showPrices', 'labelsLeft', 'showTrend',
  'fill', 'fillColor', 'fillOpacity', 'textColor', 'fontSize', 'bold', 'italic',
] as const satisfies ReadonlyArray<keyof Drawing>;
export type DrawingStyle = Partial<Pick<Drawing, (typeof STYLE_KEYS)[number]>>;

export function styleOf(d: Drawing): DrawingStyle {
  const out: DrawingStyle = {};
  for (const k of STYLE_KEYS) if (d[k] !== undefined) (out as Record<string, unknown>)[k] = structuredClone(d[k]);
  return out;
}

/** How a tool collects points: a fixed count, freehand while dragging, or clicks until double-click. */
export type PointMode = number | 'free' | 'multi';

export type ToolGroup = 'lines' | 'fib' | 'patterns' | 'forecast' | 'shapes' | 'annotations';

export interface ToolDef {
  type: DrawingType;
  label: string;
  group: ToolGroup;
  /** Sub-heading inside the group's menu. */
  section: string;
  points: PointMode;
  /** Asks for text when placed. */
  text?: boolean;
}

const T = (type: DrawingType, label: string, group: ToolGroup, section: string, points: PointMode, text = false): ToolDef => ({
  type,
  label,
  group,
  section,
  points,
  text,
});

export const TOOLS: ToolDef[] = [
  T('trendline', 'Trend line', 'lines', 'Lines', 2),
  T('ray', 'Ray', 'lines', 'Lines', 2),
  T('infoline', 'Info line', 'lines', 'Lines', 2),
  T('extended', 'Extended line', 'lines', 'Lines', 2),
  T('trendangle', 'Trend angle', 'lines', 'Lines', 2),
  T('hline', 'Horizontal line', 'lines', 'Lines', 1),
  T('hray', 'Horizontal ray', 'lines', 'Lines', 1),
  T('vline', 'Vertical line', 'lines', 'Lines', 1),
  T('crossline', 'Cross line', 'lines', 'Lines', 1),
  T('channel', 'Parallel channel', 'lines', 'Channels', 3),
  T('regression', 'Regression trend', 'lines', 'Channels', 2),
  T('pitchfork', 'Pitchfork', 'lines', 'Pitchforks', 3),
  T('schiff', 'Schiff pitchfork', 'lines', 'Pitchforks', 3),
  T('modschiff', 'Modified Schiff pitchfork', 'lines', 'Pitchforks', 3),

  T('fib', 'Fib retracement', 'fib', 'Fibonacci', 2),
  T('fibext', 'Trend-based fib extension (projection)', 'fib', 'Fibonacci', 3),
  T('fibchannel', 'Fib channel', 'fib', 'Fibonacci', 3),
  T('fibtime', 'Fib time zone', 'fib', 'Fibonacci', 2),
  T('fibfan', 'Fib speed resistance fan', 'fib', 'Fibonacci', 2),
  T('fibcircles', 'Fib circles', 'fib', 'Fibonacci', 2),
  T('gannbox', 'Gann box', 'fib', 'Gann', 2),
  T('gannsquare', 'Gann square', 'fib', 'Gann', 2),
  T('gannfan', 'Gann fan', 'fib', 'Gann', 2),

  T('xabcd', 'XABCD pattern', 'patterns', 'Chart patterns', 5),
  T('abcd', 'ABCD pattern', 'patterns', 'Chart patterns', 4),
  T('headshoulders', 'Head and shoulders', 'patterns', 'Chart patterns', 7),
  T('trianglepattern', 'Triangle pattern', 'patterns', 'Chart patterns', 4),
  T('threedrives', 'Three drives pattern', 'patterns', 'Chart patterns', 7),
  T('elliottimpulse', 'Elliott impulse wave (12345)', 'patterns', 'Elliott waves', 6),
  T('elliottcorrection', 'Elliott correction wave (ABC)', 'patterns', 'Elliott waves', 4),
  T('elliotttriangle', 'Elliott triangle wave (ABCDE)', 'patterns', 'Elliott waves', 6),
  T('cycliclines', 'Cyclic lines', 'patterns', 'Cycles', 2),
  T('timecycles', 'Time cycles', 'patterns', 'Cycles', 2),
  T('sineline', 'Sine line', 'patterns', 'Cycles', 2),

  T('long', 'Long position', 'forecast', 'Forecasting', 1),
  T('short', 'Short position', 'forecast', 'Forecasting', 1),
  T('pricerange', 'Price range', 'forecast', 'Measurers', 2),
  T('daterange', 'Date range', 'forecast', 'Measurers', 2),
  T('datepricerange', 'Date and price range', 'forecast', 'Measurers', 2),
  T('avwap', 'Anchored VWAP', 'forecast', 'Volume-based', 1),
  T('volprofile', 'Fixed range volume profile', 'forecast', 'Volume-based', 2),

  T('brush', 'Brush', 'shapes', 'Brushes', 'free'),
  T('highlighter', 'Highlighter', 'shapes', 'Brushes', 'free'),
  T('arrow', 'Arrow', 'shapes', 'Arrows', 2),
  T('arrowup', 'Arrow mark up', 'shapes', 'Arrows', 1),
  T('arrowdown', 'Arrow mark down', 'shapes', 'Arrows', 1),
  T('rect', 'Rectangle', 'shapes', 'Shapes', 2),
  T('circle', 'Circle', 'shapes', 'Shapes', 2),
  T('ellipse', 'Ellipse', 'shapes', 'Shapes', 2),
  T('triangle', 'Triangle', 'shapes', 'Shapes', 3),
  T('path', 'Path', 'shapes', 'Shapes', 'multi'),
  T('polyline', 'Polyline', 'shapes', 'Shapes', 'multi'),
  T('curve', 'Curve', 'shapes', 'Shapes', 3),

  T('text', 'Text', 'annotations', 'Text & notes', 1, true),
  T('note', 'Note', 'annotations', 'Text & notes', 1, true),
  T('callout', 'Callout', 'annotations', 'Text & notes', 2, true),
  T('pricelabel', 'Price label', 'annotations', 'Labels', 1),
  T('flag', 'Flag mark', 'annotations', 'Labels', 1),
];

export const TOOL_BY_TYPE = new Map(TOOLS.map((t) => [t.type, t]));

/** Points each fixed-point tool needs (free/multi tools are not in here). */
export const TOOL_POINTS = Object.fromEntries(TOOLS.map((t) => [t.type, typeof t.points === 'number' ? t.points : 0])) as Record<
  DrawingType,
  number
>;

export const DEFAULT_COLOR = '#2962ff';

/** TradingView's default Fibonacci retracement levels and colours. 1 = start point, 0 = end point. */
export const FIB_LEVELS: Array<{ level: number; color: string }> = [
  { level: 0, color: '#787b86' },
  { level: 0.236, color: '#f23645' },
  { level: 0.382, color: '#ff9800' },
  { level: 0.5, color: '#4caf50' },
  { level: 0.618, color: '#089981' },
  { level: 0.786, color: '#00bcd4' },
  { level: 1, color: '#787b86' },
];

const FIB_EXT_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618, 3.618, 4.236];
const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#f23645', '#9c27b0', '#e91e63'];

/** Common extra levels, listed but switched off (tick them in the drawing's settings). */
const EXTRA_LEVELS: FibLevel[] = [
  { value: 1.272, color: '#ff9800', on: false },
  { value: 1.414, color: '#4caf50', on: false },
  { value: 2, color: '#00bcd4', on: false },
  { value: 3, color: '#787b86', on: false },
];

/** The tool's default levels: TradingView's, plus common extensions switched off. */
export function defaultLevels(type: DrawingType): FibLevel[] {
  if (type === 'fib')
    return [
      ...FIB_LEVELS.map((l) => ({ value: l.level, color: l.color, on: true })),
      ...EXTRA_LEVELS.slice(0, 2),
      { value: 1.618, color: '#2962ff', on: false },
      EXTRA_LEVELS[2],
      { value: 2.618, color: '#f23645', on: false },
      EXTRA_LEVELS[3],
      { value: 3.618, color: '#9c27b0', on: false },
      { value: 4.236, color: '#e91e63', on: false },
    ];
  if (type === 'fibext')
    return [...FIB_EXT_LEVELS.map((value, i) => ({ value, color: FIB_COLORS[i % FIB_COLORS.length], on: true })), ...EXTRA_LEVELS].sort((a, b) => a.value - b.value);
  if (type === 'fibchannel') return [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618].map((value, i) => ({ value, color: FIB_COLORS[i], on: true }));
  return [];
}

/** The drawing's levels (its own, else the tool's defaults). */
export const levelsOf = (d: Drawing): FibLevel[] => (d.levels?.length ? d.levels : defaultLevels(d.type));

const FILL_TYPES = new Set<DrawingType>(['fib', 'channel', 'regression', 'pitchfork', 'schiff', 'modschiff', 'gannbox', 'gannsquare', 'xabcd', 'abcd', 'headshoulders', 'trianglepattern', 'threedrives', 'rect', 'circle', 'ellipse', 'triangle']);

/** Which sections a drawing's Settings window shows. */
export function settingsFor(type: DrawingType) {
  const text = Boolean(TOOL_BY_TYPE.get(type)?.text);
  return {
    levels: type === 'fib' || type === 'fibext' || type === 'fibchannel',
    extend: type === 'fib' || type === 'fibext' || type === 'trendline' || type === 'infoline',
    reverse: type === 'fib',
    labels: type === 'fib' || type === 'fibext',
    trend: type === 'fib',
    fill: FILL_TYPES.has(type),
    text,
    /** Text tools have no line to style. */
    line: !['text', 'note', 'pricelabel'].includes(type),
  };
}

export interface Px {
  x: number;
  y: number;
}

export interface Seg {
  a: Px;
  b: Px;
  color: string;
  width: number;
  dash?: number[];
  /** Arrowhead at b. */
  arrow?: boolean;
}

export interface Label {
  x: number;
  y: number;
  text: string;
  color: string;
  align: 'left' | 'right' | 'center';
  boxed?: boolean;
  /** Font size in px (default 12), bold, italic. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  /** Text colour of a boxed label (default white). */
  textColor?: string;
}

export interface Geometry {
  segs: Seg[];
  fills: Array<{ pts: Px[]; color: string }>;
  labels: Label[];
  handles: Px[];
  /** Click inside this polygon selects the drawing (shapes, channels, boxes, text). */
  body?: Px[];
}

export interface GeometryContext {
  /** Contracts for the position tool labels. */
  qty: number;
  pointValue: number;
  tickSize?: number;
  /** Candles of the chart between two times (inclusive), for regression/AVWAP/volume profile. */
  candles?: (t0: number, t1: number) => StudyCandle[];
  /** Data point -> pixel, for tools that plot computed values. */
  toPx?: (time: number, price: number) => Px | null;
  /** Bars between two times on this chart (fractional). */
  bars?: (t0: number, t1: number) => number;
  /** Timeframe label, e.g. "5m", for measurement labels. */
  tfLabel?: string;
  tfMs?: number;
}

export interface PositionToolInfo {
  side: 'long' | 'short';
  entry: number;
  stop: number;
  target: number;
  rr: number;
}

export function positionToolInfo(d: Drawing): PositionToolInfo | null {
  if ((d.type !== 'long' && d.type !== 'short') || d.points.length < 3) return null;
  const entry = d.points[0].price;
  const stop = d.points[1].price;
  const target = d.points[2].price;
  const risk = Math.abs(entry - stop);
  return { side: d.type, entry, stop, target, rr: risk > 0 ? Math.abs(target - entry) / risk : 0 };
}

/** Turns a freshly clicked position tool (1 point) into entry/stop/target with defaults. */
export function expandPositionTool(d: Drawing, stopDistance: number, rr: number, endTime: number): Drawing {
  const p0 = d.points[0];
  const dir = d.type === 'long' ? 1 : -1;
  return {
    ...d,
    points: [
      { time: p0.time, price: p0.price },
      { time: endTime, price: p0.price - dir * stopDistance },
      { time: endTime, price: p0.price + dir * stopDistance * rr },
    ],
  };
}

/**
 * Moves handle `index` of a drawing to `pt`. Most tools move that point. Position tools have
 * four handles (entry, stop, target, right edge) that each change one thing, as on TradingView.
 */
export function applyHandle(d: Drawing, index: number, pt: DrawPoint): void {
  if (d.type === 'long' || d.type === 'short') {
    if (index === 0) d.points[0] = { time: pt.time, price: pt.price };
    else if (index === 1) d.points[1] = { ...d.points[1], price: pt.price };
    else if (index === 2) d.points[2] = { ...d.points[2], price: pt.price };
    else if (index === 3) {
      d.points[1] = { ...d.points[1], time: pt.time };
      d.points[2] = { ...d.points[2], time: pt.time };
    }
    return;
  }
  if (index < d.points.length) d.points[index] = { time: pt.time, price: pt.price };
}

// ---- geometry helpers -----------------------------------------------------------------------

const FAR = 100_000;
const P = (x: number, y: number): Px => ({ x, y });

function along(a: Px, b: Px, t: number): Px {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Point far along the direction a→b (rays and extended lines). */
function farPoint(a: Px, b: Px, sign: 1 | -1): Px {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: a.x + (sign * dx * FAR) / len, y: a.y + (sign * dy * FAR) / len };
}

export function alpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function ellipsePts(cx: number, cy: number, rx: number, ry: number, n = 64, from = 0, to = Math.PI * 2): Px[] {
  const out: Px[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push(P(cx + rx * Math.cos(a), cy + ry * Math.sin(a)));
  }
  return out;
}

const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
const fmtSigned = (v: number, fmt: (p: number) => string) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`;

function durationLabel(bars: number, ctx: GeometryContext): string {
  const n = Math.round(Math.abs(bars));
  const ms = n * (ctx.tfMs ?? 60_000);
  const mins = Math.round(ms / 60_000);
  const span = mins >= 1440 ? `${(mins / 1440).toFixed(1)}d` : mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  return `${n} bar${n === 1 ? '' : 's'}, ${span}`;
}

/**
 * Pixel geometry for a drawing.
 * @param px  the drawing's points converted to pixels (same order as points)
 * @param fmt price formatter for labels
 */
export function geometry(
  d: Drawing,
  px: Px[],
  width: number,
  height: number,
  fmt: (p: number) => string,
  ctx: GeometryContext = { qty: 1, pointValue: 1 },
): Geometry {
  const color = d.color ?? DEFAULT_COLOR;
  const lw = d.width ?? 1.5;
  const dash = d.dash === 'dashed' ? [6, 4] : d.dash === 'dotted' ? [2, 3] : undefined;
  const g: Geometry = { segs: [], fills: [], labels: [], handles: [...px] };
  const line = (a: Px, b: Px, extra: Partial<Seg> = {}) => g.segs.push({ a, b, color, width: lw, dash, ...extra });
  const poly = (pts: Px[], closed = false, extra: Partial<Seg> = {}) => {
    for (let i = 1; i < pts.length; i++) line(pts[i - 1], pts[i], extra);
    if (closed && pts.length > 2) line(pts[pts.length - 1], pts[0], extra);
  };
  const label = (x: number, y: number, text: string, l: Partial<Label> = {}) =>
    g.labels.push({ x, y, text, color, align: 'left', ...l });
  const [p0, p1, p2] = px;
  const pt = d.points;
  /** A background: the user's colour / opacity, or none when switched off. */
  const bg = (a: number) => (d.fill === false ? 'rgba(0,0,0,0)' : alpha(d.fillColor ?? color, d.fillOpacity ?? a));
  const font = { size: d.fontSize, bold: d.bold, italic: d.italic };

  switch (d.type) {
    // ---- lines --------------------------------------------------------------------------
    case 'trendline':
      if (p1) line(d.extendLeft ? farPoint(p1, p0, 1) : p0, d.extendRight ? farPoint(p0, p1, 1) : p1);
      break;
    case 'ray':
      if (p1) line(p0, farPoint(p0, p1, 1));
      break;
    case 'extended':
      if (p1) line(farPoint(p0, p1, -1), farPoint(p0, p1, 1));
      break;
    case 'infoline': {
      if (!p1) break;
      line(d.extendLeft ? farPoint(p1, p0, 1) : p0, d.extendRight ? farPoint(p0, p1, 1) : p1);
      const dp = pt[1].price - pt[0].price;
      const bars = ctx.bars ? ctx.bars(pt[0].time, pt[1].time) : 0;
      const ang = (Math.atan2(p0.y - p1.y, p1.x - p0.x) * 180) / Math.PI;
      label(p1.x + 8, p1.y, `${fmtSigned(dp, fmt)} (${fmtPct((dp / pt[0].price) * 100)}) · ${durationLabel(bars, ctx)} · ${ang.toFixed(1)}°`, { boxed: true });
      break;
    }
    case 'trendangle': {
      if (!p1) break;
      line(p0, p1);
      line(p0, P(p0.x + 60, p0.y), { dash: [3, 3], width: 1 });
      const ang = Math.atan2(p0.y - p1.y, p1.x - p0.x);
      const arc = ellipsePts(p0.x, p0.y, 28, 28, 24, -ang, 0);
      poly(arc, false, { width: 1 });
      label(p0.x + 34, p0.y - 10, `${((ang * 180) / Math.PI).toFixed(1)}°`);
      break;
    }
    case 'hline':
      line(P(-FAR, p0.y), P(FAR, p0.y));
      break;
    case 'hray':
      line(p0, P(FAR, p0.y));
      break;
    case 'vline':
      line(P(p0.x, -FAR), P(p0.x, FAR));
      break;
    case 'crossline':
      line(P(-FAR, p0.y), P(FAR, p0.y));
      line(P(p0.x, -FAR), P(p0.x, FAR));
      break;
    case 'channel': {
      if (!p1) break;
      line(p0, p1);
      if (p2) {
        // Offset of the third point from the base line, applied to both ends.
        const t = Math.abs(p1.x - p0.x) < 1e-9 ? 0 : (p2.x - p0.x) / (p1.x - p0.x);
        const dy = p2.y - along(p0, p1, t).y;
        const q0 = P(p0.x, p0.y + dy);
        const q1 = P(p1.x, p1.y + dy);
        line(q0, q1);
        line(P(p0.x, p0.y + dy / 2), P(p1.x, p1.y + dy / 2), { width: 1, dash: [4, 4] });
        g.fills.push({ pts: [p0, p1, q1, q0], color: bg(0.12) });
        g.body = [p0, p1, q1, q0];
      }
      break;
    }
    case 'regression': {
      if (!p1 || !ctx.candles || !ctx.toPx) {
        if (p1) line(p0, p1);
        break;
      }
      const t0 = Math.min(pt[0].time, pt[1].time);
      const t1 = Math.max(pt[0].time, pt[1].time);
      const cs = ctx.candles(t0, t1);
      if (cs.length < 2) {
        line(p0, p1);
        break;
      }
      // Least squares on bar index vs close, as TradingView's regression trend.
      const n = cs.length;
      let sx = 0;
      let sy = 0;
      let sxy = 0;
      let sxx = 0;
      cs.forEach((c, i) => {
        sx += i;
        sy += c.close;
        sxy += i * c.close;
        sxx += i * i;
      });
      const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
      const icpt = (sy - slope * sx) / n;
      let dev = 0;
      cs.forEach((c, i) => (dev += (c.close - (icpt + slope * i)) ** 2));
      dev = Math.sqrt(dev / n) * 2;
      const at = (i: number, off: number) => ctx.toPx!(cs[i].timestamp, icpt + slope * i + off);
      const a0 = at(0, 0);
      const a1 = at(n - 1, 0);
      const u0 = at(0, dev);
      const u1 = at(n - 1, dev);
      const l0 = at(0, -dev);
      const l1 = at(n - 1, -dev);
      if (a0 && a1 && u0 && u1 && l0 && l1) {
        line(a0, a1);
        line(u0, u1, { width: 1 });
        line(l0, l1, { width: 1 });
        g.fills.push({ pts: [u0, u1, l1, l0], color: bg(0.08) });
        g.body = [u0, u1, l1, l0];
        g.handles = [a0, a1];
      }
      break;
    }
    case 'pitchfork':
    case 'schiff':
    case 'modschiff': {
      if (!p1) break;
      if (!p2) {
        line(p0, p1);
        break;
      }
      const mid = P((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      const origin = d.type === 'pitchfork' ? p0 : d.type === 'schiff' ? P((p0.x + p1.x) / 2, (p0.y + p1.y) / 2) : P(p0.x, (p0.y + p1.y) / 2);
      const dir = P(mid.x - origin.x, mid.y - origin.y);
      const ext = (from: Px) => P(from.x + dir.x * 50, from.y + dir.y * 50);
      line(origin, ext(origin));
      line(p1, ext(p1));
      line(p2, ext(p2));
      line(p1, p2, { width: 1 });
      if (d.type !== 'pitchfork') line(p0, origin, { width: 1, dash: [4, 4] });
      g.fills.push({ pts: [p1, ext(p1), ext(p2), p2], color: bg(0.06) });
      break;
    }

    // ---- fibonacci & gann ---------------------------------------------------------------
    case 'fib': {
      if (!p1) break;
      // Level 1 is the first point, 0 the second; "reverse" measures from the other end.
      const [a, b] = d.reverse ? [p1, p0] : [p0, p1];
      const [pa, pb] = d.reverse ? [pt[1], pt[0]] : [pt[0], pt[1]];
      const left = Math.min(p0.x, p1.x);
      const right = Math.max(p0.x, p1.x);
      const x0 = d.extendLeft ? -FAR : left;
      const x1 = d.extendRight ? FAR : right;
      const priceAt = (lv: number) => pb.price + (pa.price - pb.price) * lv;
      const yAt = (lv: number) => b.y + (a.y - b.y) * lv;
      const lvls = levelsOf(d).filter((l) => l.on).sort((u, v) => u.value - v.value);
      const onLeft = d.labelsLeft !== false;
      lvls.forEach((l, i) => {
        const y = yAt(l.value);
        g.segs.push({ a: P(x0, y), b: P(x1, y), color: l.color, width: d.width ?? 1, dash });
        const text = [d.showLabels !== false ? String(l.value) : '', d.showPrices !== false ? `(${fmt(priceAt(l.value))})` : ''].filter(Boolean).join(' ');
        if (text) g.labels.push({ x: onLeft ? left - 4 : right + 4, y, text, color: l.color, align: onLeft ? 'right' : 'left', ...font });
        const next = lvls[i + 1];
        if (next && d.fill !== false) {
          const y2 = yAt(next.value);
          g.fills.push({ pts: [P(x0, y), P(x1, y), P(x1, y2), P(x0, y2)], color: alpha(l.color, d.fillOpacity ?? 0.08) });
        }
      });
      if (d.showTrend !== false) g.segs.push({ a: p0, b: p1, color: '#787b86', width: 1, dash: [4, 4] });
      // Click anywhere between its outer levels (not only on a line) to select it.
      if (lvls.length) {
        const ys = lvls.map((l) => yAt(l.value));
        const top = Math.min(...ys, p0.y, p1.y);
        const bot = Math.max(...ys, p0.y, p1.y);
        g.body = [P(left, top), P(right, top), P(right, bot), P(left, bot)];
      }
      break;
    }
    case 'fibext': {
      if (!p1) break;
      line(p0, p1, { width: 1, dash: [4, 4] });
      if (!p2) break;
      line(p1, p2, { width: 1, dash: [4, 4] });
      const move = pt[1].price - pt[0].price;
      const dyMove = p1.y - p0.y;
      const left = p2.x;
      const right = Math.max(p2.x + 80, p1.x + (p2.x - p0.x));
      const x0 = d.extendLeft ? -FAR : left;
      const x1 = d.extendRight ? FAR : right;
      const onLeft = d.labelsLeft !== false;
      levelsOf(d)
        .filter((l) => l.on)
        .forEach((l) => {
          const y = p2.y + dyMove * l.value;
          g.segs.push({ a: P(x0, y), b: P(x1, y), color: l.color, width: d.width ?? 1, dash });
          const text = [d.showLabels !== false ? String(l.value) : '', d.showPrices !== false ? `(${fmt(pt[2].price + move * l.value)})` : ''].filter(Boolean).join(' ');
          if (text) g.labels.push({ x: onLeft ? left - 4 : right + 4, y, text, color: l.color, align: onLeft ? 'right' : 'left', ...font });
        });
      const on = levelsOf(d).filter((l) => l.on);
      if (on.length) {
        const ys = on.map((l) => p2.y + dyMove * l.value);
        g.body = [P(left, Math.min(...ys)), P(right, Math.min(...ys)), P(right, Math.max(...ys)), P(left, Math.max(...ys))];
      }
      break;
    }
    case 'fibchannel': {
      if (!p1) break;
      line(p0, p1);
      if (!p2) break;
      const t = Math.abs(p1.x - p0.x) < 1e-9 ? 0 : (p2.x - p0.x) / (p1.x - p0.x);
      const dy = p2.y - along(p0, p1, t).y;
      levelsOf(d)
        .filter((l) => l.on)
        .forEach(({ value: lv, color: c }) => {
          g.segs.push({ a: farPoint(P(p0.x, p0.y + dy * lv), P(p1.x, p1.y + dy * lv), -1), b: farPoint(P(p0.x, p0.y + dy * lv), P(p1.x, p1.y + dy * lv), 1), color: c, width: d.width ?? 1, dash });
        });
      g.body = [p0, p1, P(p1.x, p1.y + dy), P(p0.x, p0.y + dy)];
      break;
    }
    case 'fibtime': {
      if (!p1) break;
      const dx = p1.x - p0.x;
      [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89].forEach((k, i) => {
        const x = p0.x + dx * k;
        g.segs.push({ a: P(x, -FAR), b: P(x, FAR), color: FIB_COLORS[i % FIB_COLORS.length], width: 1 });
        g.labels.push({ x: x + 3, y: 14, text: String(k), color: FIB_COLORS[i % FIB_COLORS.length], align: 'left' });
      });
      break;
    }
    case 'fibfan': {
      if (!p1) break;
      [0.25, 0.382, 0.5, 0.618, 0.75, 1].forEach((lv, i) => {
        const target = P(p1.x, p0.y + (p1.y - p0.y) * lv);
        g.segs.push({ a: p0, b: farPoint(p0, target, 1), color: FIB_COLORS[(i + 1) % FIB_COLORS.length], width: 1 });
        g.labels.push({ x: p1.x + 4, y: target.y, text: String(lv), color: FIB_COLORS[(i + 1) % FIB_COLORS.length], align: 'left' });
      });
      line(p0, p1, { width: 1, dash: [4, 4] });
      break;
    }
    case 'fibcircles': {
      if (!p1) break;
      const r = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      [0.382, 0.618, 1, 1.618, 2.618].forEach((lv, i) => {
        poly(ellipsePts(p0.x, p0.y, r * lv, r * lv), false, { color: FIB_COLORS[(i + 2) % FIB_COLORS.length], width: 1 });
      });
      line(p0, p1, { width: 1, dash: [4, 4] });
      break;
    }
    case 'gannbox':
    case 'gannsquare': {
      if (!p1) break;
      const x0 = Math.min(p0.x, p1.x);
      const x1 = Math.max(p0.x, p1.x);
      const y0 = Math.min(p0.y, p1.y);
      const y1 = Math.max(p0.y, p1.y);
      const box = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
      poly(box, true);
      const levels = d.type === 'gannbox' ? [0.25, 0.382, 0.5, 0.618, 0.75] : [0.25, 0.5, 0.75];
      levels.forEach((lv, i) => {
        const c = FIB_COLORS[(i + 1) % FIB_COLORS.length];
        g.segs.push({ a: P(x0 + (x1 - x0) * lv, y0), b: P(x0 + (x1 - x0) * lv, y1), color: c, width: 1 });
        g.segs.push({ a: P(x0, y0 + (y1 - y0) * lv), b: P(x1, y0 + (y1 - y0) * lv), color: c, width: 1 });
      });
      if (d.type === 'gannsquare') {
        line(P(x0, y0), P(x1, y1), { width: 1 });
        line(P(x0, y1), P(x1, y0), { width: 1 });
      }
      g.fills.push({ pts: box, color: bg(0.05) });
      g.body = box;
      break;
    }
    case 'gannfan': {
      if (!p1) break;
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const ratios: Array<[number, number, string]> = [
        [1, 8, '1x8'],
        [1, 4, '1x4'],
        [1, 3, '1x3'],
        [1, 2, '1x2'],
        [1, 1, '1x1'],
        [2, 1, '2x1'],
        [3, 1, '3x1'],
        [4, 1, '4x1'],
        [8, 1, '8x1'],
      ];
      ratios.forEach(([a, b, name], i) => {
        const target = P(p0.x + dx * (b >= a ? 1 : b / a), p0.y + dy * (b >= a ? a / b : 1));
        const c = FIB_COLORS[(i + 1) % FIB_COLORS.length];
        g.segs.push({ a: p0, b: farPoint(p0, target, 1), color: c, width: 1 });
        g.labels.push({ x: target.x + 4, y: target.y, text: name, color: c, align: 'left' });
      });
      break;
    }

    // ---- patterns -----------------------------------------------------------------------
    case 'xabcd':
    case 'abcd':
    case 'headshoulders':
    case 'trianglepattern':
    case 'threedrives':
    case 'elliottimpulse':
    case 'elliottcorrection':
    case 'elliotttriangle': {
      poly(px);
      const names: Record<string, string[]> = {
        xabcd: ['X', 'A', 'B', 'C', 'D'],
        abcd: ['A', 'B', 'C', 'D'],
        headshoulders: ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''],
        trianglepattern: ['A', 'B', 'C', 'D'],
        threedrives: ['', '1', '', '2', '', '3', ''],
        elliottimpulse: ['0', '(1)', '(2)', '(3)', '(4)', '(5)'],
        elliottcorrection: ['0', '(A)', '(B)', '(C)'],
        elliotttriangle: ['0', '(A)', '(B)', '(C)', '(D)', '(E)'],
      };
      const names_ = names[d.type];
      px.forEach((q, i) => {
        const n = names_[i];
        if (!n) return;
        const up = i > 0 ? q.y <= px[i - 1].y : px[1] ? q.y <= px[1].y : true;
        label(q.x, up ? q.y - 12 : q.y + 12, n, { align: 'center', boxed: d.type === 'xabcd' || d.type === 'abcd' });
      });
      if (d.type === 'xabcd') {
        if (px.length >= 3) g.fills.push({ pts: [px[0], px[1], px[2]], color: bg(0.15) });
        if (px.length >= 5) g.fills.push({ pts: [px[2], px[3], px[4]], color: bg(0.15) });
        // Fibonacci ratios between legs, as on TradingView.
        const leg = (a: number, b: number) => Math.abs(pt[b].price - pt[a].price);
        if (pt.length >= 3 && leg(0, 1)) label((px[0].x + px[2].x) / 2, (px[0].y + px[2].y) / 2, (leg(1, 2) / leg(0, 1)).toFixed(3), { align: 'center' });
        if (pt.length >= 4 && leg(1, 2)) label((px[1].x + px[3].x) / 2, (px[1].y + px[3].y) / 2, (leg(2, 3) / leg(1, 2)).toFixed(3), { align: 'center' });
        if (pt.length >= 5 && leg(0, 1)) label((px[2].x + px[4].x) / 2, (px[2].y + px[4].y) / 2, (leg(3, 4) / leg(2, 3) || 0).toFixed(3), { align: 'center' });
      }
      if (d.type === 'abcd' && pt.length >= 4) {
        const ab = Math.abs(pt[1].price - pt[0].price);
        const cd = Math.abs(pt[3].price - pt[2].price);
        if (ab) label((px[1].x + px[3].x) / 2, (px[1].y + px[3].y) / 2, (cd / ab).toFixed(3), { align: 'center' });
      }
      if (d.type === 'headshoulders' && px.length >= 5) {
        // Neckline through the two troughs (points 3 and 5 of 1..7), extended.
        const a = px[2];
        const b = px[4];
        line(farPoint(a, b, -1), farPoint(a, b, 1), { width: 1, dash: [6, 4] });
      }
      if (d.type === 'trianglepattern' && px.length >= 4) {
        line(px[0], farPoint(px[0], px[2], 1), { width: 1, dash: [4, 4] });
        line(px[1], farPoint(px[1], px[3], 1), { width: 1, dash: [4, 4] });
      }
      break;
    }
    case 'cycliclines': {
      if (!p1) break;
      const dx = p1.x - p0.x;
      if (Math.abs(dx) < 2) break;
      for (let k = -50; k <= 50; k++) {
        const x = p0.x + dx * k;
        if (x < -10 || x > width + 10) continue;
        g.segs.push({ a: P(x, -FAR), b: P(x, FAR), color, width: 1, dash: k === 0 || k === 1 ? undefined : [4, 4] });
      }
      break;
    }
    case 'timecycles': {
      if (!p1) break;
      const dx = p1.x - p0.x;
      if (Math.abs(dx) < 2) break;
      for (let k = 0; k < 40; k++) {
        const cx = p0.x + dx * (k + 0.5);
        if (cx < -Math.abs(dx) || cx > width + Math.abs(dx)) continue;
        poly(ellipsePts(cx, p0.y, Math.abs(dx) / 2, Math.abs(dx) / 2, 32, Math.PI, Math.PI * 2), false, { width: 1 });
      }
      break;
    }
    case 'sineline': {
      if (!p1) break;
      const half = p1.x - p0.x;
      if (Math.abs(half) < 2) break;
      const amp = (p1.y - p0.y) / 2;
      const mid = (p0.y + p1.y) / 2;
      const pts: Px[] = [];
      for (let x = Math.min(0, p0.x); x <= width; x += 3) pts.push(P(x, mid - amp * Math.cos(((x - p0.x) / half) * Math.PI)));
      poly(pts);
      break;
    }

    // ---- forecasting & measurement ------------------------------------------------------
    case 'long':
    case 'short': {
      if (px.length < 3) break;
      const info = positionToolInfo(d)!;
      const x0 = Math.min(px[0].x, px[1].x);
      const x1 = Math.max(px[0].x, px[1].x, x0 + 24);
      const yE = px[0].y;
      const yS = px[1].y;
      const yT = px[2].y;
      const box = (ya: number, yb: number) => [P(x0, ya), P(x1, ya), P(x1, yb), P(x0, yb)];
      g.fills.push({ pts: box(yE, yT), color: 'rgba(8,153,129,0.22)' });
      g.fills.push({ pts: box(yE, yS), color: 'rgba(242,54,69,0.22)' });
      g.segs.push({ a: P(x0, yE), b: P(x1, yE), color: '#787b86', width: 1 });
      const dist = (a: number, b: number) => Math.abs(a - b);
      const usd = (d2: number) => Math.round(d2 * ctx.qty * ctx.pointValue).toLocaleString('en-US');
      const pct = (d2: number) => ((d2 / info.entry) * 100).toFixed(2);
      const mid = (x0 + x1) / 2;
      const up = yT < yS;
      const tD = dist(info.target, info.entry);
      const sD = dist(info.stop, info.entry);
      g.labels.push({
        x: mid,
        y: up ? Math.min(yT, yE) - 14 : Math.max(yT, yE) + 14,
        text: `Target: ${fmt(info.target)} (${pct(tD)}%) ${fmt(tD)}, $${usd(tD)}`,
        color: '#089981',
        align: 'center',
        boxed: true,
      });
      g.labels.push({
        x: mid,
        y: up ? Math.max(yS, yE) + 14 : Math.min(yS, yE) - 14,
        text: `Stop: ${fmt(info.stop)} (${pct(sD)}%) ${fmt(sD)}, $${usd(sD)}`,
        color: '#f23645',
        align: 'center',
        boxed: true,
      });
      g.labels.push({ x: mid, y: yE, text: `${d.type === 'long' ? 'Long' : 'Short'} ${ctx.qty} · R:R ${info.rr.toFixed(2)}`, color: '#5d606b', align: 'center', boxed: true });
      g.handles = [P(x0, yE), P(x0, yS), P(x0, yT), P(x1, yE)];
      g.body = [P(x0, Math.min(yS, yT)), P(x1, Math.min(yS, yT)), P(x1, Math.max(yS, yT)), P(x0, Math.max(yS, yT))];
      break;
    }
    case 'pricerange':
    case 'daterange':
    case 'datepricerange': {
      if (!p1) break;
      const box = [p0, P(p1.x, p0.y), p1, P(p0.x, p1.y)];
      const dp = pt[1].price - pt[0].price;
      const upMove = dp >= 0;
      const c = d.type === 'daterange' ? color : upMove ? '#2962ff' : '#f23645';
      g.fills.push({ pts: box, color: alpha(c, 0.15) });
      g.body = box;
      const mx = (p0.x + p1.x) / 2;
      const my = (p0.y + p1.y) / 2;
      const ticks = ctx.tickSize ? Math.round(Math.abs(dp) / ctx.tickSize) : 0;
      const bars = ctx.bars ? ctx.bars(pt[0].time, pt[1].time) : 0;
      if (d.type !== 'daterange') g.segs.push({ a: P(mx, p0.y), b: P(mx, p1.y), color: c, width: 1.5, arrow: true });
      if (d.type !== 'pricerange') g.segs.push({ a: P(p0.x, my), b: P(p1.x, my), color: c, width: 1.5, arrow: true });
      const parts: string[] = [];
      if (d.type !== 'daterange') parts.push(`${fmtSigned(dp, fmt)} (${fmtPct((dp / pt[0].price) * 100)})${ticks ? ` ${ticks} ticks` : ''}`);
      if (d.type !== 'pricerange') parts.push(durationLabel(bars, ctx));
      if (d.type === 'datepricerange' && ctx.pointValue) parts.push(`$${Math.round(Math.abs(dp) * ctx.pointValue * ctx.qty).toLocaleString('en-US')} / ${ctx.qty}`);
      g.labels.push({ x: mx, y: (upMove ? Math.min(p0.y, p1.y) : Math.max(p0.y, p1.y)) + (upMove ? -14 : 14), text: parts.join(' · '), color: c, align: 'center', boxed: true });
      break;
    }
    case 'avwap': {
      g.handles = [p0];
      if (!ctx.candles || !ctx.toPx) break;
      const cs = ctx.candles(pt[0].time, Number.MAX_SAFE_INTEGER);
      let pv = 0;
      let vol = 0;
      const pts: Px[] = [];
      for (const c of cs) {
        pv += ((c.high + c.low + c.close) / 3) * c.volume;
        vol += c.volume;
        if (vol <= 0) continue;
        const q = ctx.toPx(c.timestamp, pv / vol);
        if (q) pts.push(q);
      }
      poly(pts, false, { width: 2 });
      label(p0.x + 4, p0.y + 14, 'AVWAP');
      break;
    }
    case 'volprofile': {
      if (!p1 || !ctx.candles || !ctx.toPx) break;
      const t0 = Math.min(pt[0].time, pt[1].time);
      const t1 = Math.max(pt[0].time, pt[1].time);
      const cs = ctx.candles(t0, t1);
      const x0 = Math.min(p0.x, p1.x);
      const x1 = Math.max(p0.x, p1.x);
      if (!cs.length) break;
      const hi = Math.max(...cs.map((c) => c.high));
      const lo = Math.min(...cs.map((c) => c.low));
      const rows = 24;
      const step = (hi - lo) / rows || 1;
      const bins = new Array(rows).fill(0);
      for (const c of cs) {
        const a = Math.max(0, Math.floor((c.low - lo) / step));
        const b = Math.min(rows - 1, Math.floor((c.high - lo) / step));
        for (let k = a; k <= b; k++) bins[k] += c.volume / (b - a + 1);
      }
      const max = Math.max(...bins) || 1;
      const poc = bins.indexOf(max);
      const w = (x1 - x0) * 0.7;
      bins.forEach((v, k) => {
        const ya = ctx.toPx!(t0, lo + step * (k + 1))?.y;
        const yb = ctx.toPx!(t0, lo + step * k)?.y;
        if (ya === undefined || yb === undefined) return;
        const bw = (v / max) * w;
        g.fills.push({ pts: [P(x0, ya + 0.5), P(x0 + bw, ya + 0.5), P(x0 + bw, yb - 0.5), P(x0, yb - 0.5)], color: k === poc ? alpha('#ff9800', 0.6) : alpha(color, 0.35) });
      });
      const pocY = ctx.toPx(t0, lo + step * (poc + 0.5))?.y;
      if (pocY !== undefined) line(P(x0, pocY), P(x1, pocY), { color: '#ff9800', width: 1 });
      const top = ctx.toPx(t0, hi)?.y ?? 0;
      const bot = ctx.toPx(t0, lo)?.y ?? 0;
      g.body = [P(x0, top), P(x1, top), P(x1, bot), P(x0, bot)];
      g.segs.push({ a: P(x0, top), b: P(x0, bot), color: alpha(color, 0.6), width: 1 });
      g.segs.push({ a: P(x1, top), b: P(x1, bot), color: alpha(color, 0.6), width: 1 });
      break;
    }

    // ---- shapes -------------------------------------------------------------------------
    case 'brush':
      poly(px, false, { width: d.width ?? 2 });
      break;
    case 'highlighter':
      poly(px, false, { width: 14, color: alpha(color, 0.3) });
      break;
    case 'arrow':
      if (p1) line(p0, p1, { arrow: true, width: d.width ?? 2 });
      break;
    case 'arrowup':
    case 'arrowdown': {
      const s = d.type === 'arrowup' ? 1 : -1;
      const c = d.color ?? (s > 0 ? '#089981' : '#f23645');
      const shape = [P(p0.x, p0.y), P(p0.x + 9, p0.y + 11 * s), P(p0.x + 4, p0.y + 11 * s), P(p0.x + 4, p0.y + 24 * s), P(p0.x - 4, p0.y + 24 * s), P(p0.x - 4, p0.y + 11 * s), P(p0.x - 9, p0.y + 11 * s)];
      g.fills.push({ pts: shape, color: c });
      g.body = shape;
      break;
    }
    case 'rect': {
      if (!p1) break;
      const c = [p0, P(p1.x, p0.y), p1, P(p0.x, p1.y)];
      for (let i = 0; i < 4; i++) line(c[i], c[(i + 1) % 4]);
      g.fills.push({ pts: c, color: bg(0.15) });
      g.body = c;
      break;
    }
    case 'circle': {
      if (!p1) break;
      const r = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const pts = ellipsePts(p0.x, p0.y, r, r);
      poly(pts);
      g.fills.push({ pts, color: bg(0.12) });
      g.body = pts;
      break;
    }
    case 'ellipse': {
      if (!p1) break;
      const pts = ellipsePts((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, Math.abs(p1.x - p0.x) / 2, Math.abs(p1.y - p0.y) / 2);
      poly(pts);
      g.fills.push({ pts, color: bg(0.12) });
      g.body = pts;
      break;
    }
    case 'triangle': {
      if (!p1) break;
      const pts = p2 ? [p0, p1, p2] : [p0, p1];
      poly(pts, true);
      if (p2) {
        g.fills.push({ pts, color: bg(0.12) });
        g.body = pts;
      }
      break;
    }
    case 'path':
      poly(px);
      if (px.length >= 2) g.segs[g.segs.length - 1].arrow = true;
      break;
    case 'polyline':
      poly(px);
      break;
    case 'curve': {
      if (!p1) break;
      const ctrl = p2 ?? P((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
      // Quadratic Bézier from p0 to p1 bending towards the third point.
      const pts: Px[] = [];
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const u = 1 - t;
        pts.push(P(u * u * p0.x + 2 * u * t * ctrl.x + t * t * p1.x, u * u * p0.y + 2 * u * t * ctrl.y + t * t * p1.y));
      }
      poly(pts);
      break;
    }

    // ---- annotations --------------------------------------------------------------------
    case 'text': {
      const text = d.text || 'Text';
      const w = text.length * 7.5 * ((d.fontSize ?? 12) / 12) + 12;
      label(p0.x, p0.y, text, { boxed: true, textColor: d.textColor, ...font });
      g.body = [P(p0.x - 2, p0.y - 12), P(p0.x + w, p0.y - 12), P(p0.x + w, p0.y + 12), P(p0.x - 2, p0.y + 12)];
      break;
    }
    case 'note': {
      const text = d.text || 'Note';
      const w = Math.max(60, text.length * 7.2 + 16);
      const box = [P(p0.x, p0.y - 30), P(p0.x + w, p0.y - 30), P(p0.x + w, p0.y - 6), P(p0.x, p0.y - 6)];
      g.fills.push({ pts: box, color: alpha(color, 0.9) });
      g.fills.push({ pts: [P(p0.x + 6, p0.y - 6), P(p0.x + 16, p0.y - 6), p0], color: alpha(color, 0.9) });
      g.labels.push({ x: p0.x + 8, y: p0.y - 18, text, color: d.textColor ?? '#ffffff', align: 'left', ...font });
      g.body = [...box, p0];
      break;
    }
    case 'callout': {
      if (!p1) break;
      const text = d.text || 'Callout';
      line(p0, p1, { width: 1 });
      label(p1.x, p1.y, text, { boxed: true, textColor: d.textColor, ...font });
      const w = text.length * 7.5 + 12;
      g.body = [P(p1.x - 2, p1.y - 12), P(p1.x + w, p1.y - 12), P(p1.x + w, p1.y + 12), P(p1.x - 2, p1.y + 12)];
      break;
    }
    case 'pricelabel': {
      const text = fmt(pt[0].price);
      const w = text.length * 7.5 + 14;
      const box = [P(p0.x + 6, p0.y - 22), P(p0.x + 6 + w, p0.y - 22), P(p0.x + 6 + w, p0.y - 2), P(p0.x + 6, p0.y - 2)];
      g.fills.push({ pts: [p0, P(p0.x + 6, p0.y - 6), P(p0.x + 6, p0.y - 2)], color });
      g.fills.push({ pts: box, color });
      g.labels.push({ x: p0.x + 13, y: p0.y - 12, text, color: '#ffffff', align: 'left' });
      g.body = box;
      break;
    }
    case 'flag': {
      const c = d.color ?? '#f23645';
      line(p0, P(p0.x, p0.y - 28), { color: c, width: 1.5 });
      const flag = [P(p0.x, p0.y - 28), P(p0.x + 18, p0.y - 23), P(p0.x, p0.y - 18)];
      g.fills.push({ pts: flag, color: c });
      g.body = [P(p0.x - 3, p0.y - 30), P(p0.x + 18, p0.y - 30), P(p0.x + 18, p0.y), P(p0.x - 3, p0.y)];
      break;
    }
  }
  void height;
  return g;
}

function distToSeg(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function inside(p: Px, poly: Px[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

export type Hit = { kind: 'handle'; index: number } | { kind: 'body' } | null;

export const HANDLE_RADIUS = 7;
export const LINE_TOLERANCE = 6;

export function hitTest(g: Geometry, p: Px): Hit {
  for (let i = 0; i < g.handles.length; i++) {
    if (Math.hypot(p.x - g.handles[i].x, p.y - g.handles[i].y) <= HANDLE_RADIUS) return { kind: 'handle', index: i };
  }
  if (g.segs.some((s) => distToSeg(p, s.a, s.b) <= Math.max(LINE_TOLERANCE, s.width / 2 + 2))) return { kind: 'body' };
  if (g.body && inside(p, g.body)) return { kind: 'body' };
  return null;
}
