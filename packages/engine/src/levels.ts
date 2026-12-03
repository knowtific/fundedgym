/**
 * Intraday levels and markers: opening range, the price at a time of day, fair value gaps,
 * futures roll days, and imported signals.
 *
 * Like the other studies these are causal: they only use the candles they are given (the
 * replay never hands a chart candles after its clock), so nothing here can leak the future.
 */
import type { Line, SessionBox, StudyCandle } from './studies.js';
import { localTime } from './time.js';

const nulls = (n: number): Line => new Array(n).fill(null);
const hm = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * Opening range: high and low of the candles inside [start, start + minutes) each day (exchange
 * time). Returns a box over the range while it forms, then its high, low and middle as lines
 * until the trading day ends. Candles longer than the range give nothing.
 */
export function openingRange(c: StudyCandle[], timeZone: string, start: string, minutes: number, tfMs: number, dayOf: (t: number) => number) {
  const n = c.length;
  const hi = nulls(n);
  const lo = nulls(n);
  const mid = nulls(n);
  const boxes: SessionBox[] = [];
  const s = hm(start);
  const tfMin = Math.round(tfMs / 60_000);
  if (s === null || minutes <= 0 || tfMin > minutes) return { lines: { hi, lo, mid }, boxes };
  const e = s + minutes;
  let box: SessionBox | null = null;
  let done: { h: number; l: number; day: number } | null = null;
  for (let i = 0; i < n; i++) {
    const x = c[i];
    const m = localTime(x.timestamp, timeZone).minuteOfDay;
    const day = dayOf(x.timestamp);
    if (done && done.day !== day) done = null;
    if (m >= s && m + tfMin <= e) {
      if (!box || dayOf(box.t0) !== day) {
        box = { label: 'OR', color: '#ff9800', t0: x.timestamp, t1: x.timestamp, high: x.high, low: x.low };
        boxes.push(box);
        done = null;
      } else {
        box.t1 = x.timestamp;
        box.high = Math.max(box.high, x.high);
        box.low = Math.min(box.low, x.low);
      }
      continue;
    }
    if (box && dayOf(box.t0) === day && m >= e && !done) done = { h: box.high, l: box.low, day };
    if (done) {
      hi[i] = done.h;
      lo[i] = done.l;
      mid[i] = (done.h + done.l) / 2;
    }
  }
  return { lines: { hi, lo, mid }, boxes };
}

/**
 * The price at a time of day: the close of the 1-minute bar that STARTS at `at` (e.g. 09:29, the
 * last minute before the New York open), held as a line for the rest of the trading day. Exact
 * when a candle ends at at + 1 minute (1m, 5m, 15m, 30m for 09:29); otherwise nothing is drawn.
 */
export function levelAtTime(c: StudyCandle[], timeZone: string, at: string, tfMs: number, dayOf: (t: number) => number): Line {
  const out = nulls(c.length);
  const t = hm(at);
  const tfMin = Math.round(tfMs / 60_000);
  if (t === null || tfMin < 1) return out;
  let level: { v: number; day: number } | null = null;
  for (let i = 0; i < c.length; i++) {
    const day = dayOf(c[i].timestamp);
    if (level && level.day !== day) level = null;
    if (level) out[i] = level.v;
    const m = localTime(c[i].timestamp, timeZone).minuteOfDay;
    if (m <= t && m + tfMin === t + 1) level = { v: c[i].close, day };
  }
  return out;
}

/**
 * Fair value gaps (3-candle imbalances). Bullish: candle 3's low is above candle 1's high;
 * bearish: candle 3's high is below candle 1's low. A gap is drawn from candle 1 until price
 * trades through all of it ("filled") or for `maxBars` candles. Gaps smaller than `minSize`
 * points are skipped.
 */
