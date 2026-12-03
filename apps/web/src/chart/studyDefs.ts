/**
 * The indicator catalogue shown in the Indicators dialog (TradingView-style).
 *
 * Each definition says where it plots (on the price pane, in its own pane, or as volume at the
 * bottom of the price pane), its inputs, its output lines, and how to compute them from the
 * chart's candles (pure functions in @fundedgym/engine/studies).
 */
import {
  atr,
  bollinger,
  cci,
  dmi,
  donchian,
  fairValueGaps,
  levelAtTime,
  localTime,
  openingRange,
  rollDayMarks,
  Signal,
  SignalMark,
  signalMarks,
  ema,
  hma,
  keltner,
  Line,
  macd,
  mfi,
  momentum,
  obv,
  previousDayLevels,
  psar,
  roc,
  rsi,
  sessionBoxes,
  SessionBox,
  sessionVwap,
  sma,
  stoch,
  StudyCandle,
  supertrend,
  williamsR,
  wma,
} from '@fundedgym/engine';

export type ParamValue = number | string;

export interface ParamDef {
  key: string;
  label: string;
  kind: 'int' | 'float' | 'time' | 'text' | 'color' | 'source' | 'signals';
  default: ParamValue;
  min?: number;
  max?: number;
  step?: number;
}

export interface OutputDef {
  key: string;
  label: string;
  color: string;
  style: 'line' | 'histogram' | 'dots' | 'area';
  width?: number;
}

export interface StudyContext {
  /** Trading day of a candle (for session VWAP and daily levels). */
  dayOf: (t: number) => number;
  timeZone: string;
  /** Timeframe length in ms (sessions only make sense intraday). */
  tfMs: number;
  /** The replay clock (ms), or null: imported signals stay hidden until it reaches them. */
  clock: number | null;
  /** An imported signals file by name (null while it loads or if it is missing). */
  signals: (file: string) => Signal[] | null;
  /** The symbol rolls on the CME equity-index quarterly cycle (roll-day markers make sense). */
  equityRolls: boolean;
}

export interface StudyDef {
  id: string;
  name: string;
  /** Short legend title, e.g. "RSI". */
  short: string;
  category: 'Moving averages' | 'Bands & channels' | 'Oscillators' | 'Trend' | 'Volume' | 'Volatility' | 'Levels & sessions';
  description: string;
  pane: 'price' | 'own' | 'volume';
  params: ParamDef[];
  outputs: OutputDef[];
  /** Horizontal reference lines in the study's pane (e.g. RSI 70/30). */
  levels?: number[];
  compute: (c: StudyCandle[], p: Record<string, ParamValue>, ctx: StudyContext) => Record<string, Line>;
  /** Shaded boxes (sessions) instead of / in addition to lines. */
  boxes?: (c: StudyCandle[], p: Record<string, ParamValue>, ctx: StudyContext) => SessionBox[];
  /** Arrow markers on candles (imported signals). */
  marks?: (c: StudyCandle[], p: Record<string, ParamValue>, ctx: StudyContext) => SignalMark[];
}

export interface StudyConfig {
  uid: string;
  id: string;
  params: Record<string, ParamValue>;
  colors: Record<string, string>;
  hidden?: boolean;
}

const len = (d: number, label = 'Length'): ParamDef => ({ key: 'length', label, kind: 'int', default: d, min: 1, max: 1000 });
const src: ParamDef = { key: 'source', label: 'Source', kind: 'source', default: 'close' };

export function sourceOf(c: StudyCandle[], key: ParamValue): Line {
  switch (key) {
    case 'open':
      return c.map((x) => x.open);
    case 'high':
      return c.map((x) => x.high);
    case 'low':
      return c.map((x) => x.low);
    case 'hl2':
      return c.map((x) => (x.high + x.low) / 2);
    case 'hlc3':
      return c.map((x) => (x.high + x.low + x.close) / 3);
    case 'ohlc4':
      return c.map((x) => (x.open + x.high + x.low + x.close) / 4);
    default:
      return c.map((x) => x.close);
  }
}

const N = (v: ParamValue) => Number(v);

/** Trading-day key of a candle, also on daily candles (whose "day" is their timestamp). */
const dayKeyOf = (ctx: StudyContext) => (ctx.tfMs >= 86_400_000 ? (t: number) => localTime(t, ctx.timeZone).dateKey : ctx.dayOf);

