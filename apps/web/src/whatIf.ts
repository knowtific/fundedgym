/**
 * "What if I had traded these trades on another account type?"
 *
 * Replays the base account's actions (every one copied, × multiplier) through a fresh account of
 * each type, from the first trade to the replay clock, with the lifecycle run the way a trader
 * would run it: pass → activate the funded account, fail → buy another evaluation, payout as
 * soon as one is allowed. Same bars, same fill rules, same firm rules as the live accounts.
 *
 * Caveat shown in the UI: the trades are the ones taken under the base account's (lack of) rules;
 * a trader on a 2-contract account would not have placed a 4-contract order. Orders above an
 * account's limit are rejected, exactly as the firm would.
 */
import { Bar, normalizePreset, PropAccount, PropPreset, TradeEvent, TradingError } from '@fundedgym/engine';

export interface WhatIfOptions {
  autoActivate: boolean;
  autoRebuy: boolean;
  autoPayout: boolean;
  /** Coupon on evaluation fees, 0–1. */
  evalDiscount: number;
  /** Contracts per base contract. */
  multiplier: number;
  /** Safety valve: stop buying evaluations after this many per type. */
  maxEvals: number;
}

export const DEFAULT_WHAT_IF: WhatIfOptions = { autoActivate: true, autoRebuy: true, autoPayout: true, evalDiscount: 0, multiplier: 1, maxEvals: 200 };

export interface WhatIfRow {
  type: PropPreset;
  evals: number;
  passed: number;
  funded: number;
  /** Funded accounts that failed (drawdown), closed (inactivity / last payout) or are still live. */
  fundedFailed: number;
  fundedClosed: number;
  payouts: number;
  paid: number;
  fees: number;
  net: number;
  /** Orders the account type refused (contract limit, paused day, after the close). */
  rejected: number;
  firstPass: number | null;
  firstPayout: number | null;
  /** The newest account at the end: what you would be holding now. */
  now: string;
}

export interface WhatIfInput {
  bars: (i: number) => Bar;
  dayOf: (i: number) => number;
  minuteOf: (i: number) => number;
  /** Bar index range: the first trade's bar to the clock. */
  from: number;
  to: number;
  events: TradeEvent[];
  config: { pointValue: number; tickSize: number; slippageTicks: number; commissionPerSide: number; contractWeight?: number };
}

function mirror(ev: TradeEvent, m: number): TradeEvent {
  if (m === 1) return ev;
  if (ev.kind === 'order') return { ...ev, qty: ev.qty * m };
  if (ev.kind === 'close' && ev.qty !== undefined) return { ...ev, qty: ev.qty * m };
  return ev;
}

export function simulateType(type: PropPreset, input: WhatIfInput, o: WhatIfOptions): WhatIfRow {
  const preset = normalizePreset(type);
  const { bars, dayOf, minuteOf, from, to, events, config } = input;
  const byTime = new Map<number, TradeEvent[]>();
  for (const e of events) {
    if (!byTime.has(e.t)) byTime.set(e.t, []);
    byTime.get(e.t)!.push(mirror(e, o.multiplier));
  }
  const accounts: Array<{ pa: PropAccount; handled: boolean }> = [];
  const row: WhatIfRow = {
    type,
    evals: 0,
    passed: 0,
    funded: 0,
    fundedFailed: 0,
    fundedClosed: 0,
    payouts: 0,
    paid: 0,
    fees: 0,
    net: 0,
    rejected: 0,
    firstPass: null,
    firstPayout: null,
    now: '',
  };
  const open = (wanted: 'eval' | 'funded', i: number) => {
    // A straight-to-funded type is bought as a funded account (and counted as an account bought).
    const phase = preset.noEval ? 'funded' : wanted;
    if (preset.noEval && wanted === 'eval') {
      if (row.evals >= o.maxEvals) return;
      row.evals++;
    }
    if (phase === 'eval') {
      if (row.evals >= o.maxEvals) return;
      row.evals++;
    } else {
      const live = accounts.filter((a) => a.pa.phase === 'funded' && (a.pa.status === 'active' || a.pa.status === 'locked')).length;
      if (preset.maxFunded !== null && live >= preset.maxFunded) return;
      row.funded++;
    }
    const pa = new PropAccount(preset, phase, bars(i).t, { ...config, evalDiscount: o.evalDiscount });
    pa.begin(bars(i), dayOf(i), minuteOf(i));
    accounts.push({ pa, handled: false });
  };

  open('eval', from);
  for (let i = from; i <= to; i++) {
    const bar = bars(i);
    if (i > from) for (const a of accounts) a.pa.onBar(bar, dayOf(i), minuteOf(i));
    // Lifecycle, once per account when it ends.
    for (const a of [...accounts]) {
      if (a.handled) continue;
      const { pa } = a;
      const st = pa.status;
      if (pa.phase === 'eval' && st === 'passed') {
        a.handled = true;
        row.passed++;
        row.firstPass ??= pa.passedAt;
        if (o.autoActivate) open('funded', i);
        else if (o.autoRebuy) open('eval', i);
      } else if (st === 'blown' || st === 'expired' || st === 'closed') {
        a.handled = true;
        if (pa.phase === 'funded') {
          if (st === 'blown') row.fundedFailed++;
          else row.fundedClosed++;
        }
        if (o.autoRebuy) open('eval', i);
      }
    }
    // Payouts are requested after the session: on the first bar of the next trading day, before
    // any trading (and at the end of the replay), never in the middle of a day.
    const payouts = () => {
      if (!o.autoPayout) return;
      for (const a of accounts) {
        if (a.pa.phase === 'funded' && a.pa.payoutBlocker() === null) {
          a.pa.apply({ kind: 'payout', t: bar.t });
          row.firstPayout ??= bar.t;
        }
      }
    };
    if (i > from && dayOf(i) !== dayOf(i - 1)) payouts();
    for (const e of byTime.get(bar.t) ?? []) {
      for (const a of accounts) {
        if (a.pa.status !== 'active' && a.pa.status !== 'locked') continue;
        try {
          a.pa.apply(e);
        } catch (err) {
          if (!(err instanceof TradingError)) throw err;
          if (e.kind === 'order') row.rejected++;
        }
      }
    }
    if (i === to) payouts();
  }
  for (const { pa } of accounts) {
    row.fees += pa.fees;
    row.payouts += pa.payouts.length;
    row.paid += pa.payouts.reduce((s, p) => s + p.received, 0);
  }
  row.net = row.paid - row.fees;
  const last = accounts.at(-1)?.pa;
  row.now = last ? `${last.phase === 'eval' ? 'Evaluation' : 'Funded'} ${last.status}` : '';
  return row;
}

/** Every type, best net first. */
export function simulateTypes(types: PropPreset[], input: WhatIfInput, o: WhatIfOptions): WhatIfRow[] {
  return types.map((t) => simulateType(t, input, o)).sort((a, b) => b.net - a.net);
}
