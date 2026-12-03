/**
 * Technical studies (indicators), as plain functions over candle arrays.
 *
 * Definitions follow TradingView's Pine built-ins (ta.sma, ta.ema, ta.rma, ta.rsi, …) so values
 * match what a TradingView user expects. Every function is causal (bar i only uses bars ≤ i),
 * so replay never leaks the future. Missing values (warm-up) are `null`.
 */
import { localTime } from './time.js';

export interface StudyCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Line = Array<number | null>;

const nulls = (n: number): Line => new Array(n).fill(null);

// ---- moving averages ------------------------------------------------------------------

export function sma(src: Line, n: number): Line {
  const out = nulls(src.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (v === null) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += v;
    count++;
    if (count > n) {
      sum -= src[i - n] as number;
      count = n;
    }
    if (count === n) out[i] = sum / n;
  }
  return out;
}

/** Pine ta.ema: alpha = 2/(n+1), seeded with the first value. */
export function ema(src: Line, n: number): Line {
  const out = nulls(src.length);
  const a = 2 / (n + 1);
  let prev: number | null = null;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (v === null) continue;
    prev = prev === null ? v : a * v + (1 - a) * prev;
    out[i] = prev;
  }
  return out;
}

/** Pine ta.rma (Wilder): alpha = 1/n, seeded with the SMA of the first n values. */
export function rma(src: Line, n: number): Line {
  const out = nulls(src.length);
  let prev: number | null = null;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (v === null) continue;
    if (prev === null) {
      seed += v;
      count++;
      if (count === n) {
        prev = seed / n;
        out[i] = prev;
      }
      continue;
    }
    prev = (v + (n - 1) * prev) / n;
    out[i] = prev;
  }
  return out;
}

export function wma(src: Line, n: number): Line {
  const out = nulls(src.length);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < src.length; i++) {
    let s = 0;
    let ok = true;
    for (let k = 0; k < n; k++) {
      const v = src[i - k];
      if (v === null) {
        ok = false;
        break;
      }
      s += v * (n - k);
    }
    if (ok) out[i] = s / denom;
  }
  return out;
}

/** Hull MA: WMA(2·WMA(n/2) − WMA(n), √n). */
export function hma(src: Line, n: number): Line {
  const half = wma(src, Math.max(1, Math.floor(n / 2)));
  const full = wma(src, n);
  const diff = half.map((h, i) => (h === null || full[i] === null ? null : 2 * h - (full[i] as number)));
  return wma(diff, Math.max(1, Math.round(Math.sqrt(n))));
}

// ---- helpers ----------------------------------------------------------------------------

const closes = (c: StudyCandle[]): Line => c.map((x) => x.close);

function highest(src: Line, n: number, i: number) {
  let m = -Infinity;
  for (let k = Math.max(0, i - n + 1); k <= i; k++) if ((src[k] as number) > m) m = src[k] as number;
  return m;
}

function lowest(src: Line, n: number, i: number) {
  let m = Infinity;
  for (let k = Math.max(0, i - n + 1); k <= i; k++) if ((src[k] as number) < m) m = src[k] as number;
  return m;
}

export function trueRange(c: StudyCandle[]): Line {
  return c.map((x, i) =>
    i === 0 ? x.high - x.low : Math.max(x.high - x.low, Math.abs(x.high - c[i - 1].close), Math.abs(x.low - c[i - 1].close)),
  );
}

// ---- oscillators and volatility ----------------------------------------------------------

export function atr(c: StudyCandle[], n: number): Line {
  return rma(trueRange(c), n);
}

/** Pine ta.rsi. */
export function rsi(src: Line, n: number): Line {
  const up: Line = src.map((v, i) => (i === 0 || v === null || src[i - 1] === null ? (i === 0 ? null : 0) : Math.max(v - (src[i - 1] as number), 0)));
  const dn: Line = src.map((v, i) => (i === 0 || v === null || src[i - 1] === null ? (i === 0 ? null : 0) : Math.max((src[i - 1] as number) - v, 0)));
  const ru = rma(up, n);
  const rd = rma(dn, n);
  return ru.map((u, i) => {
    const d = rd[i];
    if (u === null || d === null) return null;
    if (d === 0) return 100;
    if (u === 0) return 0;
    return 100 - 100 / (1 + u / d);
  });
}

