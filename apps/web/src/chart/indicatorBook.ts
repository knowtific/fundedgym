/**
 * Indicator values for the candles on the chart, updated in O(1) per replay step.
 *
 * A replay step either appends a candle or updates the forming last candle. Both only change
 * the last value, which depends on the previous one, so we keep the series as arrays and
 * recompute just the tail.
 */
import type { Candle } from '@fundedgym/engine';

export interface IndicatorValues {
  ema9: number;
  ema21: number;
  vwap: number | null;
}

const K9 = 2 / (9 + 1);
const K21 = 2 / (21 + 1);

export class IndicatorBook {
  candles: Candle[] = [];
  ema9: number[] = [];
  ema21: number[] = [];
  vwap: Array<number | null> = [];
  private cumPV: number[] = [];
  private cumV: number[] = [];
  private day: number[] = [];

  constructor(private dayOf: (timestamp: number) => number) {}

  reset(candles: Candle[]) {
    this.candles = candles.slice();
    this.ema9 = [];
    this.ema21 = [];
    this.vwap = [];
    this.cumPV = [];
    this.cumV = [];
    this.day = [];
    for (let i = 0; i < this.candles.length; i++) this.computeAt(i);
  }

  /** Appends a candle, or replaces the last one if it has the same timestamp. */
  upsert(candle: Candle): 'append' | 'replace' {
    const last = this.candles[this.candles.length - 1];
    if (last && last.timestamp === candle.timestamp) {
      this.candles[this.candles.length - 1] = candle;
      this.computeAt(this.candles.length - 1);
      return 'replace';
    }
    this.candles.push(candle);
    this.computeAt(this.candles.length - 1);
    return 'append';
  }

  at(i: number): IndicatorValues {
    return { ema9: this.ema9[i], ema21: this.ema21[i], vwap: this.vwap[i] };
  }

  private computeAt(i: number) {
    const c = this.candles[i];
    const prev9 = i > 0 ? this.ema9[i - 1] : c.close;
    const prev21 = i > 0 ? this.ema21[i - 1] : c.close;
    this.ema9[i] = c.close * K9 + prev9 * (1 - K9);
    this.ema21[i] = c.close * K21 + prev21 * (1 - K21);
    const d = this.dayOf(c.timestamp);
    this.day[i] = d;
    const same = i > 0 && this.day[i - 1] === d;
    const tp = (c.high + c.low + c.close) / 3;
    this.cumPV[i] = (same ? this.cumPV[i - 1] : 0) + tp * c.volume;
    this.cumV[i] = (same ? this.cumV[i - 1] : 0) + c.volume;
    this.vwap[i] = this.cumV[i] > 0 ? this.cumPV[i] / this.cumV[i] : null;
  }
}
