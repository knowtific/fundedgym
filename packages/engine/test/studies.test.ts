import { describe, expect, it } from 'vitest';
import {
  bollinger,
  dmi,
  ema,
  localToUtcMs,
  macd,
  obv,
  previousDayLevels,
  rma,
  rsi,
  sessionBoxes,
  sma,
  StudyCandle,
  stoch,
  supertrend,
  wma,
} from '../src/index.js';

const c = (close: number, i = 0, extra: Partial<StudyCandle> = {}): StudyCandle => ({
  timestamp: i * 60_000,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 100,
  ...extra,
});

describe('moving averages (Pine definitions)', () => {
  const src = [1, 2, 3, 4, 5, 6];
  it('sma / wma', () => {
    expect(sma(src, 3)).toEqual([null, null, 2, 3, 4, 5]);
    expect(wma(src, 3)).toEqual([null, null, (1 + 4 + 9) / 6, (2 + 6 + 12) / 6, (3 + 8 + 15) / 6, (4 + 10 + 18) / 6]);
  });
  it('ema seeds with the first value', () => {
    const e = ema(src, 3); // alpha 0.5
    expect(e[0]).toBe(1);
    expect(e[1]).toBe(1.5);
    expect(e[2]).toBe(2.25);
  });
  it('rma seeds with the SMA of the first n values', () => {
    const r = rma(src, 3);
    expect(r.slice(0, 3)).toEqual([null, null, 2]);
    expect(r[3]).toBeCloseTo((4 + 2 * 2) / 3);
  });
});

describe('oscillators', () => {
  it('RSI is 100 on a steady rise, 0 on a steady fall, ~50 when balanced', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up, 14).at(-1)).toBe(100);
    const down = up.slice().reverse();
    expect(rsi(down, 14).at(-1)).toBe(0);
    const zig = Array.from({ length: 60 }, (_, i) => (i % 2 ? 101 : 100));
    expect(rsi(zig, 14).at(-1)!).toBeGreaterThan(40);
    expect(rsi(zig, 14).at(-1)!).toBeLessThan(60);
  });

  it('MACD histogram = MACD − signal', () => {
    const src = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 5) * 5);
    const m = macd(src, 12, 26, 9);
    const i = 79;
    expect(m.hist[i]).toBeCloseTo((m.macd[i] as number) - (m.signal[i] as number));
  });

  it('stochastic %K is 100 at the top of the range', () => {
    const candles = Array.from({ length: 20 }, (_, i) => c(100 + i, i, { high: 100 + i, low: 99 + i }));
    expect(stoch(candles, 14, 1, 3).k.at(-1)).toBe(100);
  });

  it('DMI: a steady uptrend has +DI above −DI and a rising ADX', () => {
    const candles = Array.from({ length: 80 }, (_, i) => c(100 + i, i));
    const d = dmi(candles, 14, 14);
    expect(d.plus.at(-1)!).toBeGreaterThan(d.minus.at(-1)!);
    expect(d.adx.at(-1)!).toBeGreaterThan(50);
  });

  it('OBV adds volume on up closes and subtracts on down closes', () => {
    expect(obv([c(10, 0), c(11, 1), c(10, 2), c(10, 3)])).toEqual([0, 100, 0, 0]);
  });
});

describe('bands and trend', () => {
  it('Bollinger bands are symmetric around the SMA', () => {
    const b = bollinger([1, 3, 1, 3], 2, 2);
    expect(b.basis.at(-1)).toBe(2);
    expect(b.upper.at(-1)).toBe(4);
    expect(b.lower.at(-1)).toBe(0);
  });

  it('Supertrend sits below price in an uptrend and flips above it after a crash', () => {
    const rise = Array.from({ length: 40 }, (_, i) => c(100 + i, i));
    const crash = Array.from({ length: 10 }, (_, i) => c(100 - i * 5, 40 + i));
    const s = supertrend([...rise, ...crash], 10, 3);
    expect(s.up[39]).not.toBeNull();
    expect(s.up[39]!).toBeLessThan(139);
    expect(s.down.at(-1)).not.toBeNull();
  });
});

describe('daily levels and sessions', () => {
  it('previous day high/low/close and floor pivots come from the prior trading day only', () => {
    const day1 = [c(100, 0, { high: 110, low: 95 }), c(105, 1, { high: 106, low: 100 })];
    const day2 = [c(107, 2), c(108, 3)];
    const lv = previousDayLevels([...day1, ...day2], (t) => (t < 2 * 60_000 ? 1 : 2));
    expect(lv.pdh.slice(0, 2)).toEqual([null, null]);
    expect([lv.pdh[2], lv.pdl[2], lv.pdc[2]]).toEqual([110, 95, 105]);
    expect(lv.pp[2]).toBeCloseTo((110 + 95 + 105) / 3);
  });

  it('session boxes span the session range, including sessions across midnight', () => {
    const tz = 'America/New_York';
    const bars: StudyCandle[] = [];
    // 2026-06-01 19:00 -> 2026-06-02 03:00, one bar per 30 minutes, price rising.
    for (let k = 0; k <= 16; k++) {
      const t = localToUtcMs(20260601, 19 * 60, tz) + k * 30 * 60_000;
      bars.push({ timestamp: t, open: 100 + k, high: 101 + k, low: 99 + k, close: 100 + k, volume: 1 });
    }
    const boxes = sessionBoxes(bars, tz, [
      { label: 'Asia', start: '20:00', end: '00:00', color: '#f0f' },
      { label: 'London', start: '02:00', end: '05:00', color: '#0ff' },
    ]);
    const asia = boxes.find((b) => b.label === 'Asia')!;
    expect(asia.t0).toBe(localToUtcMs(20260601, 20 * 60, tz));
    expect(asia.t1).toBe(localToUtcMs(20260601, 23 * 60 + 30, tz));
    expect([asia.low, asia.high]).toEqual([101, 110]);
    const london = boxes.find((b) => b.label === 'London')!;
    expect(london.t0).toBe(localToUtcMs(20260602, 2 * 60, tz));
  });
});
