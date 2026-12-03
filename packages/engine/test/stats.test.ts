import { describe, expect, it } from 'vitest';
import { performanceReport, tradingDayOf } from '../src/stats.js';
import type { ClosedTrade } from '../src/trading.js';
import { localToUtcMs } from '../src/time.js';

const TZ = 'America/New_York';
const OPTS = { startingBalance: 50_000, timezone: TZ, tradingDayStart: '18:00' };
// Local New York wall-clock time -> epoch ms.
const at = (day: number, hhmm: string) => localToUtcMs(day, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), TZ);

let n = 0;
function trade(p: Partial<ClosedTrade> & { pnl: number; day: number; hhmm?: string; mins?: number }): ClosedTrade {
  const entryTime = at(p.day, p.hhmm ?? '09:35');
  return {
    id: String(++n),
    side: 'long',
    qty: 1,
    entry: 100,
    exit: 100,
    entryTime,
    exitTime: entryTime + (p.mins ?? 10) * 60_000,
    gross: p.pnl + 4,
    commission: 4,
    r: p.pnl / 500,
    exitReason: p.pnl > 0 ? 'tp' : 'sl',
    ambiguous: false,
    ...p,
  };
}

describe('performance report', () => {
  it('counts trades, win rate, profit factor and the long/short split', () => {
    const r = performanceReport(
      [
        trade({ pnl: 1000, day: 20260601 }),
        trade({ pnl: -500, day: 20260601, side: 'short' }),
        trade({ pnl: 500, day: 20260602, side: 'short' }),
        trade({ pnl: -250, day: 20260603 }),
      ],
      OPTS,
    );
    expect(r.all).toMatchObject({ trades: 4, wins: 2, losses: 2, net: 750, grossProfit: 1500, grossLoss: 750, profitFactor: 2, avgTrade: 187.5 });
    expect(r.all.winRate).toBe(0.5);
    expect(r.all.winLossRatio).toBe(750 / 375);
    expect(r.all.largestWin).toBe(1000);
    expect(r.all.largestLoss).toBe(-500);
    expect(r.long).toMatchObject({ trades: 2, net: 750 });
    expect(r.short).toMatchObject({ trades: 2, net: 0 });
    expect(r.endingBalance).toBe(50_750);
    expect(r.returnPct).toBeCloseTo(0.015);
  });

  it('measures drawdown and run-up on closed equity', () => {
    const r = performanceReport(
      [trade({ pnl: 1000, day: 20260601 }), trade({ pnl: -600, day: 20260602 }), trade({ pnl: -400, day: 20260603 }), trade({ pnl: 2000, day: 20260604 })],
      OPTS,
    );
    expect(r.maxDrawdown).toBe(1000);
    expect(r.maxDrawdownPct).toBeCloseTo(1000 / 51_000);
    expect(r.maxRunUp).toBe(2000);
    expect(r.recoveryFactor).toBe(2);
    expect(r.equity.map((p) => p.drawdown)).toEqual([0, 600, 1000, 0]);
  });

  it('streaks of wins and losses', () => {
    const pn = [100, 100, 100, -50, -50, 100, -50, -50, -50, -50];
    const r = performanceReport(
      pn.map((pnl, i) => trade({ pnl, day: 20260601, hhmm: `10:${String(i).padStart(2, '0')}`, mins: 0 })),
      OPTS,
    );
    expect(r.all.maxConsecWins).toBe(3);
    expect(r.all.maxConsecLosses).toBe(4);
  });

  it('puts a trade after 18:00 on the next trading day', () => {
    expect(tradingDayOf(at(20260601, '17:59'), TZ, 1080)).toBe(20260601);
    expect(tradingDayOf(at(20260601, '18:00'), TZ, 1080)).toBe(20260602);
    const r = performanceReport([trade({ pnl: 100, day: 20260601, hhmm: '19:00' }), trade({ pnl: 100, day: 20260602, hhmm: '09:30' })], OPTS);
    expect(r.days).toHaveLength(1);
    expect(r.days[0]).toMatchObject({ day: 20260602, trades: 2, net: 200 });
  });

  it('daily Sharpe and Sortino: mean / std × √252 over traded days', () => {
    const nets = [300, -100, 200, -200, 400];
    const r = performanceReport(
      nets.map((pnl, i) => trade({ pnl, day: 20260601 + i })),
      OPTS,
    );
    const m = 120;
    const sd = Math.sqrt(nets.reduce((s, x) => s + (x - m) ** 2, 0) / 4);
    expect(r.sharpe).toBeCloseTo((m / sd) * Math.sqrt(252));
    const dd = Math.sqrt((100 ** 2 + 200 ** 2) / 5);
    expect(r.sortino).toBeCloseTo((m / dd) * Math.sqrt(252));
    expect(r.dayWinRate).toBe(0.6);
    expect(r.bestDay!.net).toBe(400);
    expect(r.worstDay!.net).toBe(-200);
    expect(r.maxConsecWinDays).toBe(1);
  });

  it('no Sharpe with fewer than two days, and empty input is all zeros', () => {
    expect(performanceReport([trade({ pnl: 100, day: 20260601 })], OPTS).sharpe).toBeNull();
    const e = performanceReport([], OPTS);
    expect(e.all.trades).toBe(0);
    expect(e.all.winRate).toBeNull();
    expect(e.equity).toEqual([]);
    expect(e.maxDrawdown).toBe(0);
  });

  it('buckets by weekday, entry hour, exit reason and R', () => {
    // 2026-06-01 is a Monday.
    const r = performanceReport(
      [trade({ pnl: 500, day: 20260601, hhmm: '09:31' }), trade({ pnl: -500, day: 20260601, hhmm: '10:05' }), trade({ pnl: 1250, day: 20260605, hhmm: '09:45' })],
      OPTS,
    );
    expect(r.byWeekday.map((b) => [b.key, b.trades])).toEqual([
      [1, 2],
      [5, 1],
    ]);
    expect(r.byHour.map((b) => [b.key, b.trades, b.net])).toEqual([
      [9, 2, 1750],
      [10, 1, -500],
    ]);
    expect(r.byExit.find((b) => b.key === 'tp')!.trades).toBe(2);
    expect(r.rHistogram.find((b) => b.key === 1)!.trades).toBe(1);
    expect(r.rHistogram.find((b) => b.key === 2.5)!.trades).toBe(1);
    expect(r.rHistogram.find((b) => b.key === -1)!.trades).toBe(1);
  });

  it('average hold time, all / winners / losers', () => {
    const r = performanceReport([trade({ pnl: 100, day: 20260601, mins: 10 }), trade({ pnl: -100, day: 20260601, hhmm: '11:00', mins: 30 })], OPTS);
    expect(r.all.avgHoldMs).toBe(20 * 60_000);
    expect(r.all.avgHoldWinMs).toBe(10 * 60_000);
    expect(r.all.avgHoldLossMs).toBe(30 * 60_000);
  });
});