export function macd(src: Line, fast: number, slow: number, signal: number) {
  const f = ema(src, fast);
  const s = ema(src, slow);
  const line = f.map((v, i) => (v === null || s[i] === null ? null : v - (s[i] as number)));
  const sig = ema(line, signal);
  const hist = line.map((v, i) => (v === null || sig[i] === null ? null : v - (sig[i] as number)));
  return { macd: line, signal: sig, hist };
}

/** Stochastic %K (smoothed) and %D. */
export function stoch(c: StudyCandle[], kLen: number, kSmooth: number, dLen: number) {
  const hi: Line = c.map((x) => x.high);
  const lo: Line = c.map((x) => x.low);
  const raw: Line = c.map((x, i) => {
    if (i < kLen - 1) return null;
    const h = highest(hi, kLen, i);
    const l = lowest(lo, kLen, i);
    return h === l ? 0 : (100 * (x.close - l)) / (h - l);
  });
  const k = sma(raw, kSmooth);
  return { k, d: sma(k, dLen) };
}

export function cci(c: StudyCandle[], n: number): Line {
  const tp: Line = c.map((x) => (x.high + x.low + x.close) / 3);
  const ma = sma(tp, n);
  return tp.map((v, i) => {
    const m = ma[i];
    if (m === null) return null;
    let dev = 0;
    for (let k = i - n + 1; k <= i; k++) dev += Math.abs((tp[k] as number) - m);
    dev /= n;
    return dev === 0 ? 0 : ((v as number) - m) / (0.015 * dev);
  });
}

export function williamsR(c: StudyCandle[], n: number): Line {
  const hi: Line = c.map((x) => x.high);
  const lo: Line = c.map((x) => x.low);
  return c.map((x, i) => {
    if (i < n - 1) return null;
    const h = highest(hi, n, i);
    const l = lowest(lo, n, i);
    return h === l ? 0 : (-100 * (h - x.close)) / (h - l);
  });
}

export function momentum(src: Line, n: number): Line {
  return src.map((v, i) => (i < n || v === null || src[i - n] === null ? null : v - (src[i - n] as number)));
}

export function roc(src: Line, n: number): Line {
  return src.map((v, i) => (i < n || v === null || !src[i - n] ? null : (100 * (v - (src[i - n] as number))) / (src[i - n] as number)));
}

export function obv(c: StudyCandle[]): Line {
  let acc = 0;
  return c.map((x, i) => {
    if (i > 0) acc += x.close > c[i - 1].close ? x.volume : x.close < c[i - 1].close ? -x.volume : 0;
    return acc;
  });
}

export function mfi(c: StudyCandle[], n: number): Line {
  const tp = c.map((x) => (x.high + x.low + x.close) / 3);
  return c.map((_, i) => {
    if (i < n) return null;
    let pos = 0;
    let neg = 0;
    for (let k = i - n + 1; k <= i; k++) {
      const flow = tp[k] * c[k].volume;
      if (tp[k] > tp[k - 1]) pos += flow;
      else if (tp[k] < tp[k - 1]) neg += flow;
    }
    return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
  });
}

/** Pine ta.dmi: +DI, −DI and ADX. */
export function dmi(c: StudyCandle[], diLen: number, adxLen: number) {
  const plusDM: Line = c.map((x, i) => {
    if (i === 0) return null;
    const up = x.high - c[i - 1].high;
    const down = c[i - 1].low - x.low;
    return up > down && up > 0 ? up : 0;
  });
  const minusDM: Line = c.map((x, i) => {
    if (i === 0) return null;
    const up = x.high - c[i - 1].high;
    const down = c[i - 1].low - x.low;
    return down > up && down > 0 ? down : 0;
  });
  const tr = rma(trueRange(c).map((v, i) => (i === 0 ? null : v)), diLen);
  const p = rma(plusDM, diLen);
  const m = rma(minusDM, diLen);
  const plus = p.map((v, i) => (v === null || !tr[i] ? null : (100 * v) / (tr[i] as number)));
  const minus = m.map((v, i) => (v === null || !tr[i] ? null : (100 * v) / (tr[i] as number)));
  const dx: Line = plus.map((v, i) => {
    const w = minus[i];
    if (v === null || w === null) return null;
    const s = v + w;
    return s === 0 ? 0 : (100 * Math.abs(v - w)) / s;
  });
  return { plus, minus, adx: rma(dx, adxLen) };
}

