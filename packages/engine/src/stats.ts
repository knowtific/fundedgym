/**
 * Performance report for a list of closed trades: the numbers a trader reads after a session
 * (TradingView's Strategy Tester and Tradezella's reports are the reference).
 *
 * Conventions, chosen to be honest about what a replay knows:
 * - Equity and drawdown are on CLOSED trades (the replay does not keep a per-bar equity history
 *   for the report). Open P&L is shown separately by the UI.
 * - A trade belongs to the trading day of its EXIT, in the exchange's timezone, with the
 *   symbol's day roll (18:00 for CME: a 19:00 exit counts towards the next day).
 * - Sharpe and Sortino are on DAILY P&L over the days with at least one closed trade, scaled by
 *   √252, risk-free rate 0. Days without trades are left out, which flatters a trader who trades
 *   rarely; the UI says so.
 */
import type { ClosedTrade, FillReason, PositionSide } from './trading.js';
import { addDays, localTime, parseHhMm } from './time.js';

export interface SideStats {
  trades: number;
  wins: number;
  losses: number;
  /** Trades that closed at exactly $0 net. Counted as losses in the win rate. */
  breakeven: number;
  winRate: number | null;
  net: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  /** Average net per trade (expectancy in dollars). */
  avgTrade: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  /** avgWin / avgLoss. */
  winLossRatio: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  /** Average R over trades that had a stop at entry. */
  avgR: number | null;
  totalR: number;
  /** Trades with an R (a stop at entry). */
  rTrades: number;
  maxConsecWins: number;
  maxConsecLosses: number;
  avgHoldMs: number | null;
  avgHoldWinMs: number | null;
  avgHoldLossMs: number | null;
  commissions: number;
  /** Contracts traded (sum of quantities). */
  contracts: number;
  largestQty: number;
  /** Stop and target inside one bar (stop assumed first). */
  ambiguous: number;
}

export interface EquityPoint {
  t: number;
  /** Closed equity after this trade. */
  equity: number;
  /** Distance below the running peak, ≥ 0. */
  drawdown: number;
  tradeId: string;
}

export interface DayStat {
  /** Trading day, yyyymmdd. */
  day: number;
  trades: number;
  wins: number;
  net: number;
  /** Cumulative net after the day. */
  cum: number;
}

export interface Bucket {
  key: number | string;
  trades: number;
  wins: number;
  net: number;
}

export interface PerformanceReport {
  all: SideStats;
  long: SideStats;
  short: SideStats;
  startingBalance: number;
  endingBalance: number;
  returnPct: number;
  equity: EquityPoint[];
  maxDrawdown: number;
  /** Max drawdown as a fraction of the peak closed equity it fell from. */
  maxDrawdownPct: number;
  maxDrawdownAt: number | null;
  /** Largest rise from a closed-equity trough. */
  maxRunUp: number;
  /** Net / max drawdown. */
  recoveryFactor: number | null;
  sharpe: number | null;
  sortino: number | null;
  days: DayStat[];
  winningDays: number;
  losingDays: number;
  dayWinRate: number | null;
  bestDay: DayStat | null;
  worstDay: DayStat | null;
  avgDay: number | null;
  dayStdDev: number | null;
  maxConsecWinDays: number;
  maxConsecLossDays: number;
  firstTrade: number | null;
  lastTrade: number | null;
  /** By weekday of the trading day, 0 = Sunday … 6 = Saturday. */
  byWeekday: Bucket[];
  /** By local hour of ENTRY, 0–23 (only hours with trades). */
  byHour: Bucket[];
  byExit: Bucket[];
  /** R histogram, to the nearest 0.5R from ≤ −3 to ≥ +5 (key = bucket centre). */
  rHistogram: Bucket[];
}

