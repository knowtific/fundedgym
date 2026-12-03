/**
 * Synthetic DEMO bars so a fresh install works with no market data.
 *
 * The prices are MADE UP: a seeded random process, labelled as such everywhere it appears. It
 * is shaped to behave like an index future, using only aggregate statistics measured on NQ
 * 1-minute bars from 2022 to 2025 (1,030 trading days). No real bar, price or date is in
 * here, only averages and distributions:
 *
 * - how much price moves, and how much trades, in each 15 minutes of the 23-hour day
 *   (the 08:30 news spike, the 09:30 open, the lunch lull, the 16:00 close, quiet nights);
 * - day-to-day volatility that clusters (a quiet day tends to follow a quiet day);
 * - fat tails and short bursts of activity inside the day;
 * - a gap at every 18:00 reopen, larger after the weekend;
 * - bar shape (range and wicks) and volume that rises with the size of the move.
 *
 * Globex hours: Sunday 18:00 to Friday 17:00 New York, halted 17:00-18:00 each day.
 */
import { RawBar } from './csv.js';
import { localTime } from './time.js';

export interface SyntheticOptions {
  /** First UTC day to generate, "YYYY-MM-DD". */
  start: string;
  days: number;
  startPrice: number;
  tickSize: number;
  timezone: string;
  seed?: number;
  /** Average drift per year as a fraction (0.12 = +12%). Default 0.12. */
  annualDrift?: number;
}

/** The DEMO data a fresh install gets: 52 full weeks, Sunday 1 June 2025 to Friday 29 May 2026. */
export const DEMO_RANGE = { start: '2025-06-01', days: 364, startPrice: 19_400, seed: 27 };

/**
 * RMS of 1-minute log returns in basis points, per 15 minutes of the trading day starting at
 * 18:00 New York (92 buckets). Measured on NQ 2022-2025.
 */
const SIGMA_BPS = [
  3.79, 2.39, 2.12, 1.82, 2.83, 2, 1.99, 2.03, 3.97, 2.33, 2.32, 2.14, 2.13, 2.12, 2.24, 2.03, 2.01, 1.85, 1.9, 1.63,
  1.71, 1.64, 1.64, 1.45, 1.74, 1.63, 1.66, 1.47, 1.98, 1.82, 2, 2, 2.67, 2.38, 2.23, 2.24, 4, 3.25, 3.05, 2.79, 3.41,
  2.96, 2.76, 2.47, 2.52, 2.4, 2.38, 2.36, 2.72, 2.73, 2.52, 2.57, 3.13, 2.64, 2.78, 2.69, 2.95, 3.52, 8.74, 3.69, 3.6,
  3.42, 9.42, 7.66, 8.22, 7.14, 6.43, 5.92, 5.89, 5.38, 5.19, 4.79, 4.87, 4.59, 4.51, 4.3, 4.95, 5.24, 4.78, 4.38, 5.76,
  4.69, 5.63, 4.92, 5.17, 4.83, 4.99, 6.14, 4.95, 3.33, 2.65, 1.91,
];
/** Mean volume per minute in each bucket, relative to the day's average minute. Same source. */
const VOLUME_SHARE = [
  0.3, 0.19, 0.16, 0.14, 0.18, 0.16, 0.16, 0.17, 0.25, 0.22, 0.21, 0.19, 0.2, 0.19, 0.2, 0.18, 0.17, 0.16, 0.15, 0.13,
  0.14, 0.12, 0.13, 0.11, 0.13, 0.12, 0.13, 0.11, 0.16, 0.14, 0.16, 0.16, 0.26, 0.22, 0.21, 0.21, 0.47, 0.39, 0.37,
  0.32, 0.46, 0.36, 0.33, 0.29, 0.3, 0.28, 0.27, 0.27, 0.31, 0.28, 0.3, 0.3, 0.41, 0.36, 0.4, 0.39, 0.53, 0.57, 1.31,
  0.9, 0.92, 1.12, 6.43, 4.58, 4.53, 3.69, 3.47, 3.11, 2.91, 2.56, 2.5, 2.29, 2.16, 1.98, 1.91, 1.87, 2.04, 1.88, 1.92,
  1.81, 2.18, 1.93, 2.1, 2, 2.19, 2.06, 2.31, 4.7, 1.9, 0.42, 0.29, 0.25,
];
/** Daily volatility multiplier: log-normal, AR(1). Measured: log mean -0.24, sd 0.45, lag-1 0.84. */
const DAY_VOL = { logMean: -0.24, logSd: 0.45, phi: 0.84 };
/** Std of the gap at the 18:00 reopen, in bps: weekdays and after the weekend. */
const GAP_BPS = { daily: 12.25, sunday: 39.63 };
/** Average volume of a minute across the whole day, in contracts (NQ-like). */
const MEAN_MINUTE_VOLUME = 500;

