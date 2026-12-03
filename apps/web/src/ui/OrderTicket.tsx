import type { BreakEvenRule, SymbolSpec, TrailRule } from '@fundedgym/engine';
import type { TradeAction } from '../replay';

export type DistUnit = 'pts' | 'ticks' | 'usd';
/** How the quantity is chosen: fixed contracts, or as many as a dollar / percent risk allows. */
export type Sizing = 'contracts' | 'usd' | 'pct';

export interface TicketState {
  side: 'buy' | 'sell';
  type: 'market' | 'limit' | 'stop';
  qty: number;
  /** Limit/stop price as typed. */
  price: string;
  slOn: boolean;
  sl: number;
  tpOn: boolean;
  tp: number;
  unit: DistUnit;
  sizing: Sizing;
  riskUsd: number;
  riskPct: number;
  /** Auto break-even: at +beTrigger move the stop to entry + beOffset (ticket units). */
  beOn: boolean;
  beTrigger: number;
  beOffset: number;
  /** Trailing stop: trailDist behind the best price, once the trade is +trailStart. */
  trailOn: boolean;
  trailDist: number;
  trailStart: number;
  /** Shift+B / Shift+S and the other trading keys. */
  hotkeys: boolean;
}

export const DEFAULT_TICKET: TicketState = {
  side: 'buy',
  type: 'market',
  qty: 1,
  price: '',
  slOn: true,
  sl: 25,
  tpOn: true,
  tp: 50,
  unit: 'pts',
  sizing: 'contracts',
  riskUsd: 500,
  riskPct: 1,
  beOn: false,
  beTrigger: 25,
  beOffset: 0,
  trailOn: false,
  trailDist: 25,
  trailStart: 0,
  hotkeys: true,
};

type Spec = Pick<SymbolSpec, 'tickSize' | 'pointValue'>;

/** Converts a stop/target distance in the chosen unit to a price distance. */
export function toPriceDistance(v: number, unit: DistUnit, spec: Spec, qty: number) {
  if (unit === 'ticks') return v * spec.tickSize;
  if (unit === 'usd') return v / (Math.max(1, qty) * spec.pointValue);
  return v;
}

const roundTick = (p: number, tick: number) => Math.round(p / tick) * tick;
/** A distance on the tick grid, at least one tick. */
const distTick = (d: number, tick: number) => Math.max(tick, roundTick(d, tick));

/**
 * Contracts the "$" unit is measured against. With risk sizing the quantity is the output, so
 * "$" distances are per contract there (otherwise the stop and the size would define each other).
 */
const unitQty = (t: TicketState) => (t.sizing === 'contracts' ? t.qty : 1);

export interface SizeResult {
  qty: number;
  /** Dollars lost if the stop fills (no slippage, no commission), or null without a stop. */
  risk: number | null;
  /** The dollar risk the sizing aimed for (risk modes). */
  budget: number | null;
  error: string | null;
}

/**
 * Quantity for an order whose stop is `stopDist` points away. Risk sizing rounds DOWN, so the
 * real risk never exceeds the budget; below one contract it refuses rather than over-risk.
 */
export function sizeOrder(t: TicketState, spec: Spec, stopDist: number | null, balance: number): SizeResult {
  const perContract = stopDist !== null && stopDist > 0 ? stopDist * spec.pointValue : null;
  if (t.sizing === 'contracts') return { qty: t.qty, risk: perContract !== null ? perContract * t.qty : null, budget: null, error: null };
  const budget = t.sizing === 'usd' ? t.riskUsd : (balance * t.riskPct) / 100;
  if (perContract === null) return { qty: 0, risk: null, budget, error: 'Risk sizing needs a stop loss' };
  const qty = Math.floor(budget / perContract + 1e-9);
  if (qty < 1) return { qty: 0, risk: null, budget, error: `${usd(budget)} risk is less than 1 contract at this stop (${usd(perContract)})` };
  return { qty, risk: qty * perContract, budget, error: null };
}

/** The ticket's break-even and trailing rules as price distances (null when off). */
export function ticketManagement(t: TicketState, spec: Spec, qty: number): { trail: TrailRule | null; be: BreakEvenRule | null } {
  const q = t.sizing === 'contracts' ? qty : 1;
  const d = (v: number) => toPriceDistance(v, t.unit, spec, q);
  return {
    trail: t.trailOn && t.trailDist > 0 ? { distance: distTick(d(t.trailDist), spec.tickSize), start: roundTick(d(t.trailStart), spec.tickSize) } : null,
    be: t.beOn && t.beTrigger > 0 ? { trigger: distTick(d(t.beTrigger), spec.tickSize), offset: roundTick(d(t.beOffset), spec.tickSize) } : null,
  };
}

