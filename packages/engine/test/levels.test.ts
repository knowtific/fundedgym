import { describe, expect, it } from 'vitest';
import { cmeRollDates, fairValueGaps, levelAtTime, openingRange, parseSignalsCsv, rollDayMarks, signalMarks } from '../src/levels.js';
import type { StudyCandle } from '../src/studies.js';

const TZ = 'America/New_York';
const MIN = 60_000;
// 2026-06-03 09:25 New York (EDT, UTC-4) = 13:25Z.
const T0 = Date.parse('2026-06-03T13:25:00Z');
const day = () => 20260603;
const candle = (i: number, o: number, h: number, l: number, c: number, step = MIN): StudyCandle => ({ timestamp: T0 + i * step, open: o, high: h, low: l, close: c, volume: 1 });

describe('opening range', () => {
  // 1-minute candles from 09:25 to 09:49: the 09:30–09:44 range runs 100..115.
  const c = Array.from({ length: 25 }, (_, i) => {
    const inRange = i >= 5 && i < 20;
    return candle(i, 100, inRange ? 100 + (i - 5) : 99, inRange ? 100 - (i - 5) / 10 : 98, 100);
  });
  const r = openingRange(c, TZ, '09:30', 15, MIN, day);

  it('boxes the range while it forms and draws its high, low and middle after it', () => {
    expect(r.boxes).toHaveLength(1);
    expect(r.boxes[0]).toMatchObject({ t0: c[5].timestamp, t1: c[19].timestamp, high: 114, low: 98.6 });
    expect(r.lines.hi[19]).toBeNull();
    expect(r.lines.hi[20]).toBe(114);
    expect(r.lines.lo[24]).toBe(98.6);
    expect(r.lines.mid[24]).toBeCloseTo((114 + 98.6) / 2);
  });

  it('gives nothing when candles are longer than the range', () => {
    expect(openingRange(c, TZ, '09:30', 15, 30 * MIN, day).boxes).toHaveLength(0);
  });
});

describe('price at a time of day', () => {
  it('holds the 09:29 close for the rest of the day', () => {
    const c = Array.from({ length: 8 }, (_, i) => candle(i, 100 + i, 100 + i, 100 + i, 100 + i));
    const v = levelAtTime(c, TZ, '09:29', MIN, day);
    expect(v.slice(0, 5)).toEqual([null, null, null, null, null]); // 09:25..09:29 itself
    expect(v[5]).toBe(104); // from 09:30 on: the close of the 09:29 bar
    expect(v[7]).toBe(104);
  });

  it('is exact on 5-minute candles (the 09:25 candle closes at 09:30) and absent on 1-hour ones', () => {
    const c5 = [candle(0, 1, 1, 1, 7, 5 * MIN), candle(1, 7, 8, 6, 8, 5 * MIN)];
    expect(levelAtTime(c5, TZ, '09:29', 5 * MIN, day)).toEqual([null, 7]);
    const c60 = [{ ...candle(0, 1, 1, 1, 7), timestamp: Date.parse('2026-06-03T13:00:00Z') }, { ...candle(0, 1, 1, 1, 9), timestamp: Date.parse('2026-06-03T14:00:00Z') }];
    expect(levelAtTime(c60, TZ, '09:29', 60 * MIN, day)).toEqual([null, null]);
  });
});

