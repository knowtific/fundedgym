/**
 * Month chunks: how bars are stored and shipped to the browser.
 *
 * One file per symbol per UTC month, as JSON (gzipped on disk). Prices are integers on the
 * tick grid and delta-encoded, which keeps a month of NQ 1-minute bars to a few hundred KB.
 *
 *   t:  first value is epoch seconds, then seconds since the previous bar
 *   o:  first value is the open in ticks, then open minus the previous close
 *   h:  high minus open (ticks, >= 0)
 *   l:  open minus low (ticks, >= 0)
 *   c:  close minus open (ticks)
 *   v:  volume
 */
import { RawBar, toTicks } from './csv.js';

export interface MonthChunk {
  format: 'fundedgym-month-v1';
  symbol: string;
  /** "YYYY-MM", UTC. */
  month: string;
  tickSize: number;
  count: number;
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

/** Struct-of-arrays bars, the in-memory form everything else works on. */
export interface BarArrays {
  t: Float64Array;
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  v: Float64Array;
}

export function monthKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Bars must be sorted by time and de-duplicated. */
export function encodeMonth(symbol: string, month: string, tickSize: number, bars: RawBar[]): MonthChunk {
  const chunk: MonthChunk = {
    format: 'fundedgym-month-v1',
    symbol,
    month,
    tickSize,
    count: bars.length,
    t: [],
    o: [],
    h: [],
    l: [],
    c: [],
    v: [],
  };
  let prevT = 0;
  let prevC = 0;
  bars.forEach((b, i) => {
    const sec = Math.round(b.t / 1000);
    const O = toTicks(b.o, tickSize);
    const H = toTicks(b.h, tickSize);
    const L = toTicks(b.l, tickSize);
    const C = toTicks(b.c, tickSize);
    chunk.t.push(i === 0 ? sec : sec - prevT);
    chunk.o.push(i === 0 ? O : O - prevC);
    chunk.h.push(H - O);
    chunk.l.push(O - L);
    chunk.c.push(C - O);
    chunk.v.push(Math.round(b.v));
    prevT = sec;
    prevC = C;
  });
  return chunk;
}

export function decodeMonth(chunk: MonthChunk): BarArrays {
  if (chunk.format !== 'fundedgym-month-v1') throw new Error(`Unknown chunk format ${chunk.format}`);
  const n = chunk.count;
  const out: BarArrays = {
    t: new Float64Array(n),
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    v: new Float64Array(n),
  };
  const ts = chunk.tickSize;
  let sec = 0;
  let prevC = 0;
  for (let i = 0; i < n; i++) {
    sec = i === 0 ? chunk.t[0] : sec + chunk.t[i];
    const O = i === 0 ? chunk.o[0] : prevC + chunk.o[i];
    const C = O + chunk.c[i];
    out.t[i] = sec * 1000;
    out.o[i] = O * ts;
    out.h[i] = (O + chunk.h[i]) * ts;
    out.l[i] = (O - chunk.l[i]) * ts;
    out.c[i] = C * ts;
    out.v[i] = chunk.v[i];
    prevC = C;
  }
  return out;
}

export function decodeToRaw(chunk: MonthChunk): RawBar[] {
  const a = decodeMonth(chunk);
  const bars: RawBar[] = new Array(chunk.count);
  for (let i = 0; i < chunk.count; i++) {
    bars[i] = { t: a.t[i], o: a.o[i], h: a.h[i], l: a.l[i], c: a.c[i], v: a.v[i] };
  }
  return bars;
}

/** Merges bar lists; on a duplicate timestamp the bar from `incoming` wins. Output is sorted. */
export function mergeBars(existing: RawBar[], incoming: RawBar[]): RawBar[] {
  const byTime = new Map<number, RawBar>();
  for (const b of existing) byTime.set(b.t, b);
  for (const b of incoming) byTime.set(b.t, b);
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}
