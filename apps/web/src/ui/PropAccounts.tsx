import { Fragment, useMemo, useState } from 'react';
import type { PropPhase, PropPreset } from '@fundedgym/engine';
import type { NewPropAccount, PropAccountSaved, PropAccountView, TradeAction } from '../replay';

export interface PropAccountsProps {
  accounts: PropAccountView[];
  /** Every account type (built in + the user's own). */
  types: PropPreset[];
  clock: number | null;
  fmt: (p: number) => string;
  tz: string;
  onAdd: (presetId: string, phase: PropPhase, o: NewPropAccount) => void;
  onUpdate: (id: string, patch: Partial<Pick<PropAccountSaved, 'copy' | 'multiplier' | 'name' | 'autoActivate' | 'autoRebuy'>>) => void;
  onRemove: (id: string) => void;
  onActivate: (id: string) => void;
  onAct: (id: string, a: TradeAction | { kind: 'payout' }) => void;
  onEditTypes: () => void;
}

const money = (v: number, sign = false) =>
  `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const cls = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

const STATUS_LABEL: Record<PropAccountView['status'], string> = {
  active: 'Active',
  locked: 'Paused today',
  passed: 'Passed',
  blown: 'Failed',
  expired: 'Expired',
  closed: 'Closed',
};

function when(ms: number, tz: string) {
  const d = new Date(ms);
  return (
    d.toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: '2-digit', year: 'numeric' }) +
    ' ' +
    d.toLocaleTimeString('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' })
  );
}

/** A thin progress bar; `danger` colours it as it fills (a loss limit). */
function Meter({ value, max, danger = false, label }: { value: number; max: number; danger?: boolean; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const color = danger ? (pct > 0.75 ? 'var(--down)' : pct > 0.4 ? '#ff9800' : 'var(--muted)') : 'var(--up)';
  return (
    <div className="meter" title={label}>
      <div className="meter-fill" style={{ width: `${pct * 100}%`, background: color }} />
      <span>{label}</span>
    </div>
  );
}

interface Defaults {
  presetId: string;
  phase: PropPhase;
  discount: number;
  autoActivate: boolean;
  autoRebuy: boolean;
  hideEnded: boolean;
}

function loadDefaults(types: PropPreset[]): Defaults {
  const base: Defaults = { presetId: 'apex-50k-intraday', phase: 'eval', discount: 0, autoActivate: false, autoRebuy: false, hideEnded: false };
  try {
    const saved = { ...base, ...JSON.parse(localStorage.getItem('fg.propdefaults') ?? '{}') } as Defaults;
    if (!types.some((t) => t.id === saved.presetId)) saved.presetId = types[0]?.id ?? base.presetId;
    return saved;
  } catch {
    return base;
  }
}

/**
 * Prop accounts and the trade copier. Every base-account action is mirrored into each account
 * whose Copy switch is on (× its multiplier). Accounts pass, pause, fail and pay out by their
 * account type's rules as the replay moves; auto-activate and auto-rebuy play the account
 * lifecycle forward on their own.
 */
export function PropAccounts(props: PropAccountsProps) {
  const { accounts, types, clock, fmt, tz, onAdd, onUpdate, onRemove, onActivate, onAct, onEditTypes } = props;
  const [def, setDef] = useState<Defaults>(() => loadDefaults(types));
  const [openId, setOpenId] = useState<string | null>(null);
  const setDefaults = (patch: Partial<Defaults>) => {
    const next = { ...def, ...patch };
    setDef(next);
    try {
      localStorage.setItem('fg.propdefaults', JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const groups = useMemo(() => {
    const m = new Map<string, PropPreset[]>();
    for (const t of types) {
      const g = t.custom ? 'Your account types' : t.firm;
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(t);
    }
    return [...m.entries()].sort(([a], [b]) => (a === 'Your account types' ? -1 : b === 'Your account types' ? 1 : 0));
  }, [types]);

  const ended = (a: PropAccountView) => a.status === 'blown' || a.status === 'expired' || a.status === 'closed' || (a.status === 'passed' && a.activated);
  const shown = def.hideEnded ? accounts.filter((a) => !ended(a)) : accounts;
  const live = accounts.filter((a) => a.status === 'active' || a.status === 'locked');
  const totalNet = accounts.reduce((s, a) => s + a.net, 0);
  const totalFees = accounts.reduce((s, a) => s + a.fees, 0);
  const totalPaid = accounts.reduce((s, a) => s + a.payouts.reduce((x, p) => x + p.received, 0), 0);
  const counts = {
    evals: accounts.filter((a) => a.phase === 'eval').length,
    passed: accounts.filter((a) => a.phase === 'eval' && a.status === 'passed').length,
    funded: accounts.filter((a) => a.phase === 'funded').length,
  };

  return (
    <div className="props">
      <div className="props-bar">
        <select value={def.presetId} onChange={(e) => setDefaults({ presetId: e.target.value })} aria-label="Account type">
          {groups.map(([g, list]) => (
            <optgroup key={g} label={g}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {types.find((p) => p.id === def.presetId)?.noEval ? (
          <select value="funded" disabled aria-label="Phase" title="This type is sold straight to funded: there is no evaluation">
            <option value="funded">Funded (no evaluation)</option>
          </select>
        ) : (
          <select value={def.phase} onChange={(e) => setDefaults({ phase: e.target.value as PropPhase })} aria-label="Phase">
            <option value="eval">Evaluation</option>
            <option value="funded">Funded (skip the evaluation)</option>
          </select>
        )}
        <label className="inline-opt" title="Coupon on the evaluation fee (firms run frequent discounts)">
          Coupon
          <input
            className="mult"
            type="number"
            min={0}
            max={100}
            value={Math.round(def.discount * 100)}
            onChange={(e) => setDefaults({ discount: Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100 })}
          />
          %
        </label>
        <label className="inline-opt" title="When an evaluation passes, open its funded account at once (pays the activation fee)">
          <input type="checkbox" checked={def.autoActivate} onChange={(e) => setDefaults({ autoActivate: e.target.checked })} />
          Auto-activate
        </label>
        <label className="inline-opt" title="When an account fails, expires or closes, buy a new evaluation of the same type">
          <input type="checkbox" checked={def.autoRebuy} onChange={(e) => setDefaults({ autoRebuy: e.target.checked })} />
          Auto-rebuy
        </label>
        <button className="primary-sm" onClick={() => onAdd(def.presetId, def.phase, { evalDiscount: def.discount, autoActivate: def.autoActivate, autoRebuy: def.autoRebuy })}>
          Add account
        </button>
        <button onClick={onEditTypes} title="See every firm's rules, or make your own account types">
          Account types…
        </button>
        <div className="grow" />
        {accounts.length > 0 && (
          <>
            <label className="inline-opt">
              <input type="checkbox" checked={def.hideEnded} onChange={(e) => setDefaults({ hideEnded: e.target.checked })} />
              Hide finished
            </label>
            <button onClick={() => live.forEach((a) => onUpdate(a.id, { copy: true }))}>Copy all</button>
            <button onClick={() => accounts.forEach((a) => onUpdate(a.id, { copy: false }))}>Copy none</button>
          </>
        )}
      </div>
      {accounts.length > 0 && (
        <div className="props-totals">
          <span>
            {counts.evals} evaluation{counts.evals === 1 ? '' : 's'} · {counts.passed} passed · {counts.funded} funded
          </span>
          <span className="kv">
            Fees <b className="down">{money(-totalFees)}</b>
          </span>
          <span className="kv">
            Payouts <b className="up">{money(totalPaid)}</b>
          </span>
          <span className="kv">
            Net <b className={cls(totalNet)}>{money(totalNet, true)}</b>
          </span>
        </div>
      )}
      {accounts.length === 0 ? (
        <p className="empty">
          No prop accounts yet. Pick an account type and add it: every trade you place on the base account is copied into each account whose Copy switch is on, and
          the account passes, pauses for the day, fails or pays out by its firm&apos;s rules. Turn on Auto-activate and Auto-rebuy to run the whole cycle like real
          life.
        </p>
      ) : (
        <table className="props-table">
          <thead>
            <tr>
              <th title="Trade copier: mirror the base account into this account">Copy</th>
              <th>Account</th>
              <th>Status</th>
              <th title="Contracts per base contract">×</th>
              <th>Balance</th>
              <th>Day P&amp;L / loss limit</th>
              <th>Room to drawdown</th>
              <th>Target / payouts</th>
              <th>Position</th>
              <th>Net</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => {
              const room = a.equity - a.floor;
              const maxDd = a.phase === 'eval' ? a.preset.eval.maxDrawdown : a.preset.funded.maxDrawdown;
              const dll = a.dailyLossLimit;
              const dead = a.status === 'blown' || a.status === 'expired' || a.status === 'closed';
              const lapsed = a.activationDeadline !== null && clock !== null && clock > a.activationDeadline;
              const p = a.position;
              return (
                <Fragment key={a.id}>
                  <tr className={`${dead ? 'dead' : ''} ${openId === a.id ? 'open' : ''}`} data-account={a.name}>
                    <td>
                      <label className="switch" title={a.copy ? 'Copying the base account' : 'Not copying'}>
                        <input type="checkbox" checked={a.copy} disabled={dead} onChange={(e) => onUpdate(a.id, { copy: e.target.checked })} />
                        <span />
                      </label>
                    </td>
                    <td className="acct-cell" onClick={() => setOpenId(openId === a.id ? null : a.id)} title="Show rules, settings and history">
                      <b>
                        {a.name}
                        {(a.autoActivate || a.autoRebuy) && (
                          <span className="auto-tag" title={[a.autoActivate && 'auto-activate', a.autoRebuy && 'auto-rebuy'].filter(Boolean).join(', ')}>
                            auto
                          </span>
                        )}
                      </b>
                      <small>
                        {a.phase === 'eval' ? 'Evaluation' : 'Funded'} · {a.preset.name}
                      </small>
                    </td>
                    <td>
                      <span className={`status s-${a.status}`}>{STATUS_LABEL[a.status]}</span>
                      {a.tier !== null && !dead && (
                        <small className="tier" title="Scaling level: contracts and daily loss limit">
                          L{a.tier} · {a.maxContracts} ct
                        </small>
                      )}
                    </td>
                    <td>
                      <input
                        className="mult"
                        type="number"
                        min={1}
                        max={50}
                        value={a.multiplier}
                        disabled={dead}
                        onChange={(e) => onUpdate(a.id, { multiplier: Number(e.target.value) || 1 })}
                      />
                    </td>
                    <td>{money(a.balance)}</td>
                    <td>
                      <span className={cls(a.dayPnl)}>{whole(a.dayPnl)}</span>
                      {dll !== null && !dead && <Meter value={-a.dayPnl} max={dll} danger label={`${whole(Math.max(0, -a.dayPnl))} of ${whole(dll)}`} />}
                    </td>
                    <td>{dead ? '—' : <Meter value={maxDd - room} max={maxDd} danger label={`${whole(room)} above ${whole(a.floor)}`} />}</td>
                    <td>
                      {a.phase === 'eval' ? (
                        <Meter value={a.profit} max={a.preset.target} label={`${whole(a.profit)} / ${whole(a.preset.target)} · ${a.tradingDays}d`} />
                      ) : (
                        <span title={a.payoutBlocker ?? `Ready: ${money(a.payoutAmount)}`}>
                          {a.payouts.length} paid · {a.qualifyingDays}/{a.preset.payout.qualifyingDays} days
                        </span>
                      )}
                    </td>
                    <td>
                      {p ? (
                        <span className={p.side === 'long' ? 'up' : 'down'}>
                          {p.side === 'long' ? 'Long' : 'Short'} {p.qty} @ {fmt(p.avg)}
                        </span>
                      ) : a.orders ? (
                        `${a.orders} order${a.orders > 1 ? 's' : ''}`
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cls(a.net)}>{money(a.net, true)}</td>
                    <td className="actions">
                      {a.phase === 'eval' && a.status === 'passed' && !a.activated && !lapsed && (
                        <button
                          className="primary-sm"
                          onClick={() => onActivate(a.id)}
                          title={`Open the funded account (activation fee ${money(a.preset.activationFee)})${a.activationDeadline ? `, by ${when(a.activationDeadline, tz)}` : ''}`}
                        >
                          Activate funded
                        </button>
                      )}
                      {a.phase === 'eval' && a.status === 'passed' && !a.activated && lapsed && <span className="muted small">Activation window missed</span>}
                      {a.phase === 'funded' && !dead && (
                        <button disabled={a.payoutBlocker !== null} title={a.payoutBlocker ?? `Request ${money(a.payoutAmount)}`} onClick={() => onAct(a.id, { kind: 'payout' })}>
                          Payout
                        </button>
                      )}
                      {(p || a.orders > 0) && !dead && <button onClick={() => onAct(a.id, { kind: 'flatten' })}>Flatten</button>}
                      <button
                        className="icon-x"
                        title="Remove account"
                        onClick={() => {
                          if (window.confirm(`Remove ${a.name}${a.activated ? ' and its funded account' : ''}?`)) onRemove(a.id);
                        }}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                  {openId === a.id && (
                    <tr className="detail">
                      <td colSpan={11}>
                        <Detail a={a} tz={tz} onUpdate={(patch) => onUpdate(a.id, patch)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Detail({ a, tz, onUpdate }: { a: PropAccountView; tz: string; onUpdate: PropAccountsProps['onUpdate'] extends (id: string, p: infer P) => void ? (p: P) => void : never }) {
  const t = a.preset;
  const r = a.phase === 'eval' ? t.eval : t.funded;
  const pr = t.payout;
  const ddText = { intraday: 'trails intraday equity (open profit counts)', eod: 'trails the end-of-day balance', static: 'static' }[r.drawdown];
  const dllText = { none: '', 'lockout-cut': 'position closed, paused for the day', lockout: 'paused for the day, the trade runs', fail: 'hard breach: the account fails' }[r.dllMode];
  const rules: Array<[string, string]> = [
    ['Account size', whole(t.accountSize)],
    ['Max drawdown', `${whole(r.maxDrawdown)}, ${ddText}${r.trailStopsAt !== null && r.drawdown !== 'static' ? `, stops at ${whole(t.accountSize + r.trailStopsAt)}` : ''}`],
  ];
  if (r.scaling?.length) {
    rules.push([
      'Scaling levels',
      r.scaling.map((s, i) => `L${i + 1} from ${whole(s.minProfit)}: ${s.maxContracts} ct, DLL ${s.dailyLossLimit === null ? 'none' : whole(s.dailyLossLimit)}`).join(' · '),
    ]);
  } else {
    rules.push(['Daily loss limit', r.dllMode === 'none' || r.dailyLossLimit === null ? 'none' : `${whole(r.dailyLossLimit)}, ${dllText}`]);
    rules.push(['Max contracts', r.maxContracts === null ? 'no limit' : String(r.maxContracts)]);
  }
  if (r.scaling?.length && r.dllMode !== 'none') rules.push(['Daily loss limit hit', dllText]);
  rules.push(['Consistency', r.consistencyPct === null ? 'none' : `best day under ${Math.round(r.consistencyPct * 100)}% of profit`]);
  if (t.flatBy) rules.push(['Flat by', `${t.flatBy} exchange time, every day`]);
  if (a.phase === 'eval') {
    rules.push(
      ['Profit target', `${whole(t.target)}, ${t.passCheck === 'close' ? 'checked at the close' : 'as soon as reached'}`],
      ['Minimum trading days', String(t.minDays)],
    );
    if (t.evalExpiryDays) rules.push(['Access period', `${t.evalExpiryDays} calendar days`]);
    rules.push(['Evaluation fee', `${money(t.evalFee)}${t.evalFeeMonthly ? ' / 30 days' : ''}${a.evalDiscount ? `, ${Math.round(a.evalDiscount * 100)}% coupon` : ''}`]);
    if (t.activationWindowDays) rules.push(['Activate within', `${t.activationWindowDays} days of passing (fee ${money(t.activationFee)})`]);
  } else {
    rules.push(
      ['Payout', `${pr.qualifyingDays} days ≥ ${whole(pr.minDayProfit)}, min ${whole(pr.minAmount)}, caps ${pr.caps.map(whole).join(' / ')}`],
      ['Safety net', pr.safetyNet ? `balance stays above ${whole(t.accountSize + pr.safetyNet)}` : 'none'],
      ['Profit split', `${Math.round(pr.split * 100)}% to you${pr.maxPayouts ? `, ${pr.maxPayouts} payouts max` : ''}`],
    );
    if (t.inactivity) rules.push(['Inactivity', `closed without ${t.inactivity.minDays} days of ${whole(t.inactivity.minProfit)}+ in ${t.inactivity.windowDays} days`]);
  }
  return (
    <div className="prop-detail">
      <div className="rules">
        <div className="auto-opts">
          {a.phase === 'eval' && (
            <label>
              <input type="checkbox" checked={a.autoActivate} onChange={(e) => onUpdate({ autoActivate: e.target.checked })} />
              Auto-activate the funded account when this passes
            </label>
          )}
          <label>
            <input type="checkbox" checked={a.autoRebuy} onChange={(e) => onUpdate({ autoRebuy: e.target.checked })} />
            Buy a new evaluation when this account fails, expires or closes
          </label>
        </div>
        {rules.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
        <p className="verified">{t.verified}</p>
      </div>
      <ol className="prop-log">
        {[...a.log].reverse().map((l, i) => (
          <li key={i} className={`l-${l.kind}`}>
            <time>{when(l.t, tz)}</time> {l.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
