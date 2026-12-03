import { useMemo, useState } from 'react';
import type { PropPreset } from '@fundedgym/engine';
import { DEFAULT_WHAT_IF, WhatIfOptions, WhatIfRow } from '../whatIf';

interface Props {
  types: PropPreset[];
  run: (types: PropPreset[], o: WhatIfOptions) => WhatIfRow[] | null;
  clock: number | null;
  tz: string;
}

const money = (v: number, sign = false) =>
  `${sign && v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const cls = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const day = (ms: number | null, tz: string) => (ms === null ? '—' : new Date(ms).toLocaleDateString('en-US', { timeZone: tz, month: 'short', day: '2-digit', year: 'numeric' }));

function load(): WhatIfOptions {
  try {
    return { ...DEFAULT_WHAT_IF, ...JSON.parse(localStorage.getItem('fg.whatif') ?? '{}') };
  } catch {
    return DEFAULT_WHAT_IF;
  }
}

/**
 * Results page: the session's trades replayed through every account type, to see how the same
 * trading would have done at another firm or plan.
 */
export function WhatIf({ types, run, clock, tz }: Props) {
  const [o, setO] = useState<WhatIfOptions>(load);
  const [firm, setFirm] = useState('all');
  const [rows, setRows] = useState<WhatIfRow[] | null>(null);
  const [ranAt, setRanAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);
  const firms = useMemo(() => [...new Set(types.map((t) => (t.custom ? 'Your account types' : t.firm)))], [types]);
  const set = (patch: Partial<WhatIfOptions>) => {
    const next = { ...o, ...patch };
    setO(next);
    try {
      localStorage.setItem('fg.whatif', JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const go = () => {
    setBusy(true);
    // Let the button repaint before the (synchronous) simulation.
    window.setTimeout(() => {
      const chosen = types.filter((t) => firm === 'all' || (t.custom ? 'Your account types' : t.firm) === firm);
      const r = run(chosen, o);
      setEmpty(r === null);
      setRows(r);
      setRanAt(clock);
      setBusy(false);
    }, 20);
  };
  const best = rows?.[0];

  return (
    <div className="whatif">
      <h3>Compare account types</h3>
      <p className="muted small">
        Your base-account trades from the first one to now, copied into each account type and run under its rules: pass, activate the funded account, buy a new
        evaluation when one fails, and take payouts as soon as they are allowed.
      </p>
      <div className="props-bar">
        <select value={firm} onChange={(e) => setFirm(e.target.value)} aria-label="Firm">
          <option value="all">All account types</option>
          {firms.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <label className="inline-opt">
          <input type="checkbox" checked={o.autoActivate} onChange={(e) => set({ autoActivate: e.target.checked })} />
          Activate when passed
        </label>
        <label className="inline-opt">
          <input type="checkbox" checked={o.autoRebuy} onChange={(e) => set({ autoRebuy: e.target.checked })} />
          Rebuy when failed
        </label>
        <label className="inline-opt">
          <input type="checkbox" checked={o.autoPayout} onChange={(e) => set({ autoPayout: e.target.checked })} />
          Take payouts
        </label>
        <label className="inline-opt" title="Coupon on evaluation fees">
          Coupon
          <input className="mult" type="number" min={0} max={100} value={Math.round(o.evalDiscount * 100)} onChange={(e) => set({ evalDiscount: Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100 })} />%
        </label>
        <label className="inline-opt" title="Contracts per base contract">
          ×
          <input className="mult" type="number" min={1} max={50} value={o.multiplier} onChange={(e) => set({ multiplier: Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))) })} />
        </label>
        <button className="primary-sm" onClick={go} disabled={busy}>
          {busy ? 'Running…' : rows ? 'Run again' : 'Run'}
        </button>
        {rows && ranAt !== clock && <span className="muted small">The replay moved on since this run.</span>}
      </div>
      {empty && <p className="empty">Place some trades first: the comparison replays your base-account trades.</p>}
      {rows && rows.length > 0 && (
        <>
          {best && (
            <p className="whatif-best">
              Best: <b>{best.type.name}</b> with <b className={cls(best.net)}>{money(best.net, true)}</b> net ({best.payouts} payout{best.payouts === 1 ? '' : 's'},{' '}
              {money(best.fees)} in fees).
            </p>
          )}
          <table className="whatif-table">
            <thead>
              <tr>
                <th>Account type</th>
                <th title="Evaluations bought">Evals</th>
                <th>Passed</th>
                <th title="Funded accounts opened (failed / closed)">Funded</th>
                <th>Payouts</th>
                <th>Paid to you</th>
                <th>Fees</th>
                <th>Net</th>
                <th>First pass</th>
                <th>First payout</th>
                <th title="Orders refused by the account type (contract limit, paused day, after the close)">Refused</th>
                <th>Now</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.type.id} className={r === best ? 'best' : ''}>
                  <td>{r.type.name}</td>
                  <td>{r.evals}</td>
                  <td>{r.passed}</td>
                  <td>
                    {r.funded}
                    {r.funded > 0 && (
                      <small className="muted">
                        {' '}
                        ({r.fundedFailed} failed{r.fundedClosed ? `, ${r.fundedClosed} closed` : ''})
                      </small>
                    )}
                  </td>
                  <td>{r.payouts}</td>
                  <td className={r.paid ? 'up' : ''}>{money(r.paid)}</td>
                  <td className={r.fees ? 'down' : ''}>{money(-r.fees)}</td>
                  <td className={cls(r.net)}>
                    <b>{money(r.net, true)}</b>
                  </td>
                  <td>{day(r.firstPass, tz)}</td>
                  <td>{day(r.firstPayout, tz)}</td>
                  <td>{r.rejected || ''}</td>
                  <td className="muted">{r.now}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Same trades and fills as your base account. Each type applies its own rules, so an order above its contract limit is refused. In real trading you would
            size to each account&apos;s rules, so treat this as a comparison, not a forecast.
          </p>
        </>
      )}
    </div>
  );
}
