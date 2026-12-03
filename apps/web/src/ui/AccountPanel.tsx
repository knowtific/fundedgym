import { useState } from 'react';
import { ClosedTrade, performanceReport } from '@fundedgym/engine';
import type { JournalEntry } from '../api';
import { tradeKey } from '../exportCsv';
import type { PropAccountView, TradeAction, TradingView } from '../replay';
import { PropAccounts, PropAccountsProps } from './PropAccounts';

interface Props {
  trading: TradingView;
  fmt: (p: number) => string;
  tz: string;
  onAct: (a: TradeAction) => void;
  collapsed: boolean;
  onToggle: () => void;
  props: Omit<PropAccountsProps, 'fmt' | 'tz'>;
  tradingDayStart: string;
  onOpenResults: () => void;
  onBreakEven: () => void;
  onToggleTrail: () => void;
  journal: Record<string, JournalEntry>;
  /** Open the journal for a closed trade (number = 1-based position in the history). */
  onJournal: (t: ClosedTrade, number: number) => void;
  onExportTrades: () => void;
}

type Tab = 'positions' | 'orders' | 'history' | 'summary' | 'props';

const money = (v: number, sign = true) =>
  `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cls = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

function time(ms: number, tz: string) {
  const d = new Date(ms);
  return (
    d.toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: '2-digit' }) +
    ' ' +
    d.toLocaleTimeString('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' })
  );
}

/** Bottom account manager: positions, working orders, closed trades, statistics. */
export function AccountPanel({ trading, fmt, tz, onAct, collapsed, onToggle, props, tradingDayStart, onOpenResults, onBreakEven, onToggleTrail, journal, onJournal, onExportTrades }: Props) {
  const [tab, setTab] = useState<Tab>('positions');
  const copying = props.accounts.filter((a: PropAccountView) => a.copy && (a.status === 'active' || a.status === 'locked')).length;
  const { state, equity, unrealized, config } = trading;
  const pos = state.position;
  const realized = state.balance - config.startingBalance;
  return (
    <section className={`account ${collapsed ? 'collapsed' : ''} ${tab === 'props' ? 'tall' : ''}`}>
      <header className="account-head">
        <button className="collapse" onClick={onToggle} title={collapsed ? 'Show account panel' : 'Hide account panel'}>
          {collapsed ? '▴' : '▾'}
        </button>
        <span className="acct-name" title="The simulation account you trade; the copier mirrors it into prop accounts">Base account</span>
        {(['positions', 'orders', 'history', 'summary', 'props'] as const).map((t) => (
          <button
            key={t}
            className={`tab ${tab === t && !collapsed ? 'on' : ''}`}
            onClick={() => {
              setTab(t);
              if (collapsed) onToggle();
            }}
          >
            {t === 'positions'
              ? `Positions ${pos ? 1 : 0}`
              : t === 'orders'
                ? `Orders ${state.orders.length}`
                : t === 'history'
                  ? `History ${state.trades.length}`
                  : t === 'summary'
                    ? 'Summary'
                    : `Prop accounts ${props.accounts.length}`}
            {t === 'props' && copying > 0 && <span className="badge" title={`${copying} account${copying > 1 ? 's' : ''} copying the base account`}>{copying} copying</span>}
          </button>
        ))}
        <div className="grow" />
        <span className="kv">
          Balance <b>{money(state.balance, false)}</b>
        </span>
        <span className="kv">
          Equity <b>{money(equity, false)}</b>
        </span>
        <span className="kv">
          Realized <b className={cls(realized)}>{money(realized)}</b>
        </span>
        <span className="kv">
          Unrealized <b className={cls(unrealized)}>{money(unrealized)}</b>
        </span>
        <button className="flatten" disabled={!pos && !state.orders.length} onClick={() => onAct({ kind: 'flatten' })} title="Close the position and cancel all orders">
          Flatten
        </button>
      </header>
      {!collapsed && (
        <div className="account-body">
          {tab === 'positions' &&
            (pos ? (
              <table>
                <thead>
                  <tr>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Avg price</th>
                    <th>Last</th>
                    <th>Unrealized</th>
                    <th>Stop loss</th>
                    <th>Take profit</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={pos.side === 'long' ? 'up' : 'down'}>{pos.side === 'long' ? 'Long' : 'Short'}</td>
                    <td>{pos.qty}</td>
                    <td>{fmt(pos.avg)}</td>
                    <td>{fmt(state.lastPrice)}</td>
                    <td className={cls(unrealized)}>{money(unrealized)}</td>
                    <td>
                      <PriceCell value={pos.sl} onCommit={(v) => onAct({ kind: 'bracket', sl: v })} />
                      {pos.sl !== null && pos.stopKind !== 'sl' && (
                        <span className="stop-tag" title={pos.stopKind === 'be' ? 'Moved to break-even' : 'Moved by the trailing stop'}>
                          {pos.stopKind === 'be' ? 'BE' : 'TRAIL'}
                        </span>
                      )}
                    </td>
                    <td>
                      <PriceCell value={pos.tp} onCommit={(v) => onAct({ kind: 'bracket', tp: v })} />
                    </td>
                    <td className="actions">
                      <button
                        onClick={onBreakEven}
                        title={pos.be ? `Auto break-even armed at +${pos.be.trigger} pts. Move the stop to break-even now (Shift+E)` : 'Move the stop to entry (Shift+E)'}
                      >
                        BE
                      </button>
                      <button
                        className={pos.trail ? 'on' : ''}
                        onClick={onToggleTrail}
                        title={
                          pos.trail
                            ? `Trailing ${pos.trail.distance} pts behind${pos.trail.start > 0 ? ` from +${pos.trail.start} pts` : ''}. Click to stop trailing (Shift+T)`
                            : "Trail the stop with the order panel's trailing distance (Shift+T)"
                        }
                      >
                        {pos.trail ? 'Trailing' : 'Trail'}
                      </button>
                      {pos.qty > 1 && <button onClick={() => onAct({ kind: 'close', qty: Math.floor(pos.qty / 2) })}>Close ½</button>}
                      <button onClick={() => onAct({ kind: 'close' })}>Close</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <p className="empty">No open position. Use Buy / Sell on the chart, the order panel, or a Long/Short position tool.</p>
            ))}
          {tab === 'orders' &&
            (state.orders.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Side</th>
                    <th>Type</th>
                    <th>Qty</th>
                    <th>Price</th>
                    <th>Stop loss</th>
                    <th>Take profit</th>
                    <th>Placed</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {state.orders.map((o) => (
                    <tr key={o.id}>
                      <td className={o.side === 'buy' ? 'up' : 'down'}>{o.side === 'buy' ? 'Buy' : 'Sell'}</td>
                      <td>{o.type === 'limit' ? 'Limit' : 'Stop'}</td>
                      <td>{o.qty}</td>
                      <td>
                        <PriceCell value={o.price} allowEmpty={false} onCommit={(v) => v !== null && onAct({ kind: 'modifyOrder', id: o.id, price: v })} />
                      </td>
                      <td>
                        <PriceCell value={o.sl} onCommit={(v) => onAct({ kind: 'modifyOrder', id: o.id, sl: v })} />
                      </td>
                      <td>
                        <PriceCell value={o.tp} onCommit={(v) => onAct({ kind: 'modifyOrder', id: o.id, tp: v })} />
                      </td>
                      <td>{time(o.placedAt, tz)}</td>
                      <td className="actions">
                        <button onClick={() => onAct({ kind: 'cancel', id: o.id })}>Cancel</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="empty">No working orders.</p>
            ))}
          {tab === 'history' &&
            (state.trades.length ? (
              <>
              <div className="history-bar">
                <span className="muted">Click a trade to journal it: notes, tags, rating, screenshots.</span>
                <button className="text-btn" onClick={onExportTrades} title="Download every closed trade (with your journal notes) as CSV">
                  Export CSV
                </button>
              </div>
              <table className="history">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Side</th>
                    <th>Qty</th>
                    <th>Entry time</th>
                    <th>Entry</th>
                    <th>Exit time</th>
                    <th>Exit</th>
                    <th>Exit by</th>
                    <th>P&amp;L (net)</th>
                    <th>R</th>
                    <th>Journal</th>
                  </tr>
                </thead>
                <tbody>
                  {[...state.trades].reverse().map((t, i, all) => {
                    const j = journal[tradeKey(t)];
                    return (
                    <tr key={t.id} className="clickable" onClick={() => onJournal(t, all.length - i)} title="Open the journal for this trade">
                      <td>{t.id}</td>
                      <td className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</td>
                      <td>{t.qty}</td>
                      <td>{time(t.entryTime, tz)}</td>
                      <td>{fmt(t.entry)}</td>
                      <td>{time(t.exitTime, tz)}</td>
                      <td>{fmt(t.exit)}</td>
                      <td title={t.ambiguous ? 'Stop and target were both inside one 1-minute bar: the stop was assumed to fill first' : ''}>
                        {t.exitReason.toUpperCase()}
                        {t.ambiguous ? ' *' : ''}
                      </td>
                      <td className={cls(t.pnl)}>{money(t.pnl)}</td>
                      <td>{t.r === null ? '—' : t.r.toFixed(2)}</td>
                      <td className="jcell">
                        {j ? (
                          <>
                            {j.rating > 0 && <span className="jstars">{'★'.repeat(j.rating)}</span>}
                            {j.tags.slice(0, 3).map((tag) => (
                              <span key={tag} className="tag small">
                                #{tag}
                              </span>
                            ))}
                            {j.shots.length > 0 && <span className="muted"> {j.shots.length} img</span>}
                            {j.note && <span className="muted" title={j.note}> · note</span>}
                          </>
                        ) : (
                          <span className="muted">+ add</span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              </>
            ) : (
              <p className="empty">No closed trades yet.</p>
            ))}
          {tab === 'summary' && (
<Summary trading={trading} tz={tz} tradingDayStart={tradingDayStart} onOpen={onOpenResults} />
          )}
          {tab === 'props' && <PropAccounts {...props} fmt={fmt} tz={tz} />}
        </div>
      )}
    </section>
  );
}

/** The headline numbers; the full report opens in the Results window. */
function Summary({ trading, tz, tradingDayStart, onOpen }: { trading: TradingView; tz: string; tradingDayStart: string; onOpen: () => void }) {
  const r = performanceReport(trading.state.trades, { startingBalance: trading.config.startingBalance, timezone: tz, tradingDayStart });
  const s = r.all;
  const pct = (v: number | null, d = 1) => (v === null ? '—' : `${(v * 100).toFixed(d)}%`);
  const num = (v: number | null, d = 2) => (v === null ? '—' : v === Infinity ? '∞' : v.toFixed(d));
  const items: Array<[string, string, string?]> = [
    ['Net P&L', money(s.net), cls(s.net)],
    ['Return', pct(r.returnPct, 2), cls(r.returnPct)],
    ['Trades', String(s.trades)],
    ['Win rate', pct(s.winRate)],
    ['Profit factor', num(s.profitFactor)],
    ['Avg trade', s.avgTrade === null ? '—' : money(s.avgTrade), cls(s.avgTrade ?? 0)],
    ['Average R', num(s.avgR)],
    ['Avg win / avg loss', num(s.winLossRatio)],
    ['Max drawdown (closed)', `${money(-r.maxDrawdown)} (${pct(r.maxDrawdownPct, 2)})`, r.maxDrawdown ? 'down' : ''],
    ['Sharpe (daily)', num(r.sharpe)],
    ['Sortino (daily)', num(r.sortino)],
    ['Trading days', `${r.days.length} (${pct(r.dayWinRate, 0)} green)`],
    ['Best / worst day', r.bestDay && r.worstDay ? `${money(r.bestDay.net)} / ${money(r.worstDay.net)}` : '—'],
    ['Streak won / lost', `${s.maxConsecWins} / ${s.maxConsecLosses}`],
    ['Commissions', money(-s.commissions)],
    ['Stop + target in one bar', String(s.ambiguous)],
  ];
  return (
    <>
      <div className="summary">
        {items.map(([k, v, c]) => (
          <div key={k}>
            <span>{k}</span>
            <b className={c ?? ''}>{v}</b>
          </div>
        ))}
      </div>
      <div className="summary-foot">
        <button className="primary-sm" onClick={onOpen}>
          Full results report
        </button>
        <span className="muted small">Equity curve, long / short, days calendar, time of day, R distribution, and compare account types.</span>
      </div>
    </>
  );
}

/** A price you can edit inline. Empty clears it (removes the stop/target). */
function PriceCell({ value, onCommit, allowEmpty = true }: { value: number | null; onCommit: (v: number | null) => void; allowEmpty?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? '' : String(value));
  const commit = () => {
    if (text === null) return;
    const t = text.trim();
    setText(null);
    if (!t) {
      if (allowEmpty && value !== null) onCommit(null);
      return;
    }
    const v = Number(t);
    if (Number.isFinite(v) && v !== value) onCommit(v);
  };
  return (
    <input
      className="cell"
      value={shown}
      placeholder={allowEmpty ? 'none' : ''}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}