/** mulberry32: a small, well-mixed seeded generator (the old LCG had weak low bits). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isOpen(weekday: number, minuteOfDay: number): boolean {
  return (
    (weekday === 0 && minuteOfDay >= 1080) || // Sunday from 18:00
    (weekday >= 1 && weekday <= 4 && (minuteOfDay < 1020 || minuteOfDay >= 1080)) || // Mon-Thu, halt 17-18
    (weekday === 5 && minuteOfDay < 1020) // Friday until 17:00
  );
}

export function generateSynthetic(opts: SyntheticOptions): RawBar[] {
  const rand = rng(opts.seed ?? 7);
  const gauss = () => {
    const u = Math.max(rand(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  // Fat tails: a minute is occasionally ~3x as active as usual (a variance mixture with unit
  // variance and kurtosis ~12; with the volatility clustering the minutes reach the ~17 measured).
  const scale = () => (rand() < 0.025 ? 3.4 : 0.854);
  const shock = () => gauss() * scale();
  const tick = opts.tickSize;
  const snap = (p: number) => Math.round(p / tick) * tick;
  // Drift per minute of trading (about 345 trading days of 1,380 minutes a year).
  const driftPerMin = Math.log(1 + (opts.annualDrift ?? 0.12)) / (252 * 1380);

  const bars: RawBar[] = [];
  let price = opts.startPrice; // the continuous (unsnapped) price
  let dayLogVol = DAY_VOL.logMean;
  let burst = 0; // short-lived intraday activity, log scale, half-life ~15 minutes
  let wasOpen = false;
  const start = Date.parse(`${opts.start}T00:00:00Z`);
  const end = start + opts.days * 86_400_000;

  for (let t = start; t < end; t += 60_000) {
    const lt = localTime(t, opts.timezone);
    const m = lt.minuteOfDay;
    if (!isOpen(lt.weekday, m)) {
      wasOpen = false;
      continue;
    }
    const tdm = (m - 1080 + 1440) % 1440; // minutes since 18:00
    if (!wasOpen) {
      // Every reopen (18:00, after the daily halt or the weekend) starts a trading day:
      // a new day volatility, and a gap from the last close.
      const innov = DAY_VOL.logSd * Math.sqrt(1 - DAY_VOL.phi ** 2);
      dayLogVol = DAY_VOL.logMean + DAY_VOL.phi * (dayLogVol - DAY_VOL.logMean) + innov * gauss();
      if (bars.length) {
        const gapBps = lt.weekday === 0 ? GAP_BPS.sunday : GAP_BPS.daily;
        price *= Math.exp((gapBps / 1e4) * shock());
      }
      wasOpen = true;
    }
    const bucket = Math.min(SIGMA_BPS.length - 1, Math.floor(tdm / 15));
    burst = 0.955 * burst + 0.09 * gauss();
    const sigma = (SIGMA_BPS[bucket] / 1e4) * Math.exp(dayLogVol) * Math.exp(burst - 0.06);

    // The minute's path in 6 steps: open, extremes and close all come from the same moves. Trades
    // also print around that path (the bid-ask bounce), which gives real bars their wicks.
    const o = snap(price); // the last close, or the gapped price after a reopen
    const k6 = scale() / Math.sqrt(6);
    const bounce = 0.2 * sigma * price;
    let p = price;
    let hi = Math.max(o, p);
    let lo = Math.min(o, p);
    for (let k = 0; k < 6; k++) {
      p *= Math.exp(driftPerMin / 6 + sigma * k6 * gauss());
      hi = Math.max(hi, p + bounce * Math.abs(gauss()));
      lo = Math.min(lo, p - bounce * Math.abs(gauss()));
    }
    const c = snap(p);
    const zMinute = Math.abs(Math.log(p / price)) / sigma;
    const bar = {
      t,
      o,
      h: Math.max(snap(hi), o, c),
      l: Math.min(snap(lo), o, c),
      c,
      // Volume follows the time of day, the day's activity and the size of this minute's move.
      v: Math.max(
        1,
        Math.round(
          MEAN_MINUTE_VOLUME *
            VOLUME_SHARE[bucket] *
            Math.exp(0.8 * (dayLogVol - DAY_VOL.logMean) + 0.6 * burst) *
            (0.6 + 0.4 * zMinute) *
            Math.exp(0.35 * gauss() - 0.06),
        ),
      ),
    };
    bars.push(bar);
    price = p;
  }
  return bars;
}
