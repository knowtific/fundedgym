/**
 * Indicators that are not built into the chart library.
 *
 * Each takes plain candle arrays so it works for any timeframe the chart shows. All are a
 * single O(n) pass; on a replay step the chart recomputes over the bars it holds, which
 * is a few thousand at most.
 */

export interface OhlcvLike {
  timestamp: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/**
 * Volume-weighted average price, reset at the start of each trading day.
 * `dayOf(timestamp)` returns the trading-day key of a candle.
 */
export function sessionVwap(candles: OhlcvLike[], dayOf: (timestamp: number) => number): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length);
  let day = NaN;
  let pv = 0;
  let vol = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const d = dayOf(c.timestamp);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const v = c.volume ?? 0;
    pv += ((c.high + c.low + c.close) / 3) * v;
    vol += v;
    out[i] = vol > 0 ? pv / vol : null;
  }
  return out;
}