export function fairValueGaps(c: StudyCandle[], minSize: number, maxBars: number, keepFilled: boolean, colors = { bull: '#089981', bear: '#f23645' }): SessionBox[] {
  const out: SessionBox[] = [];
  const eps = 1e-9;
  for (let i = 2; i < c.length; i++) {
    const a = c[i - 2];
    const b = c[i];
    let gap: { low: number; high: number; bull: boolean } | null = null;
    if (b.low > a.high + eps && b.low - a.high >= minSize - eps) gap = { low: a.high, high: b.low, bull: true };
    else if (b.high < a.low - eps && a.low - b.high >= minSize - eps) gap = { low: b.high, high: a.low, bull: false };
    if (!gap) continue;
    let end = c.length - 1;
    let filled = false;
    for (let j = i + 1; j < c.length && j <= i + maxBars; j++) {
      if (gap.bull ? c[j].low <= gap.low + eps : c[j].high >= gap.high - eps) {
        end = j;
        filled = true;
        break;
      }
      end = j;
    }
    if (filled && !keepFilled) continue;
    out.push({
      label: '',
      color: gap.bull ? colors.bull : colors.bear,
      t0: a.timestamp,
      t1: c[Math.max(i, end)].timestamp,
      high: gap.high,
      low: gap.low,
      alpha: filled ? 0.07 : 0.18,
    });
  }
  return out;
}

const QUARTER = ['H', 'M', 'U', 'Z'];

/** yyyymmdd of the third Friday of a month. */
function thirdFriday(y: number, m: number): number {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const day = 1 + ((5 - first + 7) % 7) + 14;
  return y * 10_000 + m * 100 + day;
}

/**
 * CME equity-index futures roll dates (NQ, ES, …): eight calendar days before the quarterly
 * expiration (third Friday of March, June, September, December), when volume moves to the next
 * contract. A continuous series switches contracts around this day, which can show as a jump.
 */
export function cmeRollDates(fromKey: number, toKey: number): Array<{ key: number; label: string }> {
  const out: Array<{ key: number; label: string }> = [];
  const y0 = Math.floor(fromKey / 10_000) - 1;
  const y1 = Math.floor(toKey / 10_000) + 1;
  for (let y = y0; y <= y1; y++) {
    for (let q = 0; q < 4; q++) {
      const m = 3 + q * 3;
      const exp = thirdFriday(y, m);
      const d = new Date(Date.UTC(y, m - 1, exp % 100 - 8));
      const key = d.getUTCFullYear() * 10_000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
      if (key < fromKey || key > toKey) continue;
      const next = q === 3 ? `H${String((y + 1) % 100).padStart(2, '0')}` : `${QUARTER[q + 1]}${String(y % 100).padStart(2, '0')}`;
      out.push({ key, label: `Roll ${QUARTER[q]}${String(y % 100).padStart(2, '0')} → ${next}` });
    }
  }
  return out;
}

/** Vertical markers on the first candle of each roll day (trading-day keys from `dayOf`). */
export function rollDayMarks(c: StudyCandle[], dayOf: (t: number) => number, color = '#ff9800'): SessionBox[] {
  if (!c.length) return [];
  const rolls = cmeRollDates(dayOf(c[0].timestamp), dayOf(c[c.length - 1].timestamp));
  const out: SessionBox[] = [];
  let i = 0;
  for (const r of rolls) {
    while (i < c.length && dayOf(c[i].timestamp) < r.key) i++;
    if (i >= c.length) break;
    out.push({ label: r.label, color, t0: c[i].timestamp, t1: c[i].timestamp, high: c[i].high, low: c[i].low, vline: true });
  }
  return out;
}

// ---- imported signals -----------------------------------------------------------------------

export interface Signal {
  /** Epoch ms when the signal is known (it is hidden until the replay clock reaches it). */
  t: number;
  side: 'long' | 'short';
  price: number | null;
  sl: number | null;
  tp: number | null;
  label: string;
  /** Not taken (e.g. skipped by a filter): drawn hollow. */
  skipped: boolean;
}

export interface SignalMark {
  /** Timestamp of the candle the signal falls in. */
  t: number;
  price: number;
  side: 'long' | 'short';
  text: string;
  hollow: boolean;
}