// ---- bands and channels --------------------------------------------------------------------

export function bollinger(src: Line, n: number, mult: number) {
  const basis = sma(src, n);
  const upper = nulls(src.length);
  const lower = nulls(src.length);
  for (let i = 0; i < src.length; i++) {
    const b = basis[i];
    if (b === null) continue;
    let v = 0;
    for (let k = i - n + 1; k <= i; k++) v += ((src[k] as number) - b) ** 2;
    const sd = Math.sqrt(v / n);
    upper[i] = b + mult * sd;
    lower[i] = b - mult * sd;
  }
  return { basis, upper, lower };
}

export function keltner(c: StudyCandle[], n: number, mult: number) {
  const basis = ema(closes(c), n);
  const range = atr(c, n);
  return {
    basis,
    upper: basis.map((b, i) => (b === null || range[i] === null ? null : b + mult * (range[i] as number))),
    lower: basis.map((b, i) => (b === null || range[i] === null ? null : b - mult * (range[i] as number))),
  };
}

export function donchian(c: StudyCandle[], n: number) {
  const hi: Line = c.map((x) => x.high);
  const lo: Line = c.map((x) => x.low);
  const upper = c.map((_, i) => (i < n - 1 ? null : highest(hi, n, i)));
  const lower = c.map((_, i) => (i < n - 1 ? null : lowest(lo, n, i)));
  return { upper, lower, basis: upper.map((u, i) => (u === null ? null : (u + (lower[i] as number)) / 2)) };
}

/** Parabolic SAR (Pine ta.sar). */
export function psar(c: StudyCandle[], start: number, inc: number, max: number): Line {
  const out = nulls(c.length);
  if (c.length < 2) return out;
  let long = c[1].close >= c[0].close;
  let af = start;
  let ep = long ? Math.max(c[0].high, c[1].high) : Math.min(c[0].low, c[1].low);
  let sar = long ? Math.min(c[0].low, c[1].low) : Math.max(c[0].high, c[1].high);
  out[1] = sar;
  for (let i = 2; i < c.length; i++) {
    sar = sar + af * (ep - sar);
    if (long) {
      sar = Math.min(sar, c[i - 1].low, c[i - 2].low);
      if (c[i].low < sar) {
        long = false;
        sar = ep;
        ep = c[i].low;
        af = start;
      } else if (c[i].high > ep) {
        ep = c[i].high;
        af = Math.min(af + inc, max);
      }
    } else {
      sar = Math.max(sar, c[i - 1].high, c[i - 2].high);
      if (c[i].high > sar) {
        long = true;
        sar = ep;
        ep = c[i].high;
        af = start;
      } else if (c[i].low < ep) {
        ep = c[i].low;
        af = Math.min(af + inc, max);
      }
    }
    out[i] = sar;
  }
  return out;
}

/** Supertrend: the line sits below price in an uptrend (`up`) and above it in a downtrend (`down`). */
export function supertrend(c: StudyCandle[], atrLen: number, factor: number) {
  const a = atr(c, atrLen);
  const up = nulls(c.length);
  const down = nulls(c.length);
  let lower = NaN;
  let upper = NaN;
  let dirUp = true;
  for (let i = 0; i < c.length; i++) {
    const r = a[i];
    if (r === null) continue;
    const mid = (c[i].high + c[i].low) / 2;
    const l = mid - factor * r;
    const u = mid + factor * r;
    const prevClose = i > 0 ? c[i - 1].close : c[i].close;
    lower = Number.isNaN(lower) || l > lower || prevClose < lower ? l : lower;
    upper = Number.isNaN(upper) || u < upper || prevClose > upper ? u : upper;
    if (dirUp && c[i].close < lower) dirUp = false;
    else if (!dirUp && c[i].close > upper) dirUp = true;
    if (dirUp) up[i] = lower;
    else down[i] = upper;
  }
  return { up, down };
}