/** Break-even offset in points for the "move stop to break-even" button and Shift+E. */
export function ticketBeOffset(t: TicketState, spec: Spec, qty: number) {
  return roundTick(toPriceDistance(t.beOffset, t.unit, spec, t.sizing === 'contracts' ? qty : 1), spec.tickSize);
}

export type TicketOrder = { action: Extract<TradeAction, { kind: 'order' }>; size: SizeResult } | { error: string };

/** Order (+ bracket + stop management) the ticket describes at reference price `ref`. */
export function ticketOrder(t: TicketState, side: 'buy' | 'sell', type: TicketState['type'], ref: number, spec: SymbolSpec, id: string, balance: number): TicketOrder {
  const dir = side === 'buy' ? 1 : -1;
  const uq = unitQty(t);
  const slDist = t.slOn ? toPriceDistance(t.sl, t.unit, spec, uq) : null;
  const size = sizeOrder(t, spec, slDist, balance);
  if (size.error) return { error: size.error };
  const sl = slDist !== null ? roundTick(ref - dir * slDist, spec.tickSize) : null;
  const tp = t.tpOn ? roundTick(ref + dir * toPriceDistance(t.tp, t.unit, spec, uq), spec.tickSize) : null;
  const m = ticketManagement(t, spec, size.qty);
  const base = { kind: 'order' as const, id, side, qty: size.qty, sl, tp, ...(m.trail ? { trail: m.trail } : {}), ...(m.be ? { be: m.be } : {}) };
  return { action: type === 'market' ? { ...base, type } : { ...base, type, price: ref }, size };
}

export const newOrderId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const usd = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const UNIT_LABEL: Record<DistUnit, string> = { pts: 'pts', ticks: 'ticks', usd: '$' };

interface Props {
  ticket: TicketState;
  onChange: (t: TicketState) => void;
  spec: SymbolSpec;
  last: number | null;
  /** Base account balance, for risk-% sizing. */
  balance: number;
  fmt: (p: number) => string;
  onPlace: (a: TradeAction) => void;
  onClose: () => void;
  onShortcuts: () => void;
}

