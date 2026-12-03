/**
 * Builds higher-timeframe candles from 1-minute bars.
 *
 * During replay only the bars up to the replay clock exist, so the last higher-timeframe
 * candle is usually still forming: a 5-minute candle at 09:32 holds 09:30-09:32 only.
 * `aggregateRange` produces that partial candle naturally because it stops at `to`.
 *
 * Intraday buckets align to whole multiples of the timeframe in UTC. Because New York's
 * offset is a whole number of hours, that is the same as :00/:05/:15 local alignment.
 * Daily candles use the symbol's trading day (18:00 rollover for CME), as TradingView does.
 * Weekly candles group trading days Monday to Friday (so Sunday evening opens the week).
 */
import { Series } from './series.js';

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | 'D' | 'W';

export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', 'D', 'W'];

/** Daily and weekly candles: each one is a whole trading day or more. */
export const isDailyOrAbove = (tf: Timeframe) => tf === 'D' || tf === 'W';

const MINUTES: Record<Exclude<Timeframe, 'D' | 'W'>, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '4h': 240,
};

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Bucket identity of bar i in timeframe tf. Bars in the same bucket form one candle. */
export function bucketKey(s: Series, i: number, tf: Timeframe): number {
  if (tf === 'D') return s.tradeDay[i];
  if (tf === 'W') return weekMonday(s.tradeDay[i]);
  if (tf === '4h') {
    // 4h candles start at the trading-day rollover (18:00, 22:00, 02:00 … New York) so
    // they line up with the session, not with UTC midnight.
    return s.tradeDay[i] * 10 + Math.floor(minutesIntoTradeDay(s, i) / 240);
  }
  return Math.floor(s.t[i] / (MINUTES[tf] * 60_000));
}

/** Days since 1970-01-01 of a YYYYMMDD date key. */
function epochDay(dateKey: number): number {
  return Date.UTC(Math.floor(dateKey / 10_000), Math.floor((dateKey % 10_000) / 100) - 1, dateKey % 100) / 86_400_000;
}

/** The Monday (as days since 1970-01-01) of the week containing a trading date. 1970-01-05 was a Monday. */
function weekMonday(dateKey: number): number {
  const d = epochDay(dateKey);
  return d - ((((d - 4) % 7) + 7) % 7);
}

function minutesIntoTradeDay(s: Series, i: number): number {
  const [hh, mm] = s.spec.tradingDayStart.split(':').map(Number);
  const rollover = hh * 60 + mm;
  return (s.minuteOfDay[i] - rollover + 1440) % 1440;
}

/** Display timestamp of the candle containing bar i. */
export function bucketTimestamp(s: Series, i: number, tf: Timeframe): number {
  if (tf === 'W') return weekMonday(s.tradeDay[i]) * 86_400_000 + 12 * 3_600_000; // noon UTC, Monday
  if (tf === 'D') {
    // Noon UTC of the trading date: shows the right date in any timezone near the exchange.
    const d = s.tradeDay[i];
    return Date.UTC(Math.floor(d / 10_000), Math.floor((d % 10_000) / 100) - 1, d % 100, 12);
  }
  if (tf === '4h') return s.t[i] - (minutesIntoTradeDay(s, i) % 240) * 60_000;
  const span = MINUTES[tf] * 60_000;
  return Math.floor(s.t[i] / span) * span;
}

/** Candles covering bars from..to (inclusive). The last candle may be partial. */
export function aggregateRange(s: Series, from: number, to: number, tf: Timeframe): Candle[] {
  const out: Candle[] = [];
  let key = NaN;
  let cur: Candle | null = null;
  for (let i = from; i <= to; i++) {
    const k = bucketKey(s, i, tf);
    if (cur === null || k !== key) {
      cur = {
        timestamp: bucketTimestamp(s, i, tf),
        open: s.o[i],
        high: s.h[i],
        low: s.l[i],
        close: s.c[i],
        volume: s.v[i],
      };
      out.push(cur);
      key = k;
    } else {
      if (s.h[i] > cur.high) cur.high = s.h[i];
      if (s.l[i] < cur.low) cur.low = s.l[i];
      cur.close = s.c[i];
      cur.volume += s.v[i];
    }
  }
  return out;
}

/**
 * Index of the first 1-minute bar of the candle that is `count` candles back from the candle
 * containing `to`. Used to send the chart a bounded history instead of every loaded bar.
 */
export function startOfCandlesBack(s: Series, to: number, tf: Timeframe, count: number): number {
  if (to < 0) return 0;
  let seen = 1;
  let key = bucketKey(s, to, tf);
  let i = to;
  while (i > 0) {
    const k = bucketKey(s, i - 1, tf);
    if (k !== key) {
      if (seen >= count) break;
      seen++;
      key = k;
    }
    i--;
  }
  return i;
}