describe('fair value gaps', () => {
  const c = [
    candle(0, 100, 101, 99, 100.5),
    candle(1, 100.5, 105, 100.5, 104.5),
    candle(2, 104.5, 106, 103, 105.5), // low 103 > candle 0 high 101: bullish gap 101–103
    candle(3, 105.5, 106, 104, 105),
    candle(4, 105, 105, 100.5, 101), // trades through 101: filled
  ];

  it('finds a bullish gap and ends it where price fills it', () => {
    const kept = fairValueGaps(c, 0, 100, true);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ low: 101, high: 103, t0: c[0].timestamp, t1: c[4].timestamp, color: '#089981' });
    expect(fairValueGaps(c, 0, 100, false)).toHaveLength(0); // filled gaps hidden
    expect(fairValueGaps(c.slice(0, 4), 0, 100, false)[0]).toMatchObject({ t1: c[3].timestamp }); // still open
  });

  it('skips gaps below the minimum size, and finds bearish ones', () => {
    expect(fairValueGaps(c, 2.5, 100, true)).toHaveLength(0);
    const bear = [candle(0, 100, 101, 99, 99.5), candle(1, 99.5, 99.5, 95, 95.5), candle(2, 95.5, 97, 94, 96)];
    expect(fairValueGaps(bear, 0, 100, true)[0]).toMatchObject({ low: 97, high: 99, color: '#f23645' });
  });
});

describe('roll days', () => {
  it('are 8 days before the third Friday of Mar / Jun / Sep / Dec', () => {
    expect(cmeRollDates(20250801, 20260701)).toEqual([
      { key: 20250911, label: 'Roll U25 → Z25' },
      { key: 20251211, label: 'Roll Z25 → H26' },
      { key: 20260312, label: 'Roll H26 → M26' },
      { key: 20260611, label: 'Roll M26 → U26' },
    ]);
  });

  it('mark the first candle of the roll day', () => {
    const c = [20251209, 20251210, 20251211, 20251212].map((k, i) => ({ ...candle(i, 1, 1, 1, 1), timestamp: k }));
    const marks = rollDayMarks(c, (t) => t);
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ t0: 20251211, vline: true, label: 'Roll Z25 → H26' });
  });
});

describe('imported signals', () => {
  const csv = [
    'trade_id,session_date,direction,signal_time,entry_time,entry_price,stop_loss,take_profit,status,skip_reason',
    '1,2026-06-03,Long,2026-06-03 09:31:00-04:00,2026-06-03 09:32:00-04:00,21000.25,20990.25,21017.75,closed,',
    '2,2026-06-03,Short,2026-06-03 09:41:00-04:00,,,,,skipped,signal_formed_during_open_trade',
    '3,2026-06-03,Long,2026-06-03 09:45:00,,,,,closed,', // no timezone: refused
  ].join('\n');

  it('reads a backtester trades CSV and refuses times without a timezone', () => {
    const { signals, skippedRows } = parseSignalsCsv(csv);
    expect(skippedRows).toBe(1);
    expect(signals).toEqual([
      { t: Date.parse('2026-06-03T13:31:00Z'), side: 'long', price: 21000.25, sl: 20990.25, tp: 21017.75, label: '', skipped: false },
      { t: Date.parse('2026-06-03T13:41:00Z'), side: 'short', price: null, sl: null, tp: null, label: 'signal_formed_during_open_trade', skipped: true },
    ]);
  });

  it('shows a signal only once the replay clock has reached it, on the candle it falls in', () => {
    const { signals } = parseSignalsCsv(csv);
    const c5 = Array.from({ length: 6 }, (_, i) => candle(i, 100, 110, 90, 100, 5 * MIN)); // 09:25..09:50
    expect(signalMarks(c5, signals, Date.parse('2026-06-03T13:30:00Z'), true)).toHaveLength(0);
    const at = signalMarks(c5, signals, Date.parse('2026-06-03T13:31:00Z'), true);
    expect(at).toEqual([{ t: c5[1].timestamp, price: 21000.25, side: 'long', text: 'L', hollow: false }]);
    const all = signalMarks(c5, signals, null, true);
    expect(all[1]).toMatchObject({ t: c5[3].timestamp, price: 110, side: 'short', hollow: true }); // no price: above the candle
    expect(signalMarks(c5, signals, null, false)).toHaveLength(1);
    expect(signalMarks(c5, signals, null, true, true)[0]).toMatchObject({ price: 90 }); // at the candle's low, not 21000.25
  });
});