const ma = (id: string, name: string, short: string, fn: (s: Line, n: number) => Line, color: string, def: number, desc: string): StudyDef => ({
  id,
  name,
  short,
  category: 'Moving averages',
  description: desc,
  pane: 'price',
  params: [len(def), src],
  outputs: [{ key: 'v', label: short, color, style: 'line' }],
  compute: (c, p) => ({ v: fn(sourceOf(c, p.source), N(p.length)) }),
});

const SESSION_DEFAULTS = [
  ['Asia', '20:00', '00:00', '#9c27b0'],
  ['London', '02:00', '05:00', '#2196f3'],
  ['New York AM', '09:30', '11:00', '#ff9800'],
  ['New York PM', '13:30', '16:00', '#4caf50'],
];

export const STUDIES: StudyDef[] = [
  ma('ema', 'Moving Average Exponential', 'EMA', ema, '#f7a600', 9, 'Exponential moving average (TradingView ta.ema)'),
  ma('sma', 'Moving Average', 'MA', sma, '#2962ff', 20, 'Simple moving average'),
  ma('wma', 'Moving Average Weighted', 'WMA', wma, '#e91e63', 20, 'Linearly weighted moving average'),
  ma('hma', 'Hull Moving Average', 'HMA', hma, '#00bcd4', 9, 'Hull moving average: smooth and fast'),
  {
    id: 'vwap',
    name: 'VWAP',
    short: 'VWAP',
    category: 'Moving averages',
    description: 'Volume-weighted average price, reset each trading day (18:00 NY for CME)',
    pane: 'price',
    params: [],
    outputs: [{ key: 'v', label: 'VWAP', color: '#2962ff', style: 'line', width: 2 }],
    compute: (c, _p, ctx) => ({ v: sessionVwap(c, ctx.dayOf) }),
  },
  {
    id: 'bb',
    name: 'Bollinger Bands',
    short: 'BB',
    category: 'Bands & channels',
    description: 'SMA ± standard deviations',
    pane: 'price',
    params: [len(20), src, { key: 'mult', label: 'StdDev', kind: 'float', default: 2, min: 0.1, step: 0.1 }],
    outputs: [
      { key: 'basis', label: 'Basis', color: '#ff6d00', style: 'line' },
      { key: 'upper', label: 'Upper', color: '#2962ff', style: 'line' },
      { key: 'lower', label: 'Lower', color: '#2962ff', style: 'line' },
    ],
    compute: (c, p) => bollinger(sourceOf(c, p.source), N(p.length), N(p.mult)),
  },
  {
    id: 'kc',
    name: 'Keltner Channels',
    short: 'KC',
    category: 'Bands & channels',
    description: 'EMA ± ATR multiple',
    pane: 'price',
    params: [len(20), { key: 'mult', label: 'Multiplier', kind: 'float', default: 2, min: 0.1, step: 0.1 }],
    outputs: [
      { key: 'basis', label: 'Basis', color: '#2962ff', style: 'line' },
      { key: 'upper', label: 'Upper', color: '#2962ff', style: 'line' },
      { key: 'lower', label: 'Lower', color: '#2962ff', style: 'line' },
    ],
    compute: (c, p) => keltner(c, N(p.length), N(p.mult)),
  },
  {
    id: 'dc',
    name: 'Donchian Channels',
    short: 'DC',
    category: 'Bands & channels',
    description: 'Highest high and lowest low of the last N bars',
    pane: 'price',
    params: [len(20)],
    outputs: [
      { key: 'upper', label: 'Upper', color: '#2962ff', style: 'line' },
      { key: 'basis', label: 'Basis', color: '#ff6d00', style: 'line' },
      { key: 'lower', label: 'Lower', color: '#2962ff', style: 'line' },
    ],
    compute: (c, p) => donchian(c, N(p.length)),
  },
  {
    id: 'psar',
    name: 'Parabolic SAR',
    short: 'SAR',
    category: 'Trend',
    description: 'Stop and reverse dots',
    pane: 'price',
    params: [
      { key: 'start', label: 'Start', kind: 'float', default: 0.02, step: 0.01 },
      { key: 'inc', label: 'Increment', kind: 'float', default: 0.02, step: 0.01 },
      { key: 'max', label: 'Max', kind: 'float', default: 0.2, step: 0.01 },
    ],
    outputs: [{ key: 'v', label: 'SAR', color: '#2962ff', style: 'dots' }],
    compute: (c, p) => ({ v: psar(c, N(p.start), N(p.inc), N(p.max)) }),
  },
  {
    id: 'supertrend',
    name: 'Supertrend',
    short: 'Supertrend',
    category: 'Trend',
    description: 'ATR trailing line that flips with the trend',
    pane: 'price',
    params: [len(10, 'ATR length'), { key: 'factor', label: 'Factor', kind: 'float', default: 3, step: 0.1 }],
    outputs: [
      { key: 'up', label: 'Up trend', color: '#089981', style: 'line' },
      { key: 'down', label: 'Down trend', color: '#f23645', style: 'line' },
    ],
    compute: (c, p) => supertrend(c, N(p.length), N(p.factor)),
  },
  {
    id: 'pdlevels',
    name: 'Previous Day High / Low / Close',
    short: 'PD levels',
    category: 'Levels & sessions',
    description: "Yesterday's high, low and close (trading day rolls at 18:00 NY for CME)",
    pane: 'price',
    params: [],
    outputs: [
      { key: 'pdh', label: 'PDH', color: '#089981', style: 'line' },
      { key: 'pdl', label: 'PDL', color: '#f23645', style: 'line' },
      { key: 'pdc', label: 'PDC', color: '#787b86', style: 'line' },
    ],
    compute: (c, _p, ctx) => previousDayLevels(c, ctx.dayOf),
  },
  {
    id: 'pivots',
    name: 'Pivot Points Standard',
    short: 'Pivots',
    category: 'Levels & sessions',
    description: 'Daily floor pivots from the previous day (P, R1, S1, R2, S2)',
    pane: 'price',
    params: [],
    outputs: [
      { key: 'pp', label: 'P', color: '#ff9800', style: 'line' },
      { key: 'r1', label: 'R1', color: '#f23645', style: 'line' },
      { key: 's1', label: 'S1', color: '#089981', style: 'line' },
      { key: 'r2', label: 'R2', color: '#f23645', style: 'line' },
      { key: 's2', label: 'S2', color: '#089981', style: 'line' },
    ],
    compute: (c, _p, ctx) => previousDayLevels(c, ctx.dayOf),
  },
  {
    id: 'sessions',
    name: 'Trading Sessions',
    short: 'Sessions',
    category: 'Levels & sessions',
    description: 'Boxes around the Asia, London and New York sessions (times in New York time, editable)',
    pane: 'price',
    params: SESSION_DEFAULTS.flatMap(([label, start, end, color], i) => [
      { key: `s${i + 1}_label`, label: `Session ${i + 1} name`, kind: 'text', default: label } as ParamDef,
      { key: `s${i + 1}_start`, label: `Session ${i + 1} start`, kind: 'time', default: start } as ParamDef,
      { key: `s${i + 1}_end`, label: `Session ${i + 1} end`, kind: 'time', default: end } as ParamDef,
      { key: `s${i + 1}_color`, label: `Session ${i + 1} colour`, kind: 'color', default: color } as ParamDef,
    ]),
    outputs: [],
    compute: () => ({}),
    boxes: (c, p, ctx) => {
      if (ctx.tfMs >= 4 * 3_600_000) return [];
      const defs = [1, 2, 3, 4]
        .map((i) => ({
          label: String(p[`s${i}_label`] ?? ''),
          start: String(p[`s${i}_start`] ?? ''),
          end: String(p[`s${i}_end`] ?? ''),
          color: String(p[`s${i}_color`] ?? '#787b86'),
        }))
        .filter((d) => /^\d{1,2}:\d{2}$/.test(d.start) && /^\d{1,2}:\d{2}$/.test(d.end) && d.start !== d.end);
      return sessionBoxes(c, ctx.timeZone, defs);
    },
  },
  {
    id: 'orb',
    name: 'Opening Range',
    short: 'OR',
    category: 'Levels & sessions',
    description: 'High, low and middle of the first minutes after a session open (default 09:30–09:45 New York), drawn for the rest of the day',
    pane: 'price',
    params: [
      { key: 'start', label: 'Range start', kind: 'time', default: '09:30' },
      { key: 'minutes', label: 'Range length (minutes)', kind: 'int', default: 15, min: 1, max: 600 },
    ],
    outputs: [
      { key: 'hi', label: 'OR high', color: '#ff9800', style: 'line' },
      { key: 'lo', label: 'OR low', color: '#ff9800', style: 'line' },
      { key: 'mid', label: 'OR middle', color: '#787b86', style: 'dots' },
    ],
    compute: (c, p, ctx) => openingRange(c, ctx.timeZone, String(p.start), N(p.minutes), ctx.tfMs, ctx.dayOf).lines,
    boxes: (c, p, ctx) => openingRange(c, ctx.timeZone, String(p.start), N(p.minutes), ctx.tfMs, ctx.dayOf).boxes,
  },
  {
    id: 'timelevel',
    name: 'Price at Time (09:29 fair price)',
    short: 'At',
    category: 'Levels & sessions',
    description: 'The close of the 1-minute bar at a time of day, held for the rest of the day (09:29 = the last minute before the New York open). Exact on 1m–30m charts',
    pane: 'price',
    params: [{ key: 'at', label: 'Time (exchange)', kind: 'time', default: '09:29' }],
    outputs: [{ key: 'v', label: 'Level', color: '#00bcd4', style: 'line', width: 2 }],
    compute: (c, p, ctx) => ({ v: levelAtTime(c, ctx.timeZone, String(p.at), ctx.tfMs, ctx.dayOf) }),
  },
  {
    id: 'fvg',
    name: 'Fair Value Gaps',
    short: 'FVG',
    category: 'Levels & sessions',
    description: '3-candle imbalances, shaded until price fills them',
    pane: 'price',
    params: [
      { key: 'minSize', label: 'Minimum size (points)', kind: 'float', default: 0, min: 0, step: 0.25 },
      { key: 'maxBars', label: 'Extend at most (candles)', kind: 'int', default: 100, min: 1, max: 5000 },
      { key: 'keepFilled', label: 'Keep filled gaps (1 = yes)', kind: 'int', default: 0, min: 0, max: 1 },
      { key: 'bull', label: 'Bullish colour', kind: 'color', default: '#089981' },
      { key: 'bear', label: 'Bearish colour', kind: 'color', default: '#f23645' },
    ],
    outputs: [],
    compute: () => ({}),
    boxes: (c, p) => fairValueGaps(c, N(p.minSize), N(p.maxBars), N(p.keepFilled) === 1, { bull: String(p.bull), bear: String(p.bear) }),
  },
  {
    id: 'rolls',
    name: 'Contract Roll Days',
    short: 'Rolls',
    category: 'Levels & sessions',
    description: 'CME equity-index roll days (8 days before the quarterly expiry): where a continuous NQ / ES series switches contract. Equity-index futures only',
    pane: 'price',
    params: [{ key: 'color', label: 'Colour', kind: 'color', default: '#ff9800' }],
    outputs: [],
    compute: () => ({}),
    boxes: (c, p, ctx) => (ctx.equityRolls ? rollDayMarks(c, dayKeyOf(ctx), String(p.color)) : []),
  },
  {
    id: 'signals',
    name: 'Imported Signals',
    short: 'Signals',
    category: 'Levels & sessions',
    description: 'Arrows from a CSV of signals (e.g. a backtester’s trades file), shown only once the replay reaches them',
    pane: 'price',
    params: [
      { key: 'file', label: 'Signals file', kind: 'signals', default: '' },
      { key: 'skipped', label: 'Show skipped signals (1 = yes)', kind: 'int', default: 1, min: 0, max: 1 },
      { key: 'atCandle', label: 'Draw at the candle, not the file price (1 = yes; for signals priced in another instrument)', kind: 'int', default: 0, min: 0, max: 1 },
    ],
    outputs: [],
    compute: () => ({}),
    marks: (c, p, ctx) => {
      const list = p.file ? ctx.signals(String(p.file)) : null;
      return list ? signalMarks(c, list, ctx.clock, N(p.skipped) === 1, N(p.atCandle) === 1) : [];
    },
  },
  {
    id: 'volume',
    name: 'Volume',
    short: 'Vol',
    category: 'Volume',
    description: 'Volume bars at the bottom of the price pane',
    pane: 'volume',
    params: [{ key: 'maLength', label: 'MA length (0 = off)', kind: 'int', default: 0, min: 0 }],
    outputs: [
      { key: 'v', label: 'Volume', color: '#26a69a', style: 'histogram' },
      { key: 'ma', label: 'Volume MA', color: '#2962ff', style: 'line' },
    ],
    compute: (c, p) => {
      const v: Line = c.map((x) => x.volume);
      return { v, ma: N(p.maLength) > 0 ? sma(v, N(p.maLength)) : c.map(() => null) };
    },
  },
  {
    id: 'obv',
    name: 'On Balance Volume',
    short: 'OBV',
    category: 'Volume',
    description: 'Cumulative volume signed by the close direction',
    pane: 'own',
    params: [],
    outputs: [{ key: 'v', label: 'OBV', color: '#2962ff', style: 'line' }],
    compute: (c) => ({ v: obv(c) }),
  },
  {
    id: 'mfi',
    name: 'Money Flow Index',
    short: 'MFI',
    category: 'Volume',
    description: 'Volume-weighted RSI',
    pane: 'own',
    params: [len(14)],
    outputs: [{ key: 'v', label: 'MFI', color: '#7e57c2', style: 'line' }],
    levels: [80, 20],
    compute: (c, p) => ({ v: mfi(c, N(p.length)) }),
  },
  {
    id: 'rsi',
    name: 'Relative Strength Index',
    short: 'RSI',
    category: 'Oscillators',
    description: 'Wilder RSI with 70/30 levels',
    pane: 'own',
    params: [len(14), src],
    outputs: [{ key: 'v', label: 'RSI', color: '#7e57c2', style: 'line' }],
    levels: [70, 50, 30],
    compute: (c, p) => ({ v: rsi(sourceOf(c, p.source), N(p.length)) }),
  },
  {
    id: 'macd',
    name: 'MACD',
    short: 'MACD',
    category: 'Oscillators',
    description: 'Moving average convergence/divergence with signal and histogram',
    pane: 'own',
    params: [
      { key: 'fast', label: 'Fast length', kind: 'int', default: 12, min: 1 },
      { key: 'slow', label: 'Slow length', kind: 'int', default: 26, min: 1 },
      { key: 'signal', label: 'Signal smoothing', kind: 'int', default: 9, min: 1 },
      src,
    ],
    outputs: [
      { key: 'hist', label: 'Histogram', color: '#26a69a', style: 'histogram' },
      { key: 'macd', label: 'MACD', color: '#2962ff', style: 'line' },
      { key: 'signal', label: 'Signal', color: '#ff6d00', style: 'line' },
    ],
    levels: [0],
    compute: (c, p) => macd(sourceOf(c, p.source), N(p.fast), N(p.slow), N(p.signal)),
  },
  {
    id: 'stoch',
    name: 'Stochastic',
    short: 'Stoch',
    category: 'Oscillators',
    description: '%K and %D with 80/20 levels',
    pane: 'own',
    params: [
      { key: 'k', label: '%K length', kind: 'int', default: 14, min: 1 },
      { key: 'smooth', label: '%K smoothing', kind: 'int', default: 1, min: 1 },
      { key: 'd', label: '%D smoothing', kind: 'int', default: 3, min: 1 },
    ],
    outputs: [
      { key: 'k', label: '%K', color: '#2962ff', style: 'line' },
      { key: 'd', label: '%D', color: '#ff6d00', style: 'line' },
    ],
    levels: [80, 20],
    compute: (c, p) => stoch(c, N(p.k), N(p.smooth), N(p.d)),
  },
  {
    id: 'cci',
    name: 'Commodity Channel Index',
    short: 'CCI',
    category: 'Oscillators',
    description: 'Deviation of typical price from its average',
    pane: 'own',
    params: [len(20)],
    outputs: [{ key: 'v', label: 'CCI', color: '#2962ff', style: 'line' }],
    levels: [100, 0, -100],
    compute: (c, p) => ({ v: cci(c, N(p.length)) }),
  },
  {
    id: 'willr',
    name: 'Williams %R',
    short: '%R',
    category: 'Oscillators',
    description: 'Close relative to the N-bar range',
    pane: 'own',
    params: [len(14)],
    outputs: [{ key: 'v', label: '%R', color: '#7e57c2', style: 'line' }],
    levels: [-20, -80],
    compute: (c, p) => ({ v: williamsR(c, N(p.length)) }),
  },
  {
    id: 'mom',
    name: 'Momentum',
    short: 'Mom',
    category: 'Oscillators',
    description: 'Price change over N bars',
    pane: 'own',
    params: [len(10), src],
    outputs: [{ key: 'v', label: 'Mom', color: '#2962ff', style: 'line' }],
    levels: [0],
    compute: (c, p) => ({ v: momentum(sourceOf(c, p.source), N(p.length)) }),
  },
  {
    id: 'roc',
    name: 'Rate Of Change',
    short: 'ROC',
    category: 'Oscillators',
    description: 'Percent change over N bars',
    pane: 'own',
    params: [len(9), src],
    outputs: [{ key: 'v', label: 'ROC', color: '#2962ff', style: 'line' }],
    levels: [0],
    compute: (c, p) => ({ v: roc(sourceOf(c, p.source), N(p.length)) }),
  },
  {
    id: 'atr',
    name: 'Average True Range',
    short: 'ATR',
    category: 'Volatility',
    description: 'Wilder-smoothed true range',
    pane: 'own',
    params: [len(14)],
    outputs: [{ key: 'v', label: 'ATR', color: '#f23645', style: 'line' }],
    compute: (c, p) => ({ v: atr(c, N(p.length)) }),
  },
  {
    id: 'dmi',
    name: 'Directional Movement Index (ADX)',
    short: 'DMI',
    category: 'Trend',
    description: '+DI, −DI and ADX trend strength',
    pane: 'own',
    params: [
      { key: 'di', label: 'DI length', kind: 'int', default: 14, min: 1 },
      { key: 'adx', label: 'ADX smoothing', kind: 'int', default: 14, min: 1 },
    ],
    outputs: [
      { key: 'adx', label: 'ADX', color: '#f23645', style: 'line' },
      { key: 'plus', label: '+DI', color: '#2962ff', style: 'line' },
      { key: 'minus', label: '−DI', color: '#ff6d00', style: 'line' },
    ],
    levels: [25],
    compute: (c, p) => dmi(c, N(p.di), N(p.adx)),
  },
];

