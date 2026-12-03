import { ReactNode, useMemo, useState } from 'react';
import { PROP_PRESETS } from '@fundedgym/engine';
import type { DllMode, DrawdownKind, PhaseRules, PropPreset, ScalingTier } from '@fundedgym/engine';
import { Icons } from './icons';

interface Props {
  types: PropPreset[];
  onSave: (custom: PropPreset[]) => Promise<void>;
  onClose: () => void;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'type';

/**
 * Account types: the built-in firms (from their own rule pages) and the user's own. Every type
 * is editable: editing a firm's type saves the user's version under the same id, which replaces
 * the firm's until "Reset to the firm's rules". "Duplicate" makes a separate type.
 */
export function AccountTypesDialog({ types, onSave, onClose }: Props) {
  /** Everything the user saved: own types and edits of built-in ones (same id as the built-in). */
  const [custom, setCustom] = useState<PropPreset[]>(() => clone(types.filter((t) => t.custom)));
  const builtIn = PROP_PRESETS;
  const isBuiltInId = (id: string) => builtIn.some((b) => b.id === id);
  const own = custom.filter((t) => !isBuiltInId(t.id));
  const [selId, setSelId] = useState<string>(custom[0]?.id ?? builtIn[0]?.id ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const sel = custom.find((t) => t.id === selId) ?? builtIn.find((t) => t.id === selId) ?? null;
  const editable = true;
  const editedIds = new Set(custom.filter((t) => isBuiltInId(t.id)).map((t) => t.id));

  const firms = useMemo(() => {
    const m = new Map<string, PropPreset[]>();
    for (const t of builtIn) {
      if (!m.has(t.firm)) m.set(t.firm, []);
      m.get(t.firm)!.push(t);
    }
    return [...m.entries()];
  }, [builtIn]);

  const duplicate = (src: PropPreset) => {
    const base = `custom-${slug(src.name)}`;
    let id = base;
    for (let n = 2; [...custom, ...builtIn].some((t) => t.id === id); n++) id = `${base}-${n}`;
    const copy: PropPreset = { ...clone(src), id, name: `${src.name} (copy)`, custom: true, edited: false, verified: `Copied from ${src.name}. Edited by you.` };
    setCustom((c) => [copy, ...c]);
    setSelId(id);
    setDirty(true);
  };

  const update = (fn: (t: PropPreset) => void) => {
    setCustom((current) => {
      // The first change to a firm's type starts the user's version of it.
      const b = builtIn.find((x) => x.id === selId);
      const list = current.some((t) => t.id === selId) || !b ? current : [{ ...clone(b), custom: true, edited: true, verified: `${b.verified} Edited by you.` }, ...current];
      return list.map((t) => {
        if (t.id !== selId) return t;
        const next = clone(t);
        fn(next);
        return next;
      });
    });
    setDirty(true);
  };

  const resetToFirm = (id: string) => {
    setCustom((c) => c.filter((t) => t.id !== id));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(custom);
      setDirty(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !dirty && onClose()}>
      <div className="modal types-modal" role="dialog" aria-modal="true" aria-label="Account types">
        <header className="modal-head plain">
          <h2>Account types</h2>
          <button className="icon-btn" title="Close" onClick={() => (!dirty || window.confirm('Discard unsaved changes?')) && onClose()}>
            {Icons.close}
          </button>
        </header>
        <div className="types-body">
          <nav className="types-list">
            <h3>Your account types</h3>
            {own.length === 0 && <p className="muted small">None yet. Duplicate a firm's type to make your own.</p>}
            {own.map((t) => (
              <button key={t.id} className={`type-item ${t.id === selId ? 'on' : ''}`} onClick={() => setSelId(t.id)}>
                {t.name}
              </button>
            ))}
            {firms.map(([firm, list]) => (
              <section key={firm}>
                <h3>{firm}</h3>
                {list.map((t) => (
                  <button key={t.id} className={`type-item ${t.id === selId ? 'on' : ''}`} onClick={() => setSelId(t.id)}>
                    {(custom.find((c) => c.id === t.id) ?? t).name.replace(`${firm} `, '')}
                    {editedIds.has(t.id) && <span className="edited-badge" title="You changed this type's rules">edited</span>}
                  </button>
                ))}
              </section>
            ))}
          </nav>
          <div className="types-form">
            {sel ? (
              <TypeForm
                t={sel}
                editable={editable}
                update={update}
                onDuplicate={() => duplicate(sel)}
                builtIn={isBuiltInId(sel.id)}
                edited={editedIds.has(sel.id)}
                onReset={() => window.confirm(`Put ${sel.name} back to the firm's rules? Your changes to it are removed.`) && resetToFirm(sel.id)}
                onDelete={() => {
                if (!window.confirm(`Delete ${sel.name}? Sessions that already use it keep their copy of the rules.`)) return;
                setCustom((c) => c.filter((x) => x.id !== sel.id));
                setSelId(builtIn[0]?.id ?? '');
                setDirty(true);
              }} />
            ) : (
              <p className="empty">Select an account type.</p>
            )}
          </div>
        </div>
        {error && <div className="modal-error">{error}</div>}
        <footer className="modal-foot between">
          <span className="muted small">Accounts you already opened keep the rules they were opened with.</span>
          <div>
            <button onClick={() => (!dirty || window.confirm('Discard unsaved changes?')) && onClose()}>Close</button>
            <button className="primary" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

// ---- the form ----------------------------------------------------------------------------

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="tf-field" title={hint}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** A number input; empty means null when `nullable`. */
function Num({ value, onChange, disabled, nullable, step = 1, suffix }: { value: number | null; onChange: (v: number | null) => void; disabled: boolean; nullable?: boolean; step?: number; suffix?: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? '' : String(value));
  return (
    <span className="num">
      <input
        type="number"
        step={step}
        value={shown}
        disabled={disabled}
        placeholder={nullable ? 'none' : ''}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim();
          if (t === '') {
            if (nullable) onChange(null);
            return;
          }
          const v = Number(t);
          if (Number.isFinite(v)) onChange(v);
        }}
        onBlur={() => setText(null)}
      />
      {suffix && <i>{suffix}</i>}
    </span>
  );
}

function TypeForm({
  t,
  editable,
  update,
  onDuplicate,
  onDelete,
  onReset,
  builtIn,
  edited,
}: {
  t: PropPreset;
  editable: boolean;
  update: (fn: (t: PropPreset) => void) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReset: () => void;
  builtIn: boolean;
  edited: boolean;
}) {
  const d = !editable;
  return (
    <div className="type-form" key={t.id}>
      <div className="tf-head">
        <input className="tf-name" value={t.name} onChange={(e) => update((x) => void (x.name = e.target.value))} aria-label="Name" />
        {edited && <span className="edited-badge">edited</span>}
        <div className="grow" />
        <button onClick={onDuplicate}>Duplicate</button>
        {builtIn ? (
          edited && (
            <button className="danger-text" onClick={onReset} title="Remove your changes and use the rules as read from the firm">
              Reset to the firm's rules
            </button>
          )
        ) : (
          <button className="danger-text" onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
      <p className="verified">{t.verified}</p>
      {builtIn && !edited && <p className="muted small">From the firm's published rules. Firms change them: edit any value here and your version is used from then on (Reset brings the firm's rules back).</p>}

      <h4>Account and fees</h4>
      <div className="tf-grid">
        <Field label="Firm">
          <input value={t.firm} disabled={d} onChange={(e) => update((x) => void (x.firm = e.target.value))} />
        </Field>
        <Field label="Account size">
          <Num value={t.accountSize} disabled={d} onChange={(v) => update((x) => void (x.accountSize = v ?? x.accountSize))} />
        </Field>
        <Field label="Evaluation fee" hint="List price; add a coupon when you open the account">
          <Num value={t.evalFee} step={0.01} disabled={d} onChange={(v) => update((x) => void (x.evalFee = v ?? 0))} />
        </Field>
        <Field label="Fee re-bills every 30 days">
          <input type="checkbox" checked={t.evalFeeMonthly} disabled={d} onChange={(e) => update((x) => void (x.evalFeeMonthly = e.target.checked))} />
        </Field>
        <Field label="Activation fee (funded)">
          <Num value={t.activationFee} step={0.01} disabled={d} onChange={(v) => update((x) => void (x.activationFee = v ?? 0))} />
        </Field>
        <Field label="Commission / side / contract">
          <Num value={t.commissionPerSide} step={0.01} disabled={d} onChange={(v) => update((x) => void (x.commissionPerSide = v ?? 0))} />
        </Field>
        <Field label="Max funded accounts at once" hint="Across this firm">
          <Num value={t.maxFunded} nullable disabled={d} onChange={(v) => update((x) => void (x.maxFunded = v))} />
        </Field>
        <Field label="Sold straight to funded" hint="No evaluation: the price above buys a funded account (LucidDirect, Tradeify Lightning)">
          <input type="checkbox" checked={Boolean(t.noEval)} disabled={d} onChange={(e) => update((x) => void (x.noEval = e.target.checked))} />
        </Field>
        <Field label="Flat by (exchange time)" hint="HH:MM. Open positions are closed then and new orders refused until the next session">
          <input value={t.flatBy ?? ''} placeholder="none" disabled={d} onChange={(e) => update((x) => void (x.flatBy = e.target.value.trim() || null))} />
        </Field>
      </div>

      <h4>Evaluation</h4>
      <div className="tf-grid">
        <Field label="Profit target">
          <Num value={t.target} disabled={d} onChange={(v) => update((x) => void (x.target = v ?? 0))} />
        </Field>
        <Field label="Minimum trading days">
          <Num value={t.minDays} disabled={d} onChange={(v) => update((x) => void (x.minDays = v ?? 0))} />
        </Field>
        <Field label="Access period (days)">
          <Num value={t.evalExpiryDays} nullable disabled={d} onChange={(v) => update((x) => void (x.evalExpiryDays = v))} />
        </Field>
        <Field label="Target counts" hint="Apex reviews the target at the close of the day">
          <select value={t.passCheck} disabled={d} onChange={(e) => update((x) => void (x.passCheck = e.target.value as PropPreset['passCheck']))}>
            <option value="instant">As soon as it is reached</option>
            <option value="close">At the day's close</option>
          </select>
        </Field>
        <Field label="Days to activate after passing">
          <Num value={t.activationWindowDays} nullable disabled={d} onChange={(v) => update((x) => void (x.activationWindowDays = v))} />
        </Field>
      </div>
      <PhaseForm r={t.eval} disabled={d} onChange={(fn) => update((x) => fn(x.eval))} />

      <h4>Funded account</h4>
      <PhaseForm r={t.funded} disabled={d} onChange={(fn) => update((x) => fn(x.funded))} funded />

      <h4>Payouts</h4>
      <div className="tf-grid">
        <Field label="Qualifying days per payout">
          <Num value={t.payout.qualifyingDays} disabled={d} onChange={(v) => update((x) => void (x.payout.qualifyingDays = v ?? 0))} />
        </Field>
        <Field label="Min profit for a qualifying day">
          <Num value={t.payout.minDayProfit} disabled={d} onChange={(v) => update((x) => void (x.payout.minDayProfit = v ?? 0))} />
        </Field>
        <Field label="Minimum payout">
          <Num value={t.payout.minAmount} disabled={d} onChange={(v) => update((x) => void (x.payout.minAmount = v ?? 0))} />
        </Field>
        <Field label="Safety net (profit kept)" hint="Profit above the starting balance that must stay after a payout">
          <Num value={t.payout.safetyNet} disabled={d} onChange={(v) => update((x) => void (x.payout.safetyNet = v ?? 0))} />
        </Field>
        <Field label="Your share">
          <Num value={Math.round(t.payout.split * 100)} disabled={d} suffix="%" onChange={(v) => update((x) => void (x.payout.split = Math.max(0, Math.min(100, v ?? 100)) / 100))} />
        </Field>
        <Field label="Maximum payouts" hint="The account closes after the last one">
          <Num value={t.payout.maxPayouts} nullable disabled={d} onChange={(v) => update((x) => void (x.payout.maxPayouts = v))} />
        </Field>
        <Field label="Max share of profit per payout" hint="e.g. 50%: a payout is at most half the profit above the start. Empty: no limit">
          <Num value={t.payout.maxPctOfProfit == null ? null : Math.round(t.payout.maxPctOfProfit * 100)} nullable disabled={d} suffix="%" onChange={(v) => update((x) => void (x.payout.maxPctOfProfit = v === null ? null : v / 100))} />
        </Field>
        <Field label="Profit goal per cycle" hint="Profit needed since the last payout, by payout number, comma separated; the last repeats (Lucid / Lightning). 0.01 = any net profit">
          <NumList value={t.payout.minCycleProfit ?? []} disabled={d} onChange={(v) => update((x) => void (x.payout.minCycleProfit = v.length ? v : null))} />
        </Field>
        <Field label="Profit needed to request" hint="Profit above the start before a payout can be requested; the payout may then go below it (Tradeify Growth). Empty: none">
          <Num value={t.payout.minBalance ?? null} nullable disabled={d} onChange={(v) => update((x) => void (x.payout.minBalance = v))} />
        </Field>
        <Field label="From the 2nd payout: × cycle profit" hint="A payout is at most this multiple of the profit made since the last one (Tradeify Select Daily: 2). Empty: no limit">
          <Num value={t.payout.maxCycleMultiple ?? null} nullable step={0.5} disabled={d} onChange={(v) => update((x) => void (x.payout.maxCycleMultiple = v))} />
        </Field>
        <Field label="A payout locks the drawdown" hint="The threshold jumps to its final level (start + where it stops trailing) on a payout (Topstep, Lucid, Tradeify)">
          <input type="checkbox" checked={Boolean(t.payout.payoutLocksFloor || t.payout.floorToStartAfterPayout)} disabled={d} onChange={(e) => update((x) => void ((x.payout.payoutLocksFloor = e.target.checked), (x.payout.floorToStartAfterPayout = undefined)))} />
        </Field>
        <Field label="Caps per payout" hint="Comma separated, in order; the last repeats">
          <input
            value={t.payout.caps.join(', ')}
            disabled={d}
            onChange={(e) =>
              update((x) => void (x.payout.caps = e.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)))
            }
          />
        </Field>
      </div>

      <h4>Inactivity (funded)</h4>
      <div className="tf-grid">
        <Field label="Close if fewer than">
          <Num value={t.inactivity?.minDays ?? null} nullable disabled={d} suffix="days" onChange={(v) => update((x) => void (x.inactivity = v === null ? null : { windowDays: x.inactivity?.windowDays ?? 30, minProfit: x.inactivity?.minProfit ?? 50, minDays: v }))} />
        </Field>
        <Field label="with a profit of at least">
          <Num value={t.inactivity?.minProfit ?? null} disabled={d || !t.inactivity} onChange={(v) => update((x) => void (x.inactivity && (x.inactivity.minProfit = v ?? 0)))} />
        </Field>
        <Field label="in a rolling window of">
          <Num value={t.inactivity?.windowDays ?? null} disabled={d || !t.inactivity} suffix="days" onChange={(v) => update((x) => void (x.inactivity && (x.inactivity.windowDays = v ?? 30)))} />
        </Field>
      </div>

      <h4>Notes</h4>
      <textarea className="tf-notes" value={t.notes} disabled={d} onChange={(e) => update((x) => void (x.notes = e.target.value))} />
    </div>
  );
}

function PhaseForm({ r, disabled: d, onChange, funded }: { r: PhaseRules; disabled: boolean; onChange: (fn: (r: PhaseRules) => void) => void; funded?: boolean }) {
  const set = (fn: (r: PhaseRules) => void) => onChange(fn);
  return (
    <>
      <div className="tf-grid">
        <Field label="Max drawdown">
          <Num value={r.maxDrawdown} disabled={d} onChange={(v) => set((x) => void (x.maxDrawdown = v ?? 0))} />
        </Field>
        <Field label="Drawdown type">
          <select value={r.drawdown} disabled={d} onChange={(e) => set((x) => void (x.drawdown = e.target.value as DrawdownKind))}>
            <option value="intraday">Trails intraday equity (open profit counts)</option>
            <option value="eod">Trails the end-of-day balance</option>
            <option value="static">Static</option>
          </select>
        </Field>
        <Field label="Stops trailing at start +" hint="Empty: trails forever">
          <Num value={r.trailStopsAt} nullable disabled={d} onChange={(v) => set((x) => void (x.trailStopsAt = v))} />
        </Field>
        <Field label="Consistency (best day under)" hint="Empty: no rule">
          <Num value={r.consistencyPct === null ? null : Math.round(r.consistencyPct * 100)} nullable disabled={d} suffix="%" onChange={(v) => set((x) => void (x.consistencyPct = v === null ? null : v / 100))} />
        </Field>
        <Field label="Daily loss limit">
          <Num value={r.dailyLossLimit} nullable disabled={d} onChange={(v) => set((x) => void (x.dailyLossLimit = v))} />
        </Field>
        <Field label="When it is hit">
          <select value={r.dllMode} disabled={d} onChange={(e) => set((x) => void (x.dllMode = e.target.value as DllMode))}>
            <option value="none">No daily loss limit</option>
            <option value="lockout-cut">Close the position, pause the day</option>
            <option value="lockout">Pause new orders, let the trade run</option>
            <option value="fail">Hard breach: account fails</option>
          </select>
        </Field>
        <Field label="Max contracts">
          <Num value={r.maxContracts} nullable disabled={d} onChange={(v) => set((x) => void (x.maxContracts = v))} />
        </Field>
        <Field label="Best day AT the limit passes" hint={'On for "at or below" (Topstep, Lucid, Tradeify); off for "under" (Apex)'}>
          <input type="checkbox" checked={Boolean(r.consistencyInclusive)} disabled={d} onChange={(e) => set((x) => void (x.consistencyInclusive = e.target.checked))} />
        </Field>
        {funded && (
          <>
            <Field label="Consistency by payout #" hint="Comma separated %, e.g. 20, 25, 30 (Tradeify Lightning); the last repeats. Empty: the single value above">
              <NumList
                value={(r.consistencyByPayout ?? []).map((v) => Math.round(v * 100))}
                disabled={d}
                onChange={(v) => set((x) => void (x.consistencyByPayout = v.length ? v.map((n) => n / 100) : null))}
              />
            </Field>
            <Field label="Daily loss limit grows to" hint="Lucid's LucidScale: this % of the best end-of-day profit, once that profit is above the next value. Empty: fixed">
              <Num value={r.dllScalePct == null ? null : Math.round(r.dllScalePct * 100)} nullable disabled={d} suffix="%" onChange={(v) => set((x) => void (x.dllScalePct = v === null ? null : v / 100))} />
            </Field>
            <Field label="…once best day-end profit is above">
              <Num value={r.dllScaleAfter ?? null} nullable disabled={d || r.dllScalePct == null} onChange={(v) => set((x) => void (x.dllScaleAfter = v))} />
            </Field>
          </>
        )}
      </div>
      {funded && <Tiers tiers={r.scaling} disabled={d} onChange={(t) => set((x) => void (x.scaling = t))} />}
    </>
  );
}

function Tiers({ tiers, disabled: d, onChange }: { tiers: ScalingTier[] | null; disabled: boolean; onChange: (t: ScalingTier[] | null) => void }) {
  const list = tiers ?? [];
  const edit = (i: number, patch: Partial<ScalingTier>) => onChange(list.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="tiers">
      <div className="tiers-head">
        <b>Scaling levels</b>
        <span className="muted small">Set by the profit at the previous close; each level replaces max contracts and the daily loss limit.</span>
      </div>
      {list.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Level</th>
              <th>From profit</th>
              <th>Max contracts</th>
              <th>Daily loss limit</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <Num value={t.minProfit} disabled={d} onChange={(v) => edit(i, { minProfit: v ?? 0 })} />
                </td>
                <td>
                  <Num value={t.maxContracts} disabled={d} onChange={(v) => edit(i, { maxContracts: v ?? 1 })} />
                </td>
                <td>
                  <Num value={t.dailyLossLimit} nullable disabled={d} onChange={(v) => edit(i, { dailyLossLimit: v })} />
                </td>
                <td>{!d && <button className="icon-x" onClick={() => onChange(list.filter((_, j) => j !== i).length ? list.filter((_, j) => j !== i) : null)}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!d && (
        <button
          onClick={() => {
            const last = list.at(-1);
            onChange([...list, { minProfit: last ? last.minProfit + 1000 : 0, maxContracts: last?.maxContracts ?? 1, dailyLossLimit: last?.dailyLossLimit ?? null }]);
          }}
        >
          Add level
        </button>
      )}
    </div>
  );
}

/** A comma-separated list of numbers. */
function NumList({ value, onChange, disabled }: { value: number[]; onChange: (v: number[]) => void; disabled: boolean }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      value={text ?? value.join(', ')}
      disabled={disabled}
      placeholder="none"
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0));
      }}
      onBlur={() => setText(null)}
    />
  );
}
