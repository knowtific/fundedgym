import { describe, expect, it } from 'vitest';
import {
  aggregateRange,
  buildSeries,
  decodeMonth,
  decodeToRaw,
  detectLayout,
  encodeMonth,
  findNextSessionOpen,
  findSessionOpenOnOrAfter,
  DEMO_RANGE,
  generateSynthetic,
  localTime,
  localToUtcMs,
  mergeBars,
  parseLine,
  parseTimestamp,
  contractWeight,
  PRESETS,
  pricePrecision,
  SYMBOL_GROUPS,
  validateSpec,
  RawBar,
  sessionVwap,
  startOfCandlesBack,
} from '../src/index.js';

const NQ = PRESETS.NQ;
const TZ = 'America/New_York';

/** Bars every minute between two New York wall-clock times on one date. */
function nyBars(dateKey: number, fromMin: number, toMin: number, price = 100): RawBar[] {
  const out: RawBar[] = [];
  for (let m = fromMin; m <= toMin; m++) {
    const t = localToUtcMs(dateKey, m, TZ);
    out.push({ t, o: price, h: price + 1, l: price - 1, c: price + 0.25, v: 10 });
    price += 0.25;
  }
  return out;
}

function series(bars: RawBar[]) {
  const sorted = [...bars].sort((a, b) => a.t - b.t);
  return buildSeries(decodeMonth(encodeMonth('NQ', '2026-06', 0.25, sorted)), NQ);
}

describe('timestamps', () => {
  it('parses ISO with offset, Z, and epoch units', () => {
    const want = Date.parse('2026-06-01T13:30:00Z');
    expect(parseTimestamp('2026-06-01T13:30:00Z')).toBe(want);
    expect(parseTimestamp('2026-06-01 09:30:00-04:00')).toBe(want);
    expect(parseTimestamp('2026-06-01T09:30:00-0400')).toBe(want);
    expect(parseTimestamp('2026-06-01T13:30:00.000000000Z')).toBe(want);
    expect(parseTimestamp(String(want / 1000))).toBe(want);
    expect(parseTimestamp(String(want))).toBe(want);
    expect(parseTimestamp(`${want}000000`)).toBe(want);
  });

  it('refuses a timestamp without a timezone instead of guessing', () => {
    expect(() => parseTimestamp('2026-06-01 09:30:00')).toThrow(/no timezone/);
  });

  it('converts New York wall-clock time both ways across DST', () => {
    // 09:30 NY is 13:30Z in summer and 14:30Z in winter.
    expect(localToUtcMs(20260601, 570, TZ)).toBe(Date.parse('2026-06-01T13:30:00Z'));
    expect(localToUtcMs(20260112, 570, TZ)).toBe(Date.parse('2026-01-12T14:30:00Z'));
    const lt = localTime(Date.parse('2026-01-12T14:30:00Z'), TZ);
    expect(lt).toEqual({ dateKey: 20260112, minuteOfDay: 570, weekday: 1 });
  });
});

describe('CSV layouts', () => {
  it('reads the FundedGym example format', () => {
    const layout = detectLayout('timestamp,open,high,low,close,volume');
    const bar = parseLine('2026-06-01T13:30:00Z,21450.25,21458.00,21447.50,21455.75,1834', layout);
    expect(bar).toEqual({ t: Date.parse('2026-06-01T13:30:00Z'), o: 21450.25, h: 21458, l: 21447.5, c: 21455.75, v: 1834 });
  });

  it('reads the export format used by this project (Datetime + RealVolume)', () => {
    const layout = detectLayout('Datetime,Open,High,Low,Close,TickVolume,Spread,RealVolume');
    const bar = parseLine('2021-08-03 00:00:00-04:00,14965.75,14965.75,14963.5,14964.0,48,0,48', layout)!;
    expect(bar.t).toBe(Date.parse('2021-08-03T04:00:00Z'));
    expect(bar.c).toBe(14964);
    expect(bar.v).toBe(48);
  });

  it('reads Databento ohlcv-1m with fixed-point prices', () => {
    const layout = detectLayout('ts_event,rtype,publisher_id,instrument_id,open,high,low,close,volume,symbol');
    const bar = parseLine('1780320600000000000,33,1,42,21450250000000,21458000000000,21447500000000,21455750000000,1834,NQM6', layout)!;
    expect(bar.o).toBeCloseTo(21450.25, 9);
    expect(bar.l).toBeCloseTo(21447.5, 9);
    expect(bar.t).toBe(1780320600000);
  });

  it('rejects an unknown header with a helpful message', () => {
    expect(() => detectLayout('foo,bar,baz')).toThrow(/timestamp,open,high,low,close,volume/);
  });
});

