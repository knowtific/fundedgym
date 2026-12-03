import { ReactNode, useMemo, useState } from 'react';
import { ClosedTrade, performanceReport, PerformanceReport, PropPreset, SideStats, weekdayOfKey } from '@fundedgym/engine';
import { BarChart, EquityChart } from './ReportCharts';
import { WhatIf } from './WhatIf';
import { Icons } from './icons';
import { downloadText, reportCsv, slug, tradesCsv } from '../exportCsv';
import type { JournalEntry } from '../api';
import type { WhatIfOptions, WhatIfRow } from '../whatIf';

/** One account the report can be run on: the base account or a prop account. */
export interface ReportSource {
  id: string;
  name: string;
  trades: ClosedTrade[];
  startingBalance: number;
  openPnl: number;
  /** Prop accounts only. */
  prop?: { status: string; fees: number; paid: number; payouts: number };
}

interface Props {
  sources: ReportSource[];
  tz: string;
  tradingDayStart: string;
  types: PropPreset[];
  whatIf: (types: PropPreset[], o: WhatIfOptions) => WhatIfRow[] | null;
  clock: number | null;
  onClose: () => void;
  /** Journal notes, added to the trades CSV. */
  journal?: Record<string, JournalEntry>;
  /** Start of exported file names (the session name). */
  fileStem?: string;
}