export interface ReportOptions {
  startingBalance: number;
  timezone: string;
  /** "HH:MM" the trading day starts (18:00 for CME futures), or "00:00". */
  tradingDayStart: string;
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function sideStats(trades: ClosedTrade[]): SideStats {
  let gp = 0;
  let gl = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let commissions = 0;
  let rSum = 0;
  let rN = 0;
  let amb = 0;
  let contracts = 0;
  let largestQty = 0;
  let largestWin: number | null = null;
  let largestLoss: number | null = null;
  let run = 0;
  let maxW = 0;
  let maxL = 0;
  let hold = 0;
  let holdW = 0;
  let holdL = 0;
  for (const t of trades) {
    const h = Math.max(0, t.exitTime - t.entryTime);
    hold += h;
    if (t.pnl > 0) {
      gp += t.pnl;
      wins++;
      holdW += h;
      largestWin = Math.max(largestWin ?? -Infinity, t.pnl);
      run = run > 0 ? run + 1 : 1;
      maxW = Math.max(maxW, run);
    } else {
      gl += -t.pnl;
      losses++;
      holdL += h;
      if (t.pnl === 0) breakeven++;
      else largestLoss = Math.min(largestLoss ?? Infinity, t.pnl);
      run = run < 0 ? run - 1 : -1;
      maxL = Math.max(maxL, -run);
    }
    commissions += t.commission;
    contracts += t.qty;
    largestQty = Math.max(largestQty, t.qty);
    if (t.r !== null) {
      rSum += t.r;
      rN++;
    }
    if (t.ambiguous) amb++;
  }
  const n = trades.length;
  const avgWin = wins ? gp / wins : null;
  const avgLoss = losses ? gl / losses : null;
  return {
    trades: n,
    wins,
    losses,
    breakeven,
    winRate: n ? wins / n : null,
    net: gp - gl,
    grossProfit: gp,
    grossLoss: gl,
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
    avgTrade: n ? (gp - gl) / n : null,
    avgWin,
    avgLoss,
    winLossRatio: avgWin !== null && avgLoss ? avgWin / avgLoss : null,
    largestWin,
    largestLoss,
    avgR: rN ? rSum / rN : null,
    totalR: rSum,
    rTrades: rN,
    maxConsecWins: maxW,
    maxConsecLosses: maxL,
    avgHoldMs: n ? hold / n : null,
    avgHoldWinMs: wins ? holdW / wins : null,
    avgHoldLossMs: losses ? holdL / losses : null,
    commissions,
    contracts,
    largestQty,
    ambiguous: amb,
  };
}

function bucketize<K extends number | string>(trades: ClosedTrade[], keyOf: (t: ClosedTrade) => K): Map<K, Bucket> {
  const m = new Map<K, Bucket>();
  for (const t of trades) {
    const k = keyOf(t);
    let b = m.get(k);
    if (!b) m.set(k, (b = { key: k, trades: 0, wins: 0, net: 0 }));
    b.trades++;
    if (t.pnl > 0) b.wins++;
    b.net += t.pnl;
  }
  return m;
}

/** Trading day (yyyymmdd) of a moment, with the symbol's day roll. */
export function tradingDayOf(ms: number, timezone: string, rolloverMinute: number): number {
  const lt = localTime(ms, timezone);
  return rolloverMinute > 0 && lt.minuteOfDay >= rolloverMinute ? addDays(lt.dateKey, 1) : lt.dateKey;
}

/** Weekday of a yyyymmdd key, 0 = Sunday. */
export function weekdayOfKey(day: number): number {
  return new Date(Date.UTC(Math.floor(day / 10_000), Math.floor((day % 10_000) / 100) - 1, day % 100)).getUTCDay();
}

export function performanceReport(input: readonly ClosedTrade[], o: ReportOptions): PerformanceReport {
  const trades = [...input].sort((a, b) => a.exitTime - b.exitTime);
  const rollover = parseHhMm(o.tradingDayStart);
  const dayOf = (t: ClosedTrade) => tradingDayOf(t.exitTime, o.timezone, rollover);

  // Closed-trade equity curve.
  const equity: EquityPoint[] = [];
  let eq = o.startingBalance;
  let peak = eq;
  let trough = eq;
  let maxDd = 0;
  let maxDdPct = 0;
  let maxDdAt: number | null = null;
  let runUp = 0;
  for (const t of trades) {
    eq += t.pnl;
    if (eq > peak) peak = eq;
    trough = Math.min(trough, eq);
    runUp = Math.max(runUp, eq - trough);
    const dd = peak - eq;
    if (dd > maxDd) {
      maxDd = dd;
      maxDdAt = t.exitTime;
    }
    if (peak > 0) maxDdPct = Math.max(maxDdPct, dd / peak);
    equity.push({ t: t.exitTime, equity: eq, drawdown: dd, tradeId: t.id });
  }

  // Days.
  const dayMap = bucketize(trades, dayOf);
  const days: DayStat[] = [];
  let cum = 0;
  for (const b of [...dayMap.values()].sort((a, b) => (a.key as number) - (b.key as number))) {
    cum += b.net;
    days.push({ day: b.key as number, trades: b.trades, wins: b.wins, net: b.net, cum });
  }
  const nets = days.map((d) => d.net);
  let winningDays = 0;
  let losingDays = 0;
  let run = 0;
  let maxWD = 0;
  let maxLD = 0;
  for (const d of days) {
    if (d.net > 0) {
      winningDays++;
      run = run > 0 ? run + 1 : 1;
      maxWD = Math.max(maxWD, run);
    } else if (d.net < 0) {
      losingDays++;
      run = run < 0 ? run - 1 : -1;
      maxLD = Math.max(maxLD, -run);
    } else run = 0;
  }
  let sharpe: number | null = null;
  let sortino: number | null = null;
  let dayStd: number | null = null;
  if (nets.length >= 2) {
    const m = mean(nets);
    dayStd = Math.sqrt(nets.reduce((s, x) => s + (x - m) ** 2, 0) / (nets.length - 1));
    sharpe = dayStd > 0 ? (m / dayStd) * Math.sqrt(252) : null;
    const down = Math.sqrt(nets.reduce((s, x) => s + Math.min(0, x) ** 2, 0) / nets.length);
    sortino = down > 0 ? (m / down) * Math.sqrt(252) : null;
  }
  const best = days.length ? days.reduce((a, b) => (b.net > a.net ? b : a)) : null;
  const worst = days.length ? days.reduce((a, b) => (b.net < a.net ? b : a)) : null;

  const all = sideStats(trades);
  const weekday = bucketize(trades, (t) => weekdayOfKey(dayOf(t)));
  const hour = bucketize(trades, (t) => Math.floor(localTime(t.entryTime, o.timezone).minuteOfDay / 60));
  const exit = bucketize(trades, (t): FillReason | string => t.exitReason);
  const rh = bucketize(
    trades.filter((t) => t.r !== null),
    // Nearest 0.5R, so a −1.02R stop-out sits on −1 and a 1.57R target on 1.5.
    (t) => Math.max(-3, Math.min(5, Math.round(t.r! * 2) / 2)),
  );
  const rHistogram: Bucket[] = [];
  for (let k = -3; k <= 5; k += 0.5) rHistogram.push(rh.get(k) ?? { key: k, trades: 0, wins: 0, net: 0 });

  const side = (s: PositionSide) => sideStats(trades.filter((t) => t.side === s));
  return {
    all,
    long: side('long'),
    short: side('short'),
    startingBalance: o.startingBalance,
    endingBalance: eq,
    returnPct: o.startingBalance > 0 ? all.net / o.startingBalance : 0,
    equity,
    maxDrawdown: maxDd,
    maxDrawdownPct: maxDdPct,
    maxDrawdownAt: maxDdAt,
    maxRunUp: runUp,
    recoveryFactor: maxDd > 0 ? all.net / maxDd : null,
    sharpe,
    sortino,
    days,
    winningDays,
    losingDays,
    dayWinRate: days.length ? winningDays / days.length : null,
    bestDay: best,
    worstDay: worst,
    avgDay: days.length ? mean(nets) : null,
    dayStdDev: dayStd,
    maxConsecWinDays: maxWD,
    maxConsecLossDays: maxLD,
    firstTrade: trades.length ? Math.min(...trades.map((t) => t.entryTime)) : null,
    lastTrade: trades.length ? trades[trades.length - 1].exitTime : null,
    byWeekday: [...weekday.values()].sort((a, b) => (a.key as number) - (b.key as number)),
    byHour: [...hour.values()].sort((a, b) => (a.key as number) - (b.key as number)),
    byExit: [...exit.values()].sort((a, b) => b.trades - a.trades),
    rHistogram,
  };
}