describe('month chunks', () => {
  it('round-trips bars exactly on the tick grid', () => {
    const bars = nyBars(20260601, 570, 600);
    const back = decodeToRaw(encodeMonth('NQ', '2026-06', 0.25, bars));
    expect(back).toEqual(bars);
  });

  it('merges overlapping imports, newest wins, sorted', () => {
    const a = nyBars(20260601, 570, 575, 100);
    const b = nyBars(20260601, 573, 580, 200);
    const merged = mergeBars(a, b);
    expect(merged).toHaveLength(11);
    expect(merged[3].o).toBe(200);
    expect(merged.every((x, i) => i === 0 || x.t > merged[i - 1].t)).toBe(true);
  });
});

describe('sessions', () => {
  // Fri 2026-06-05 and Mon 2026-06-08, Globex-style hours around the NY open.
  const s = series([...nyBars(20260605, 540, 660), ...nyBars(20260608, 540, 660)]);

  it('finds the NY open on a date', () => {
    const i = findSessionOpenOnOrAfter(s, 20260605, '09:30');
    expect(s.dateKey[i]).toBe(20260605);
    expect(s.minuteOfDay[i]).toBe(570);
  });

  it('a weekend date lands on the next trading day', () => {
    const i = findSessionOpenOnOrAfter(s, 20260606, '09:30');
    expect(s.dateKey[i]).toBe(20260608);
    expect(s.minuteOfDay[i]).toBe(570);
  });

  it('next session from before the open is today; from after it is the next day', () => {
    const before = findSessionOpenOnOrAfter(s, 20260605, '09:00');
    const today = findNextSessionOpen(s, before, '09:30');
    expect([s.dateKey[today], s.minuteOfDay[today]]).toEqual([20260605, 570]);
    const next = findNextSessionOpen(s, today, '09:30');
    expect([s.dateKey[next], s.minuteOfDay[next]]).toEqual([20260608, 570]);
    expect(findNextSessionOpen(s, next, '09:30')).toBe(-1);
  });

  it("Sunday's 18:00 reopen is not mistaken for a 09:30 open", () => {
    // Fri 09:00-11:00, Sun 18:00-23:59, Mon 00:00-11:00 (real Globex week shape).
    const g = series([
      ...nyBars(20260605, 540, 660),
      ...nyBars(20260607, 1080, 1439),
      ...nyBars(20260608, 0, 660),
    ]);
    const fri = findSessionOpenOnOrAfter(g, 20260605, '09:30');
    const next = findNextSessionOpen(g, fri, '09:30');
    expect([g.dateKey[next], g.minuteOfDay[next]]).toEqual([20260608, 570]);
    // …while the Globex template does stop at Sunday 18:00.
    const globex = findNextSessionOpen(g, fri, '18:00');
    expect([g.dateKey[globex], g.minuteOfDay[globex]]).toEqual([20260607, 1080]);
  });
});

describe('aggregation', () => {
  const s = series(nyBars(20260601, 570, 589));

  it('builds 5-minute candles and a partial last candle', () => {
    const candles = aggregateRange(s, 0, 7, '5m'); // 09:30..09:37
    expect(candles).toHaveLength(2);
    expect(candles[0].timestamp).toBe(localToUtcMs(20260601, 570, TZ));
    expect(candles[0].open).toBe(s.o[0]);
    expect(candles[0].close).toBe(s.c[4]);
    expect(candles[0].volume).toBe(50);
    expect(candles[1].close).toBe(s.c[7]); // forming candle stops at the replay clock
  });

  it('counts candles back to bound the history sent to the chart', () => {
    const from = startOfCandlesBack(s, 19, '5m', 2);
    expect(s.minuteOfDay[from]).toBe(580);
  });

  it('daily candles roll at 18:00 New York', () => {
    const d = series([...nyBars(20260601, 1000, 1019), ...nyBars(20260601, 1080, 1090)]);
    const days = aggregateRange(d, 0, d.length - 1, 'D');
    expect(days).toHaveLength(2);
    expect(new Date(days[1].timestamp).toISOString().slice(0, 10)).toBe('2026-06-02');
  });

  it('weekly candles run Sunday evening to Friday, dated on the Monday', () => {
    // Friday 2026-06-05, then Sunday 2026-06-07 18:00 (trading day Monday 06-08) and Monday morning.
    const w = series([...nyBars(20260605, 600, 609), ...nyBars(20260607, 1080, 1089), ...nyBars(20260608, 600, 609)]);
    const weeks = aggregateRange(w, 0, w.length - 1, 'W');
    expect(weeks).toHaveLength(2);
    expect(new Date(weeks[0].timestamp).toISOString().slice(0, 10)).toBe('2026-06-01');
    expect(new Date(weeks[1].timestamp).toISOString().slice(0, 10)).toBe('2026-06-08');
    expect(weeks[1].open).toBe(w.o[10]); // the Sunday evening bar opens the week
    expect(weeks[1].close).toBe(w.c[w.length - 1]);
  });
});

