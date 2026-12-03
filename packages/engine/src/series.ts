/**
 * A contiguous run of 1-minute bars with the derived local-time columns the replay needs.
 *
 * Built once when months are loaded. The derived columns (local date, minute of day,
 * trading day) make session navigation and aggregation simple array scans instead of
 * repeated timezone maths.
 */
import { BarArrays } from './chunk.js';
import { SymbolSpec } from './symbols.js';
import { addDays, localTime, parseHhMm } from './time.js';

export interface Series extends BarArrays {
  length: number;
  spec: SymbolSpec;
  /** Local calendar date, yyyymmdd. */
  dateKey: Int32Array;
  /** Minutes since local midnight. */
  minuteOfDay: Int16Array;
  /** Trading day (yyyymmdd) after the symbol's day rollover, e.g. 18:00 for CME. */
  tradeDay: Int32Array;
}

export function concatBars(parts: BarArrays[]): BarArrays {
  const n = parts.reduce((s, p) => s + p.t.length, 0);
  const out: BarArrays = {
    t: new Float64Array(n),
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    v: new Float64Array(n),
  };
  let at = 0;
  for (const p of parts) {
    out.t.set(p.t, at);
    out.o.set(p.o, at);
    out.h.set(p.h, at);
    out.l.set(p.l, at);
    out.c.set(p.c, at);
    out.v.set(p.v, at);
    at += p.t.length;
  }
  return out;
}

export function buildSeries(bars: BarArrays, spec: SymbolSpec): Series {
  const n = bars.t.length;
  const dateKey = new Int32Array(n);
  const minuteOfDay = new Int16Array(n);
  const tradeDay = new Int32Array(n);
  const rollover = parseHhMm(spec.tradingDayStart);
  for (let i = 0; i < n; i++) {
    const lt = localTime(bars.t[i], spec.timezone);
    dateKey[i] = lt.dateKey;
    minuteOfDay[i] = lt.minuteOfDay;
    tradeDay[i] = rollover > 0 && lt.minuteOfDay >= rollover ? addDays(lt.dateKey, 1) : lt.dateKey;
  }
  return { ...bars, length: n, spec, dateKey, minuteOfDay, tradeDay };
}

/** Index of the last bar with t <= ms, or -1. Binary search. */
export function indexAtOrBefore(s: Series, ms: number): number {
  let lo = 0;
  let hi = s.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.t[mid] <= ms) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
