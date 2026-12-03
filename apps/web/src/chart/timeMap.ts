/**
 * Maps real time (UTC ms) <-> the chart's bar index ("logical" in Lightweight Charts).
 *
 * Drawings store real time, but the chart places things by bar index, and weekends,
 * overnight halts and the future (right of the last bar) have no bars. Between bars we
 * interpolate. Beyond the data we extrapolate by one timeframe per bar, as TradingView does.
 */
import type { Timeframe } from '@fundedgym/engine';
import { tzOffsetMs } from '@fundedgym/engine';

export const TF_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  D: 86_400_000,
  W: 7 * 86_400_000,
};

export class TimeMap {
  times: number[] = [];
  stepMs = 60_000;

  set(times: number[], stepMs: number) {
    this.times = times;
    this.stepMs = stepMs;
  }

  toLogical(t: number): number {
    const a = this.times;
    const n = a.length;
    if (n === 0) return 0;
    if (t <= a[0]) return (t - a[0]) / this.stepMs;
    if (t >= a[n - 1]) return n - 1 + (t - a[n - 1]) / this.stepMs;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - a[lo]) / (a[lo + 1] - a[lo]);
  }

  toTime(logical: number): number {
    const a = this.times;
    const n = a.length;
    if (n === 0) return 0;
    if (logical <= 0) return a[0] + logical * this.stepMs;
    if (logical >= n - 1) return a[n - 1] + (logical - (n - 1)) * this.stepMs;
    const i = Math.floor(logical);
    return a[i] + (logical - i) * (a[i + 1] - a[i]);
  }
}

/**
 * Lightweight Charts formats times in UTC. Shifting each bar by the exchange's UTC offset
 * makes the axis and crosshair show exchange-local time (New York for CME), like TradingView.
 */
export function toChartTime(utcMs: number, timeZone: string): number {
  return Math.round((utcMs + tzOffsetMs(utcMs, timeZone)) / 1000);
}