describe('indicators', () => {
  it('session VWAP resets on a new trading day', () => {
    const candles = [
      { timestamp: 1, high: 10, low: 10, close: 10, volume: 1 },
      { timestamp: 2, high: 20, low: 20, close: 20, volume: 1 },
      { timestamp: 3, high: 30, low: 30, close: 30, volume: 1 },
    ];
    const vwap = sessionVwap(candles, (ts) => (ts < 3 ? 1 : 2));
    expect(vwap).toEqual([10, 15, 30]);
  });
});

describe('synthetic demo data', () => {
  it('only trades Globex hours and stays on the tick grid', () => {
    const bars = generateSynthetic({ start: '2026-06-01', days: 7, startPrice: 20000, tickSize: 0.25, timezone: TZ });
    expect(bars.length).toBeGreaterThan(5 * 1300);
    for (const b of bars) {
      const lt = localTime(b.t, TZ);
      expect(lt.weekday).not.toBe(6); // no Saturday bars
      expect(lt.minuteOfDay >= 1020 && lt.minuteOfDay < 1080).toBe(false); // 17:00-18:00 halt
      expect(Number.isInteger(b.o / 0.25) && Number.isInteger(b.c / 0.25)).toBe(true);
      expect(b.h >= Math.max(b.o, b.c) && b.l <= Math.min(b.o, b.c)).toBe(true);
    }
  });

  it('the DEMO year is always the same 52 weeks, busy at the open and quiet at night', () => {
    const opts = { ...DEMO_RANGE, tickSize: 0.25, timezone: TZ };
    const bars = generateSynthetic(opts);
    expect(generateSynthetic({ ...opts, days: 7 }).slice(0, 50)).toEqual(bars.slice(0, 50)); // seeded
    expect(bars.length).toBe(52 * 5 * 1380);
    const first = localTime(bars[0].t, TZ);
    const last = localTime(bars.at(-1)!.t, TZ);
    expect([first.dateKey, first.minuteOfDay]).toEqual([20250601, 1080]); // Sunday 18:00
    expect([last.dateKey, last.minuteOfDay]).toEqual([20260529, 1019]); // Friday 16:59
    // Average range and volume of a minute: the 09:30-09:45 open vs 02:00-03:00 overnight.
    const avg = (from: number, to: number) => {
      const sel = bars.filter((b) => { const m = localTime(b.t, TZ).minuteOfDay; return m >= from && m < to; });
      return { range: sel.reduce((a, b) => a + b.h - b.l, 0) / sel.length, vol: sel.reduce((a, b) => a + b.v, 0) / sel.length };
    };
    const open = avg(570, 585);
    const night = avg(120, 180);
    expect(open.range / night.range).toBeGreaterThan(2.5);
    expect(open.vol / night.vol).toBeGreaterThan(10);
  });
});

describe('futures presets', () => {
  it('every CME future is a valid spec, grouped, micros weighted 1/10', () => {
    const all = Object.values(PRESETS);
    expect(all.length).toBeGreaterThan(50);
    for (const p of all) {
      expect(() => validateSpec(p)).not.toThrow();
      expect(SYMBOL_GROUPS).toContain(p.group);
      expect(contractWeight(p)).toBe(/^Micro /.test(p.name) ? 0.1 : 1);
    }
    for (const s of ['ES', 'MES', 'NQ', 'MNQ', 'YM', 'RTY', 'CL', 'MCL', 'NG', 'GC', 'MGC', 'SI', 'HG', '6E', 'ZN', 'ZB', 'ZC', 'ZS', 'LE', 'BTC', 'MBT']) expect(PRESETS[s]).toBeDefined();
    expect([PRESETS.CL.tickSize * PRESETS.CL.pointValue, PRESETS.GC.tickSize * PRESETS.GC.pointValue, PRESETS.ZN.tickSize * PRESETS.ZN.pointValue]).toEqual([10, 10, 15.625]);
    expect(contractWeight({ symbol: 'MNQ' })).toBe(0.1); // an old symbol.json without the field
  });
  it('prints prices with the decimals of the tick, including tiny ones', () => {
    expect([0.25, 1, 5, 0.01, 0.0001, 0.00390625, 0.0000005].map(pricePrecision)).toEqual([2, 0, 0, 2, 4, 8, 7]);
  });
});