const pick = (cols: string[], names: string[]) => names.map((n) => cols.indexOf(n)).find((i) => i >= 0) ?? -1;

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Parses a time with an explicit zone (ISO with offset/Z) or epoch seconds / ms. */
function parseTime(v: string): number | null {
  if (!v) return null;
  if (/^\d{9,13}$/.test(v)) return v.length <= 10 ? Number(v) * 1000 : Number(v);
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(v)) return null; // no zone: refuse rather than guess
  const t = Date.parse(v.replace(' ', 'T'));
  return Number.isFinite(t) ? t : null;
}

/**
 * Signals from a CSV: a time column (signal_time, time, timestamp, datetime, entry_time), a side
 * column (direction / side: long, short, buy, sell), and optionally entry price, stop, target and
 * a label. A typical backtester's *_trades.csv reads as-is. Times need a timezone (Z or an offset).
 */
export function parseSignalsCsv(text: string): { signals: Signal[]; skippedRows: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { signals: [], skippedRows: 0 };
  const cols = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const iT = pick(cols, ['signal_time', 'time', 'timestamp', 'datetime', 'date_time', 'entry_time']);
  const iSide = pick(cols, ['direction', 'side', 'action', 'signal']);
  const iPx = pick(cols, ['entry_price', 'price', 'entry']);
  const iSl = pick(cols, ['stop_loss', 'sl', 'stop']);
  const iTp = pick(cols, ['take_profit', 'tp', 'target']);
  const iLabel = pick(cols, ['label', 'setup', 'exit_reason', 'note']);
  const iStatus = pick(cols, ['status']);
  const iSkip = pick(cols, ['skip_reason']);
  if (iT < 0 || iSide < 0) throw new Error('The CSV needs a time column (signal_time, time, timestamp…) and a side column (direction or side)');
  const num = (v: string | undefined) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const signals: Signal[] = [];
  let skippedRows = 0;
  for (const line of lines.slice(1)) {
    const f = splitCsv(line);
    const t = parseTime(f[iT] ?? '');
    const s = (f[iSide] ?? '').toLowerCase();
    const side = s.startsWith('l') || s.startsWith('b') ? 'long' : s.startsWith('s') ? 'short' : null;
    if (t === null || !side) {
      skippedRows++;
      continue;
    }
    const status = iStatus >= 0 ? (f[iStatus] ?? '').toLowerCase() : '';
    const skipReason = iSkip >= 0 ? f[iSkip] ?? '' : '';
    const skipped = status === 'skipped' || Boolean(skipReason);
    signals.push({
      t,
      side,
      price: num(f[iPx]),
      sl: num(f[iSl]),
      tp: num(f[iTp]),
      label: skipped ? skipReason || 'skipped' : iLabel >= 0 ? f[iLabel] ?? '' : '',
      skipped,
    });
  }
  signals.sort((a, b) => a.t - b.t);
  return { signals, skippedRows };
}

/**
 * Markers for the signals known by `clock`, each on the candle it falls in (a signal inside a
 * forming candle only shows once the clock has reached it), at the signal's price or, with
 * `atCandle` (or no price), under the candle's low for a long and over its high for a short.
 */
export function signalMarks(c: StudyCandle[], signals: Signal[], clock: number | null, showSkipped: boolean, atCandle = false): SignalMark[] {
  if (!c.length || !signals.length) return [];
  const out: SignalMark[] = [];
  const first = c[0].timestamp;
  let j = 0;
  for (const s of signals) {
    if (s.t < first) continue;
    if (clock !== null && s.t > clock) break;
    if (s.skipped && !showSkipped) continue;
    while (j + 1 < c.length && c[j + 1].timestamp <= s.t) j++;
    const k = c[j];
    out.push({
      t: k.timestamp,
      // At the candle when asked (signals priced in another instrument, e.g. a CFD on an NQ chart).
      price: atCandle || s.price === null ? (s.side === 'long' ? k.low : k.high) : s.price,
      side: s.side,
      text: [s.side === 'long' ? 'L' : 'S', s.label].filter(Boolean).join(' '),
      hollow: s.skipped,
    });
  }
  return out;
}