/** Right-hand order panel, in the spirit of TradingView's order ticket. */
export function OrderTicket({ ticket: t, onChange, spec, last, balance, fmt, onPlace, onClose, onShortcuts }: Props) {
  const set = (patch: Partial<TicketState>) => onChange({ ...t, ...patch });
  const ref = t.type === 'market' ? last : Number(t.price);
  const valid = ref !== null && Number.isFinite(ref) && ref > 0 && t.qty >= 1;
  const dir = t.side === 'buy' ? 1 : -1;
  const uq = unitQty(t);
  const slDist = toPriceDistance(t.sl, t.unit, spec, uq);
  const tpDist = toPriceDistance(t.tp, t.unit, spec, uq);
  const size = sizeOrder(t, spec, t.slOn ? slDist : null, balance);
  const qty = size.error ? 0 : size.qty;
  const risk = t.slOn && qty ? slDist * qty * spec.pointValue : null;
  const reward = t.tpOn && qty ? tpDist * qty * spec.pointValue : null;
  const step = (d: number) => {
    const base = Number(t.price) || last || 0;
    set({ price: fmtPlain(roundTick(base + d * spec.tickSize, spec.tickSize)) });
  };
  const label =
    `${t.side === 'buy' ? 'Buy' : 'Sell'} ${qty || '—'} ${spec.symbol} ` +
    (t.type === 'market' ? '@ MKT' : `${t.type === 'limit' ? 'LMT' : 'STP'} @ ${valid ? fmt(ref!) : '—'}`);
  const setSizing = (s: Sizing) => set({ sizing: s, ...(s !== 'contracts' ? { slOn: true } : {}) });
  const u = UNIT_LABEL[t.unit];

  return (
    <aside className="ticket">
      <header className="ticket-head">
        <span>
          {spec.symbol} <span className="muted">· Order</span>
        </span>
        <button className="icon-btn" title="Hide order panel" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="side-toggle">
        <button className={`sell ${t.side === 'sell' ? 'on' : ''}`} onClick={() => set({ side: 'sell' })}>
          <span>Sell</span>
          <b>{last !== null ? fmt(last) : '—'}</b>
        </button>
        <button className={`buy ${t.side === 'buy' ? 'on' : ''}`} onClick={() => set({ side: 'buy' })}>
          <span>Buy</span>
          <b>{last !== null ? fmt(last) : '—'}</b>
        </button>
      </div>
      <div className="seg">
        {(['market', 'limit', 'stop'] as const).map((ty) => (
          <button
            key={ty}
            className={t.type === ty ? 'on' : ''}
            onClick={() => set({ type: ty, price: ty !== 'market' && !t.price && last !== null ? fmtPlain(last) : t.price })}
          >
            {ty[0].toUpperCase() + ty.slice(1)}
          </button>
        ))}
      </div>
      {t.type !== 'market' && (
        <label className="field">
          <span>{t.type === 'limit' ? 'Limit price' : 'Stop price'}</span>
          <div className="stepper">
            <button onClick={() => step(-1)}>−</button>
            <input value={t.price} onChange={(e) => set({ price: e.target.value })} inputMode="decimal" />
            <button onClick={() => step(1)}>+</button>
          </div>
        </label>
      )}
      <div className="field">
        <span>Size by</span>
        <span className="seg" role="group" aria-label="Size by">
            {(
              [
                ['contracts', 'Contracts'],
                ['usd', 'Risk $'],
                ['pct', 'Risk %'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={t.sizing === k ? 'on' : ''} onClick={() => setSizing(k)} title={k === 'contracts' ? 'A fixed number of contracts' : k === 'usd' ? 'As many contracts as a dollar risk to the stop allows' : 'As many contracts as a % of the account balance allows'}>
                {l}
              </button>
            ))}
        </span>
        {t.sizing === 'contracts' ? (
          <div className="stepper">
            <button onClick={() => set({ qty: Math.max(1, t.qty - 1) })}>−</button>
            <input value={t.qty} aria-label="Contracts" onChange={(e) => set({ qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} inputMode="numeric" />
            <button onClick={() => set({ qty: t.qty + 1 })}>+</button>
          </div>
        ) : (
          <>
            <div className="stepper">
              <button onClick={() => (t.sizing === 'usd' ? set({ riskUsd: Math.max(0, t.riskUsd - 50) }) : set({ riskPct: Math.max(0, round2(t.riskPct - 0.25)) }))}>−</button>
              <input
                aria-label={t.sizing === 'usd' ? 'Risk in dollars' : 'Risk in percent of balance'}
                value={t.sizing === 'usd' ? t.riskUsd : t.riskPct}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value) || 0);
                  set(t.sizing === 'usd' ? { riskUsd: v } : { riskPct: v });
                }}
                inputMode="decimal"
              />
              <button onClick={() => (t.sizing === 'usd' ? set({ riskUsd: t.riskUsd + 50 }) : set({ riskPct: round2(t.riskPct + 0.25) }))}>+</button>
            </div>
            <span className={`size-out ${size.error ? 'warn' : ''}`}>
              {size.error ??
                `${size.qty} contract${size.qty === 1 ? '' : 's'} · risk ${usd(size.risk!)}${t.sizing === 'pct' ? ` of ${usd(size.budget!)} (${t.riskPct}% of ${usd(balance)})` : ` of ${usd(size.budget!)}`}`}
            </span>
          </>
        )}
      </div>
      <div className="field">
        <span className="row-between">
          <span>Distances in</span>
          <select value={t.unit} onChange={(e) => set({ unit: e.target.value as DistUnit })}>
            <option value="pts">points</option>
            <option value="ticks">ticks</option>
            <option value="usd">{t.sizing === 'contracts' ? '$ (whole position)' : '$ (per contract)'}</option>
          </select>
        </span>
      </div>
      <BracketRow
        label="Stop loss"
        on={t.slOn}
        locked={t.sizing !== 'contracts'}
        value={t.sl}
        onToggle={(v) => set({ slOn: v })}
        onValue={(v) => set({ sl: v })}
        price={valid && t.slOn ? fmt(roundTick(ref! - dir * slDist, spec.tickSize)) : ''}
        money={risk !== null ? `−${usd(risk)}` : ''}
        cls="down"
      />
      <BracketRow
        label="Take profit"
        on={t.tpOn}
        value={t.tp}
        onToggle={(v) => set({ tpOn: v })}
        onValue={(v) => set({ tp: v })}
        price={valid && t.tpOn ? fmt(roundTick(ref! + dir * tpDist, spec.tickSize)) : ''}
        money={reward !== null ? `+${usd(reward)}` : ''}
        cls="up"
      />
      {risk !== null && reward !== null && risk > 0 && <div className="rr">Risk : reward = 1 : {(reward / risk).toFixed(2)}</div>}
      <div className="manage">
        <div className="manage-title">Manage the stop</div>
        <div className={`mrow ${t.beOn ? '' : 'off'}`}>
          <label className="check" title="Once the trade is this far in profit, move the stop to entry (plus the offset). Happens once.">
            <input type="checkbox" checked={t.beOn} onChange={(e) => set({ beOn: e.target.checked })} />
            Break-even at +
          </label>
          <input className="num" aria-label="Break-even trigger" value={t.beTrigger} disabled={!t.beOn} onChange={(e) => set({ beTrigger: Math.max(0, Number(e.target.value) || 0) })} inputMode="decimal" />
          <span className="unit">{u}</span>
          <span className="mlabel">stop to entry +</span>
          <input className="num" aria-label="Break-even offset" value={t.beOffset} disabled={!t.beOn} onChange={(e) => set({ beOffset: Math.max(0, Number(e.target.value) || 0) })} inputMode="decimal" />
          <span className="unit">{u}</span>
        </div>
        <div className={`mrow ${t.trailOn ? '' : 'off'}`}>
          <label className="check" title="The stop follows the best price at this distance, never moving back. Checked bar by bar.">
            <input type="checkbox" checked={t.trailOn} onChange={(e) => set({ trailOn: e.target.checked })} />
            Trailing stop
          </label>
          <input className="num" aria-label="Trailing distance" value={t.trailDist} disabled={!t.trailOn} onChange={(e) => set({ trailDist: Math.max(0, Number(e.target.value) || 0) })} inputMode="decimal" />
          <span className="unit">{u}</span>
          <span className="mlabel">start after +</span>
          <input className="num" aria-label="Trailing start" value={t.trailStart} disabled={!t.trailOn} onChange={(e) => set({ trailStart: Math.max(0, Number(e.target.value) || 0) })} inputMode="decimal" />
          <span className="unit">{u}</span>
        </div>
      </div>
      <button
        className={`place ${t.side}`}
        disabled={!valid || !qty}
        onClick={() => {
          const o = ticketOrder(t, t.side, t.type, ref!, spec, newOrderId(), balance);
          if ('action' in o) onPlace(o.action);
        }}
      >
        {label}
      </button>
      <label className="check hotkeys" title="Shift+B buy, Shift+S sell, Shift+C close, Shift+F flatten, Shift+E break-even, Shift+T trailing stop">
        <input type="checkbox" checked={t.hotkeys} onChange={(e) => set({ hotkeys: e.target.checked })} />
        Keyboard trading (Shift+B / Shift+S …)
      </label>
      <p className="hint">
        Market orders fill at the current bar's close. Limits and stops fill from the next bar.{' '}
        <button className="link" onClick={onShortcuts}>
          Keyboard shortcuts (?)
        </button>
      </p>
    </aside>
  );
}

function BracketRow(p: {
  label: string;
  on: boolean;
  /** Risk sizing needs the stop: it cannot be switched off. */
  locked?: boolean;
  value: number;
  onToggle: (v: boolean) => void;
  onValue: (v: number) => void;
  price: string;
  money: string;
  cls: string;
}) {
  return (
    <div className={`bracket ${p.on ? '' : 'off'}`}>
      <label className="check" title={p.locked ? 'Risk sizing needs a stop loss' : undefined}>
        <input type="checkbox" checked={p.on} disabled={p.locked} onChange={(e) => p.onToggle(e.target.checked)} />
        {p.label}
      </label>
      <input className="num" aria-label={p.label} value={p.value} disabled={!p.on} onChange={(e) => p.onValue(Math.max(0, Number(e.target.value) || 0))} inputMode="decimal" />
      <span className="bracket-out">
        <span>{p.price}</span>
        <span className={p.cls}>{p.money}</span>
      </span>
    </div>
  );
}

function fmtPlain(p: number) {
  return String(Number(p.toFixed(6)));
}

const round2 = (v: number) => Math.round(v * 100) / 100;