export const STUDY_BY_ID = new Map(STUDIES.map((s) => [s.id, s]));

let uidCounter = 0;
export function newStudy(id: string, params: Record<string, ParamValue> = {}): StudyConfig {
  const def = STUDY_BY_ID.get(id)!;
  return {
    uid: `s${Date.now().toString(36)}${(uidCounter++).toString(36)}`,
    id,
    params: { ...Object.fromEntries(def.params.map((p) => [p.key, p.default])), ...params },
    colors: Object.fromEntries(def.outputs.map((o) => [o.key, o.color])),
  };
}

/** What a new chart starts with (what the app showed before the indicator library existed). */
export function defaultStudies(): StudyConfig[] {
  const e21 = newStudy('ema', { length: 21 });
  e21.colors.v = '#b175ff';
  return [newStudy('ema', { length: 9 }), e21, newStudy('vwap'), newStudy('volume')];
}

/** Legend title, e.g. "RSI 14 close". */
export function studyTitle(cfg: StudyConfig): string {
  const def = STUDY_BY_ID.get(cfg.id);
  if (!def) return cfg.id;
  if (def.id === 'sessions' || def.id === 'rolls') return def.short;
  if (def.id === 'signals') return `${def.short} ${cfg.params.file || '(choose a file)'}`;
  if (def.id === 'fvg') return def.short;
  if (def.id === 'timelevel') return `At ${cfg.params.at}`;
  if (def.id === 'orb') return `OR ${cfg.params.start} ${cfg.params.minutes}m`;
  // Zero-valued inputs mean "off" (e.g. volume MA length 0) and are not shown.
  const shown = def.params
    .filter((p) => p.kind !== 'color' && p.kind !== 'text' && p.kind !== 'time')
    .map((p) => cfg.params[p.key])
    .filter((v) => v !== 0);
  return [def.short, ...shown].join(' ');
}
