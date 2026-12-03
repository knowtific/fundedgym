/**
 * Parity with an independent Python prop-firm simulator (prop_firms.py, kept outside this repo).
 *
 * scripts/parity/run_prop_firms.py runs synthetic trade streams through prop_firms.simulate()
 * for each rule set in scripts/parity/scenarios.json and stores the totals in
 * fixtures/prop-parity.json. Here the SAME trades are replayed bar by bar through FundedGym's
 * engine (PropAccount + the "compare account types" lifecycle: pass → funded, fail → new
 * evaluation, payout as soon as allowed), and the totals must match.
 *
 * Each trade is one contract: an entry bar, then an exit bar whose range runs from the entry to
 * the exit price, so the worst open P&L equals the closed result. That is the one case where a
 * trade-level simulator and a bar-level one must agree. Each day starts with an idle bar, so a
 * payout becomes possible before the day's first trade, as prop_firms.py pays at the close.
 */
import { describe, expect, it } from 'vitest';
import { Bar, PropPreset, TradeEvent } from '@fundedgym/engine';
import { simulateType } from '../src/whatIf';
import scenarios from '../../../scripts/parity/scenarios.json';
import fixture from './fixtures/prop-parity.json';

type Scenario = (typeof scenarios.scenarios)[number] & {
  noEval?: boolean;
  consistencyInclusive?: boolean;
  eval: { dllScalePct?: number; dllScaleAfter?: number };
  funded: { dllScalePct?: number; dllScaleAfter?: number };
};
type Trade = { date: string; pnl: number };

const NQ = { pointValue: 20, tickSize: 0.25, slippageTicks: 0, commissionPerSide: 0 };
const P = 20_000;

function preset(s: Scenario): PropPreset {
  const phase = (p: Scenario['eval']) => ({
    maxDrawdown: s.maxDrawdown,
    drawdown: s.drawdown as 'intraday' | 'eod' | 'static',
    trailStopsAt: s.trailStopsAt,
    dailyLossLimit: p.dll,
    dllMode: p.dllMode as 'none' | 'lockout' | 'lockout-cut' | 'fail',
    consistencyPct: p.consistency,
    maxContracts: null,
    scaling: null,
    consistencyInclusive: s.consistencyInclusive ?? false,
    dllScalePct: p.dllScalePct ?? null,
    dllScaleAfter: p.dllScaleAfter ?? null,
  });
  return {
    id: s.id,
    firm: 'Parity',
    name: s.id,
    accountSize: 50_000,
    evalFee: s.evalFee,
    evalFeeMonthly: false,
    activationFee: s.activationFee,
    target: s.target,
    minDays: s.minDays,
    evalExpiryDays: s.evalExpiryDays,
    passCheck: 'instant',
    activationWindowDays: null,
    eval: phase(s.eval),
    funded: phase(s.funded),
    payout: { ...s.payout, caps: s.payout.caps },
    inactivity: null,
    flatBy: null,
    maxFunded: null,
    commissionPerSide: 0,
    noEval: s.noEval ?? false,
    verified: '',
    notes: '',
  };
}

/** Bars and events for a trade stream (see the file comment). */
function replay(trades: Trade[]) {
  const bars: Bar[] = [];
  const day: number[] = [];
  const minute: number[] = [];
  const events: TradeEvent[] = [];
  const byDate = new Map<string, number[]>();
  for (const t of trades) {
    if (!byDate.has(t.date)) byDate.set(t.date, []);
    byDate.get(t.date)!.push(t.pnl);
  }
  const dates = [...byDate.keys()];
  // One idle day after the last, so the last day closes (payouts, qualifying days).
  const last = new Date(`${dates.at(-1)}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + 1);
  dates.push(last.toISOString().slice(0, 10));
  for (const date of dates) {
    const t0 = Date.parse(`${date}T14:30:00Z`);
    const key = Number(date.replaceAll('-', ''));
    let k = 0;
    const push = (o: number, h: number, l: number, c: number) => {
      bars.push({ t: t0 + k * 60_000, o, h, l, c });
      day.push(key);
      minute.push(570 + k);
      k++;
      return bars.at(-1)!.t;
    };
    push(P, P, P, P); // idle: payouts and day roll happen here
    for (const pnl of byDate.get(date) ?? []) {
      const x = P + pnl / NQ.pointValue;
      events.push({ kind: 'order', t: push(P, P, P, P), id: `o${events.length}`, side: 'buy', type: 'market', qty: 1 });
      events.push({ kind: 'close', t: push(P, Math.max(P, x), Math.min(P, x), x) });
      push(x, x, x, x);
    }
  }
  return {
    bars: (i: number) => bars[i],
    dayOf: (i: number) => day[i],
    minuteOf: (i: number) => minute[i],
    from: 0,
    to: bars.length - 1,
    events,
    config: NQ,
  };
}

/** For debugging a mismatch: the same replay and preset outside the test. */
export const __test = { replay: (t: Trade[]) => replay(t), preset: (s: Scenario) => preset(s) };

const OPTIONS = { autoActivate: true, autoRebuy: true, autoPayout: true, evalDiscount: 0, multiplier: 1, maxEvals: 1000 };

describe('prop rules match prop_firms.py', () => {
  const streams = fixture.streams as Trade[][];
  for (const s of scenarios.scenarios as Scenario[]) {
    const expected = (fixture.expected as Record<string, Array<Record<string, unknown>>>)[s.id];
    it(`${s.id}: ${s.about}`, () => {
      const got = streams.map((trades) => {
        const r = simulateType(preset(s), replay(trades), OPTIONS);
        return { evals: r.evals, passed: r.passed, fundedFailed: r.fundedFailed, payouts: r.payouts, fees: r.fees, paid: r.paid };
      });
      // Counts must be equal; money to the cent (Python rounds half to even, JS half up).
      const want = expected.map(({ evals, passed, fundedFailed, payouts, fees, paid }) => ({ evals, passed, fundedFailed, payouts, fees, paid }));
      const cents = (v: number) => Math.round(v * 100);
      const near = (a: number, b: number) => (Math.abs(cents(a) - cents(b)) <= 1 ? b : a);
      const aligned = got.map((g, i) => ({ ...g, fees: near(g.fees, want[i].fees as number), paid: near(g.paid, want[i].paid as number) }));
      // prop_firms.py counts a straight-to-funded purchase as a passed evaluation; FundedGym does not.
      const noPass = (rows: Array<Record<string, unknown>>) => (s.noEval ? rows.map((r) => ({ ...r, passed: null })) : rows);
      expect(noPass(aligned)).toEqual(noPass(want));
    });
  }
});