// ---- daily levels ---------------------------------------------------------------------------

/**
 * Levels from the PREVIOUS trading day: high, low, close and classic floor pivots.
 * `dayOf(timestamp)` gives the trading day of a candle.
 */
export function previousDayLevels(c: StudyCandle[], dayOf: (t: number) => number) {
  const n = c.length;
  const pdh = nulls(n);
  const pdl = nulls(n);
  const pdc = nulls(n);
  let curDay = NaN;
  let h = -Infinity;
  let l = Infinity;
  let cl = NaN;
  let prev: { h: number; l: number; c: number } | null = null;
  for (let i = 0; i < n; i++) {
    const d = dayOf(c[i].timestamp);
    if (d !== curDay) {
      if (!Number.isNaN(curDay)) prev = { h, l, c: cl };
      curDay = d;
      h = -Infinity;
      l = Infinity;
    }
    h = Math.max(h, c[i].high);
    l = Math.min(l, c[i].low);
    cl = c[i].close;
    if (prev) {
      pdh[i] = prev.h;
      pdl[i] = prev.l;
      pdc[i] = prev.c;
    }
  }
  const pp = pdh.map((v, i) => (v === null ? null : (v + (pdl[i] as number) + (pdc[i] as number)) / 3));
  return {
    pdh,
    pdl,
    pdc,
    pp,
    r1: pp.map((p, i) => (p === null ? null : 2 * p - (pdl[i] as number))),
    s1: pp.map((p, i) => (p === null ? null : 2 * p - (pdh[i] as number))),
    r2: pp.map((p, i) => (p === null ? null : p + ((pdh[i] as number) - (pdl[i] as number)))),
    s2: pp.map((p, i) => (p === null ? null : p - ((pdh[i] as number) - (pdl[i] as number)))),
  };
}

// ---- trading sessions --------------------------------------------------------------------

export interface SessionDef {
  label: string;
  /** Local "HH:MM" in the symbol's timezone. */
  start: string;
  end: string;
  color: string;
}

export interface SessionBox {
  label: string;
  color: string;
  /** Candle timestamps of the first and last candle inside the session. */
  t0: number;
  t1: number;
  high: number;
  low: number;
  /** Fill opacity (default 0.12). */
  alpha?: number;
  /** Draw a vertical line at t0 across the pane instead of a box (e.g. roll days). */
  vline?: boolean;
}

const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Boxes around each session's range (TradingView "Trading Sessions" style). A session may cross
 * midnight (e.g. 20:00-02:00). A box can still be open (the session in progress during replay).
 */
export function sessionBoxes(c: StudyCandle[], timeZone: string, defs: SessionDef[]): SessionBox[] {
  const out: SessionBox[] = [];
  for (const def of defs) {
    const s = hm(def.start);
    const e = hm(def.end);
    const inside = (m: number) => (s <= e ? m >= s && m < e : m >= s || m < e);
    let cur: SessionBox | null = null;
    let lastT = -Infinity;
    for (const x of c) {
      const lt = localTime(x.timestamp, timeZone);
      if (!inside(lt.minuteOfDay)) {
        if (cur) out.push(cur);
        cur = null;
        continue;
      }
      // A gap longer than 6 hours (weekend, halt) starts a new box even without a break bar.
      if (!cur || x.timestamp - lastT > 6 * 3_600_000) {
        if (cur) out.push(cur);
        cur = { label: def.label, color: def.color, t0: x.timestamp, t1: x.timestamp, high: x.high, low: x.low };
      } else {
        cur.t1 = x.timestamp;
        cur.high = Math.max(cur.high, x.high);
        cur.low = Math.min(cur.low, x.low);
      }
      lastT = x.timestamp;
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.t0 - b.t0);
}