type Tab = 'overview' | 'performance' | 'trades' | 'days' | 'time' | 'compare';
const TABS: Array<[Tab, string]> = [
  ['overview', 'Overview'],
  ['performance', 'Performance'],
  ['trades', 'Trades analysis'],
  ['days', 'Days'],
  ['time', 'Time of day'],
  ['compare', 'Compare account types'],
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const money = (v: number | null, sign = true) =>
  v === null ? '—' : `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v: number | null, d = 1) => (v === null ? '—' : `${(v * 100).toFixed(d)}%`);
const num = (v: number | null, d = 2) => (v === null ? '—' : v === Infinity ? '∞' : v.toFixed(d));
const cls = (v: number | null) => (v === null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');
function dur(ms: number | null) {
  if (ms === null) return '—';
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
const dayLabel = (day: number) => `${MONTHS[Math.floor((day % 10_000) / 100) - 1]} ${day % 100}, ${Math.floor(day / 10_000)}`;
const dateOf = (ms: number, tz: string) => new Date(ms).toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: '2-digit', year: '2-digit' });
const timeOf = (ms: number, tz: string) =>
  new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * The results report: every number a trader reads after a session (TradingView's Strategy
 * Tester is the reference), for the base account or any prop account, plus the
 * account-type comparison.
 */
export function ResultsDialog({ sources, tz, tradingDayStart, types, whatIf, clock, onClose, journal = {}, fileStem = 'fundedgym' }: Props) {
  const [tab, setTab] = useState<Tab>(() => {
    try {
      return (localStorage.getItem('fg.results.tab') as Tab) || 'overview';
    } catch {
      return 'overview';
    }
  });
  const [srcId, setSrcId] = useState(sources[0]?.id ?? 'base');
  const src = sources.find((s) => s.id === srcId) ?? sources[0];
  const report = useMemo(
    () => (src ? performanceReport(src.trades, { startingBalance: src.startingBalance, timezone: tz, tradingDayStart }) : null),
    // trades is a fresh array per snapshot; its length and last id say whether it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src?.id, src?.trades.length, src?.trades.at(-1)?.id, src?.startingBalance, tz, tradingDayStart],
  );
  const choose = (t: Tab) => {
    setTab(t);
    try {
      localStorage.setItem('fg.results.tab', t);
    } catch {
      /* private mode */
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal results-modal" role="dialog" aria-modal="true" aria-label="Results">
        <header className="modal-head plain">
          <h2>Results</h2>
          {tab !== 'compare' && (
            <select className="results-src" value={src?.id} onChange={(e) => setSrcId(e.target.value)} aria-label="Account">
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.trades.length} trade{s.trades.length === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          )}
          <div className="grow" />
          {tab !== 'compare' && src && report && (
            <span className="export-btns">
              <button className="text-btn" title="Every closed trade of this account as CSV" onClick={() => downloadText(`${slug(fileStem)}-${slug(src.name)}-trades.csv`, tradesCsv(src.trades, tz, journal))}>
                Trades CSV
              </button>
              <button className="text-btn" title="The metrics (All / Long / Short), account figures and every trading day as CSV" onClick={() => downloadText(`${slug(fileStem)}-${slug(src.name)}-report.csv`, reportCsv(report, `${fileStem}: ${src.name}`))}>
                Report CSV
              </button>
            </span>
          )}
          <button className="icon-btn" title="Close" onClick={onClose}>
            {Icons.close}
          </button>
        </header>
        <nav className="results-tabs">
          {TABS.map(([t, label]) => (
            <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => choose(t)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="results-body">
          {tab === 'compare' ? (
            <WhatIf types={types} run={whatIf} clock={clock} tz={tz} />
          ) : !report || !src || report.all.trades === 0 ? (
            <p className="empty">
              No closed trades on {src?.name ?? 'this account'} yet.
              {src && src.openPnl !== 0 ? ` Open P&L ${money(src.openPnl)}.` : ''}
            </p>
          ) : tab === 'overview' ? (
            <Overview r={report} src={src} tz={tz} />
          ) : tab === 'performance' ? (
            <Performance r={report} src={src} />
          ) : tab === 'trades' ? (
            <TradesAnalysis r={report} src={src} tz={tz} />
          ) : tab === 'days' ? (
            <Days r={report} />
          ) : (
            <TimeOfDay r={report} />
          )}
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, c, hint }: { label: string; value: string; sub?: ReactNode; c?: string; hint?: string }) {
  return (
    <div className="rtile" title={hint}>
      <span>{label}</span>
      <b className={c ?? ''}>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

function Overview({ r, src, tz }: { r: PerformanceReport; src: ReportSource; tz: string }) {
  const a = r.all;
  const points = r.equity.map((p, i) => ({
    label: dateOf(p.t, tz),
    equity: p.equity,
    drawdown: p.drawdown,
    tip: (
      <>
        <b>
          Trade #{i + 1} · {timeOf(p.t, tz)}
        </b>
        <div>
          Equity <b>{money(p.equity, false)}</b>
        </div>
        <div>
          Net so far <b className={cls(p.equity - r.startingBalance)}>{money(p.equity - r.startingBalance)}</b>
        </div>
        <div>
          Drawdown <b className={p.drawdown ? 'down' : ''}>{money(-p.drawdown)}</b>
        </div>
      </>
    ),
  }));
  return (
    <>
      <div className="rtiles">
        <Tile label="Net P&L" value={money(a.net)} c={cls(a.net)} sub={`${pct(r.returnPct, 2)} on ${money(r.startingBalance, false)}`} />
        <Tile label="Win rate" value={pct(a.winRate)} sub={`${a.wins} won · ${a.losses} lost`} />
        <Tile label="Profit factor" value={num(a.profitFactor)} hint="Gross profit / gross loss" />
        <Tile label="Max drawdown" value={money(-r.maxDrawdown)} c={r.maxDrawdown ? 'down' : ''} sub={`${pct(r.maxDrawdownPct, 2)} of peak · closed trades`} />
        <Tile
          label="Sharpe"
          value={num(r.sharpe)}
          sub={`Sortino ${num(r.sortino)}`}
          hint="Daily P&L over the days you traded, annualised ×√252, risk-free 0. Days without trades are left out."
        />
        <Tile label="Avg trade" value={money(a.avgTrade)} c={cls(a.avgTrade)} sub={a.avgR === null ? 'no stops set' : `${num(a.avgR)} R avg · ${num(a.totalR, 1)} R total`} />
        <Tile label="Avg win / avg loss" value={num(a.winLossRatio)} sub={`${money(a.avgWin, false)} / ${money(a.avgLoss === null ? null : -a.avgLoss)}`} />
        <Tile label="Trading days" value={String(r.days.length)} sub={`${pct(r.dayWinRate, 0)} green · avg ${money(r.avgDay)}`} />
        {src.openPnl !== 0 && <Tile label="Open P&L" value={money(src.openPnl)} c={cls(src.openPnl)} sub="not in the figures" />}
        {src.prop && (
          <Tile
            label="Payouts − fees"
            value={money(src.prop.paid - src.prop.fees)}
            c={cls(src.prop.paid - src.prop.fees)}
            sub={`${src.prop.payouts} payout${src.prop.payouts === 1 ? '' : 's'} ${money(src.prop.paid, false)} · fees ${money(src.prop.fees, false)} · ${src.prop.status}`}
          />
        )}
      </div>
      <h3 className="rhead">Equity (closed trades)</h3>
      <EquityChart points={points} start={r.startingBalance} />
      <h3 className="rhead">Daily P&amp;L</h3>
      <BarChart
        items={r.days.map((d) => ({
          label: dayLabel(d.day).replace(/, \d{4}$/, ''),
          value: d.net,
          tip: (
            <>
              <b>{dayLabel(d.day)}</b>
              <div>
                Net <b className={cls(d.net)}>{money(d.net)}</b>
              </div>
              <div>
                {d.trades} trade{d.trades === 1 ? '' : 's'}, {d.wins} won
              </div>
              <div>
                Running <b className={cls(d.cum)}>{money(d.cum)}</b>
              </div>
            </>
          ),
        }))}
      />
    </>
  );
}

type Row = [string, (s: SideStats) => ReactNode, string?];

function Performance({ r, src }: { r: PerformanceReport; src: ReportSource }) {
  const rows: Row[] = [
    ['Net profit', (s) => <span className={cls(s.net)}>{money(s.net)}</span>],
    ['Gross profit', (s) => money(s.grossProfit, false)],
    ['Gross loss', (s) => money(-s.grossLoss)],
    ['Commission paid', (s) => money(-s.commissions), 'Included in every figure (P&L is net of commission)'],
    ['Profit factor', (s) => num(s.profitFactor)],
    ['Total closed trades', (s) => s.trades],
    ['Winning trades', (s) => s.wins],
    ['Losing trades', (s) => `${s.losses}${s.breakeven ? ` (${s.breakeven} at $0)` : ''}`],
    ['Percent profitable', (s) => pct(s.winRate)],
    ['Avg trade', (s) => <span className={cls(s.avgTrade)}>{money(s.avgTrade)}</span>],
    ['Avg winning trade', (s) => money(s.avgWin, false)],
    ['Avg losing trade', (s) => money(s.avgLoss === null ? null : -s.avgLoss)],
    ['Ratio avg win / avg loss', (s) => num(s.winLossRatio)],
    ['Largest winning trade', (s) => money(s.largestWin, false)],
    ['Largest losing trade', (s) => money(s.largestLoss)],
    ['Avg R', (s) => num(s.avgR), 'Over trades that had a stop at entry'],
    ['Total R', (s) => num(s.totalR, 1)],
    ['Trades with a stop at entry', (s) => `${s.rTrades} of ${s.trades}`],
    ['Max consecutive wins', (s) => s.maxConsecWins],
    ['Max consecutive losses', (s) => s.maxConsecLosses],
    ['Avg time in trade', (s) => dur(s.avgHoldMs)],
    ['Avg time in winning trades', (s) => dur(s.avgHoldWinMs)],
    ['Avg time in losing trades', (s) => dur(s.avgHoldLossMs)],
    ['Contracts traded', (s) => s.contracts],
    ['Largest position', (s) => s.largestQty],
    ['Stop + target in one bar', (s) => s.ambiguous, 'Both inside one 1-minute bar: the stop was assumed to fill first'],
  ];
  const account: Array<[string, ReactNode, string?]> = [
    ['Starting balance', money(r.startingBalance, false)],
    ['Ending balance (closed)', money(r.endingBalance, false)],
    ['Return', <span className={cls(r.returnPct)}>{pct(r.returnPct, 2)}</span>],
    ['Max drawdown', `${money(-r.maxDrawdown)} (${pct(r.maxDrawdownPct, 2)})`, 'Closed-trade equity, peak to trough'],
    ['Max run-up', money(r.maxRunUp, false), 'Closed-trade equity, trough to peak'],
    ['Recovery factor', num(r.recoveryFactor), 'Net profit / max drawdown'],
    ['Sharpe ratio', num(r.sharpe), 'Daily P&L over traded days, ×√252, risk-free 0'],
    ['Sortino ratio', num(r.sortino), 'Like Sharpe, but only losing days count as risk'],
    ['Open P&L', <span className={cls(src.openPnl)}>{money(src.openPnl)}</span>],
  ];
  if (src.prop) {
    account.push(['Payouts received', `${money(src.prop.paid, false)} (${src.prop.payouts})`], ['Fees paid', money(-src.prop.fees)], [
      'Payouts − fees',
      <span className={cls(src.prop.paid - src.prop.fees)}>{money(src.prop.paid - src.prop.fees)}</span>,
    ]);
  }
  return (
    <div className="perf">
      <table className="rtable">
        <thead>
          <tr>
            <th />
            <th>All</th>
            <th>Long</th>
            <th>Short</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, f, hint]) => (
            <tr key={k} title={hint}>
              <td>{k}</td>
              <td>{f(r.all)}</td>
              <td>{f(r.long)}</td>
              <td>{f(r.short)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="rtable narrow">
        <thead>
          <tr>
            <th>Account</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {account.map(([k, v, hint]) => (
            <tr key={k} title={hint}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EXIT_NAMES: Record<string, string> = {
  tp: 'Take profit',
  sl: 'Stop loss',
  be: 'Break-even stop',
  trail: 'Trailing stop',
  close: 'Closed by you',
  flatten: 'Flatten',
  market: 'Market',
  limit: 'Limit',
  stop: 'Stop order',
  liquidation: 'Liquidated (drawdown / close)',
  dll: 'Daily loss limit',
};

function BucketTable({ head, rows }: { head: string; rows: Array<{ key: string; trades: number; wins: number; net: number }> }) {
  return (
    <table className="rtable">
      <thead>
        <tr>
          <th>{head}</th>
          <th>Trades</th>
          <th>Win rate</th>
          <th>Net</th>
          <th>Avg</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b) => (
          <tr key={b.key}>
            <td>{b.key}</td>
            <td>{b.trades}</td>
            <td>{pct(b.trades ? b.wins / b.trades : null, 0)}</td>
            <td className={cls(b.net)}>{money(b.net)}</td>
            <td className={cls(b.net)}>{money(b.trades ? b.net / b.trades : null)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TradesAnalysis({ r, src, tz }: { r: PerformanceReport; src: ReportSource; tz: string }) {
  const sorted = [...src.trades].sort((a, b) => b.pnl - a.pnl);
  const best = sorted.slice(0, 5).filter((t) => t.pnl > 0);
  const worst = sorted.slice(-5).reverse().filter((t) => t.pnl < 0);
  const rCount = r.rHistogram.reduce((s, b) => s + b.trades, 0);
  const list = (ts: ClosedTrade[]) => (
    <table className="rtable">
      <tbody>
        {ts.map((t) => (
          <tr key={t.id}>
            <td>#{t.id}</td>
            <td className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
            <td>{t.qty}</td>
            <td>{timeOf(t.entryTime, tz)}</td>
            <td>{EXIT_NAMES[t.exitReason] ?? t.exitReason}</td>
            <td className={cls(t.pnl)}>{money(t.pnl)}</td>
            <td>{t.r === null ? '' : `${t.r.toFixed(2)} R`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <h3 className="rhead">R multiple distribution {rCount < r.all.trades && <small className="muted">({rCount} of {r.all.trades} trades had a stop at entry)</small>}</h3>
      {rCount ? (
        <BarChart
          format={(v) => (Number.isInteger(v) ? String(Math.abs(v)) : '')}
          labelEvery={2}
          items={r.rHistogram.map((b) => {
            const k = b.key as number;
            const label = k <= -3 ? '≤−3' : k >= 5 ? '≥5' : `${k > 0 ? '+' : ''}${k}`;
            return {
              label,
              // Count, signed by the side of zero R so losers read red.
              value: k < 0 ? -b.trades : b.trades,
              empty: b.trades === 0,
              tip: (
                <>
                  <b>{k <= -3 ? 'R ≤ −2.75' : k >= 5 ? 'R ≥ +4.75' : `R ${k - 0.25} to ${k + 0.25}`}</b>
                  <div>
                    {b.trades} trade{b.trades === 1 ? '' : 's'}
                  </div>
                  <div>
                    Net <b className={cls(b.net)}>{money(b.net)}</b>
                  </div>
                </>
              ),
            };
          })}
        />
      ) : (
        <p className="muted small">No trade had a stop at entry, so there is no R to show.</p>
      )}
      <div className="rcols">
        <div>
          <h3 className="rhead">How trades ended</h3>
          <BucketTable head="Exit" rows={r.byExit.map((b) => ({ ...b, key: EXIT_NAMES[b.key as string] ?? String(b.key) }))} />
        </div>
        <div>
          <h3 className="rhead">Time in trade</h3>
          <table className="rtable">
            <tbody>
              <tr>
                <td>All trades</td>
                <td>{dur(r.all.avgHoldMs)}</td>
              </tr>
              <tr>
                <td>Winners</td>
                <td>{dur(r.all.avgHoldWinMs)}</td>
              </tr>
              <tr>
                <td>Losers</td>
                <td>{dur(r.all.avgHoldLossMs)}</td>
              </tr>
              <tr>
                <td>Longest winning streak</td>
                <td>{r.all.maxConsecWins} trades</td>
              </tr>
              <tr>
                <td>Longest losing streak</td>
                <td>{r.all.maxConsecLosses} trades</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="rcols">
        <div>
          <h3 className="rhead">Best trades</h3>
          {best.length ? list(best) : <p className="muted small">No winners yet.</p>}
        </div>
        <div>
          <h3 className="rhead">Worst trades</h3>
          {worst.length ? list(worst) : <p className="muted small">No losers yet.</p>}
        </div>
      </div>
    </>
  );
}

/** Month calendars of daily net, like a trading journal. */
function Calendar({ r }: { r: PerformanceReport }) {
  const byDay = new Map(r.days.map((d) => [d.day, d]));
  const months = [...new Set(r.days.map((d) => Math.floor(d.day / 100)))];
  const maxAbs = Math.max(1, ...r.days.map((d) => Math.abs(d.net)));
  return (
    <div className="rcal-wrap">
      {months.map((ym) => {
        const y = Math.floor(ym / 100);
        const m = ym % 100;
        const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
        const len = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const cells: Array<number | null> = [...Array(first).fill(null), ...Array.from({ length: len }, (_, i) => i + 1)];
        const monthNet = r.days.filter((d) => Math.floor(d.day / 100) === ym).reduce((s, d) => s + d.net, 0);
        return (
          <div className="rcal" key={ym}>
            <div className="rcal-head">
              <b>
                {MONTHS[m - 1]} {y}
              </b>
              <span className={cls(monthNet)}>{money(monthNet)}</span>
            </div>
            <div className="rcal-grid">
              {WEEKDAYS.map((w) => (
                <span key={w} className="wd">
                  {w[0]}
                </span>
              ))}
              {cells.map((d, i) => {
                if (d === null) return <span key={`e${i}`} />;
                const ds = byDay.get(ym * 100 + d);
                const a = ds ? 0.18 + 0.62 * Math.min(1, Math.abs(ds.net) / maxAbs) : 0;
                return (
                  <span
                    key={d}
                    className={`day ${ds ? (ds.net > 0 ? 'pos' : ds.net < 0 ? 'neg' : 'flat') : ''}`}
                    style={ds ? ({ '--a': a } as React.CSSProperties) : undefined}
                    title={ds ? `${dayLabel(ds.day)}: ${money(ds.net)} · ${ds.trades} trade${ds.trades === 1 ? '' : 's'}` : undefined}
                  >
                    <i>{d}</i>
                    {ds && <small>{Math.abs(ds.net) >= 1000 ? `${ds.net < 0 ? '−' : '+'}${(Math.abs(ds.net) / 1000).toFixed(1)}k` : `${ds.net < 0 ? '−' : '+'}${Math.abs(ds.net).toFixed(0)}`}</small>}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Days({ r }: { r: PerformanceReport }) {
  return (
    <>
      <div className="rtiles">
        <Tile label="Trading days" value={String(r.days.length)} sub={`${r.winningDays} green · ${r.losingDays} red`} />
        <Tile label="Green days" value={pct(r.dayWinRate, 0)} />
        <Tile label="Avg day" value={money(r.avgDay)} c={cls(r.avgDay)} sub={`std dev ${money(r.dayStdDev, false)}`} />
        <Tile label="Best day" value={money(r.bestDay?.net ?? null)} c="up" sub={r.bestDay ? dayLabel(r.bestDay.day) : ''} />
        <Tile label="Worst day" value={money(r.worstDay?.net ?? null)} c={cls(r.worstDay?.net ?? null)} sub={r.worstDay ? dayLabel(r.worstDay.day) : ''} />
        <Tile label="Streaks" value={`${r.maxConsecWinDays} / ${r.maxConsecLossDays}`} sub="most green / red days in a row" />
      </div>
      <Calendar r={r} />
      <h3 className="rhead">Every day</h3>
      <table className="rtable">
        <thead>
          <tr>
            <th>Day</th>
            <th>Trades</th>
            <th>Won</th>
            <th>Net</th>
            <th>Running</th>
          </tr>
        </thead>
        <tbody>
          {[...r.days].reverse().map((d) => (
            <tr key={d.day}>
              <td>
                {WEEKDAYS[weekdayOfKey(d.day)]} {dayLabel(d.day)}
              </td>
              <td>{d.trades}</td>
              <td>{d.wins}</td>
              <td className={cls(d.net)}>{money(d.net)}</td>
              <td className={cls(d.cum)}>{money(d.cum)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function TimeOfDay({ r }: { r: PerformanceReport }) {
  const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const bars = (list: PerformanceReport['byHour'], label: (k: number) => string) =>
    list.map((b) => ({
      label: label(b.key as number),
      value: b.net,
      tip: (
        <>
          <b>{label(b.key as number)}</b>
          <div>
            Net <b className={cls(b.net)}>{money(b.net)}</b>
          </div>
          <div>
            {b.trades} trade{b.trades === 1 ? '' : 's'}, {pct(b.wins / b.trades, 0)} won
          </div>
        </>
      ),
    }));
  return (
    <>
      <h3 className="rhead">Net by entry hour (exchange time)</h3>
      <BarChart items={bars(r.byHour, hourLabel)} />
      <h3 className="rhead">Net by weekday</h3>
      <BarChart items={bars(r.byWeekday, (k) => WEEKDAYS[k])} labelEvery={1} />
      <div className="rcols">
        <div>
          <BucketTable head="Entry hour" rows={r.byHour.map((b) => ({ ...b, key: hourLabel(b.key as number) }))} />
        </div>
        <div>
          <BucketTable head="Weekday" rows={r.byWeekday.map((b) => ({ ...b, key: WEEKDAYS[b.key as number] }))} />
        </div>
      </div>
    </>
  );
}
