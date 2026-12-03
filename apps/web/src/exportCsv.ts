/**
 * CSV exports: closed trades, and the results report (metrics + every trading day).
 * Plain RFC 4180 CSV with a header row; times as ISO UTC plus the exchange-local time.
 */
import type { ClosedTrade, PerformanceReport, SideStats } from '@fundedgym/engine';
import type { JournalEntry } from './api';

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6)) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

/** "2026-06-03 09:31" in the exchange's timezone. */
function local(ms: number, tz: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Journal key of a trade: stable across rebuilds (unlike its index). */
export const tradeKey = (t: Pick<ClosedTrade, 'entryTime' | 'exitTime' | 'side' | 'qty'>) => `${t.entryTime}-${t.exitTime}-${t.side}-${t.qty}`;

export function tradesCsv(trades: ClosedTrade[], tz: string, journal: Record<string, JournalEntry> = {}): string {
  const head = [
    'trade', 'side', 'qty', 'entry_time_utc', 'entry_time_local', 'exit_time_utc', 'exit_time_local', 'entry', 'exit',
    'gross', 'commission', 'pnl', 'r', 'exit_reason', 'hold_minutes', 'stop_and_target_same_bar', 'tags', 'rating', 'note',
  ];
  const rows = trades.map((t, i) => {
    const j = journal[tradeKey(t)];
    return [
      i + 1, t.side, t.qty, new Date(t.entryTime).toISOString(), local(t.entryTime, tz), new Date(t.exitTime).toISOString(), local(t.exitTime, tz),
      t.entry, t.exit, t.gross, t.commission, t.pnl, t.r, t.exitReason, Math.round((t.exitTime - t.entryTime) / 60_000), t.ambiguous ? 'yes' : '',
      j?.tags.join(' ') ?? '', j?.rating || '', j?.note ?? '',
    ];
  });
  return toCsv([head, ...rows]);
}

const SIDE_ROWS: Array<[keyof SideStats, string]> = [
  ['net', 'Net P&L'], ['grossProfit', 'Gross profit'], ['grossLoss', 'Gross loss'], ['profitFactor', 'Profit factor'],
  ['trades', 'Trades'], ['wins', 'Winning trades'], ['losses', 'Losing trades'], ['breakeven', 'Break-even trades'], ['winRate', 'Win rate'],
  ['avgTrade', 'Average trade'], ['avgWin', 'Average win'], ['avgLoss', 'Average loss'], ['winLossRatio', 'Average win / average loss'],
  ['largestWin', 'Largest win'], ['largestLoss', 'Largest loss'], ['avgR', 'Average R'], ['totalR', 'Total R'], ['rTrades', 'Trades with a stop (R)'],
  ['maxConsecWins', 'Max consecutive wins'], ['maxConsecLosses', 'Max consecutive losses'],
  ['avgHoldMs', 'Average time in trade (minutes)'], ['avgHoldWinMs', 'Average time in winners (minutes)'], ['avgHoldLossMs', 'Average time in losers (minutes)'],
  ['commissions', 'Commissions'], ['contracts', 'Contracts traded'], ['largestQty', 'Largest position'], ['ambiguous', 'Stop and target in one bar'],
];

const dayStr = (k: number) => `${Math.floor(k / 10_000)}-${String(Math.floor(k / 100) % 100).padStart(2, '0')}-${String(k % 100).padStart(2, '0')}`;

/** The report as one CSV: a metrics table (All / Long / Short), the account figures, then every day. */
export function reportCsv(r: PerformanceReport, title: string): string {
  const v = (s: SideStats, k: keyof SideStats) => {
    const x = s[k] as number | null;
    if (x === null || !Number.isFinite(x)) return x === Infinity ? 'inf' : '';
    return String(k).endsWith('Ms') ? Math.round(x / 60_000) : x;
  };
  const rows: unknown[][] = [[title], [], ['Metric', 'All', 'Long', 'Short']];
  for (const [k, label] of SIDE_ROWS) rows.push([label, v(r.all, k), v(r.long, k), v(r.short, k)]);
  rows.push([], ['Account', 'Value']);
  const acct: Array<[string, unknown]> = [
    ['Starting balance', r.startingBalance], ['Ending balance (closed)', r.endingBalance], ['Return %', r.returnPct * 100],
    ['Max drawdown', r.maxDrawdown], ['Max drawdown %', r.maxDrawdownPct * 100], ['Max run-up', r.maxRunUp], ['Recovery factor', r.recoveryFactor],
    ['Sharpe (daily, traded days, x sqrt 252)', r.sharpe], ['Sortino (daily, traded days, x sqrt 252)', r.sortino],
    ['Trading days', r.days.length], ['Winning days', r.winningDays], ['Losing days', r.losingDays], ['Day win rate', r.dayWinRate],
    ['Best day', r.bestDay?.net ?? null], ['Worst day', r.worstDay?.net ?? null], ['Average day', r.avgDay], ['Std dev of days', r.dayStdDev],
    ['Max consecutive green days', r.maxConsecWinDays], ['Max consecutive red days', r.maxConsecLossDays],
  ];
  for (const [k, x] of acct) rows.push([k, x]);
  rows.push([], ['Trading day', 'Trades', 'Wins', 'Net', 'Cumulative']);
  for (const d of r.days) rows.push([dayStr(d.day), d.trades, d.wins, d.net, d.cum]);
  return toCsv(rows);
}

/** Save text as a file in the browser. */
export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file-name-safe slug. */
export const slug = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export';
