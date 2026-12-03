import { describe, expect, it } from 'vitest';
import { normalizePreset, PropAccount, PropAction, PropPreset, PROP_BY_ID, PROP_PRESETS, rebuildProp } from '../src/prop.js';
import { Bar, TradingError } from '../src/trading.js';

// NQ: $20 per point, so the $2,000 drawdown is 100 points. $2 per side, no slippage.
const NQ = { pointValue: 20, tickSize: 0.25, slippageTicks: 0, commissionPerSide: 2 };
const DAY = 86_400_000;
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c });

const APEX = PROP_BY_ID.get('apex-50k-intraday')!;
/** Apex 50K Intraday with the time-based rules switched off, so each test isolates one rule. */
const preset = (over: Partial<PropPreset> = {}): PropPreset => ({
  ...APEX,
  evalFee: 0,
  activationFee: 0,
  passCheck: 'instant',
  flatBy: null,
  inactivity: null,
  ...over,
});

/** A prop account opened on a flat bar at `price`, trading day 1. */
function open(p: PropPreset, phase: 'eval' | 'funded' = 'eval', price = 100) {
  const pa = new PropAccount(p, phase, 0, NQ);
  pa.begin(bar(0, price, price, price, price), 1);
  return pa;
}

const buy = (t = 0, extra: object = {}): PropAction => ({ kind: 'order', t, id: `o${t}`, side: 'buy', type: 'market', qty: 1, ...extra });

describe('drawdown threshold', () => {
  it('intraday: trails the equity peak and liquidates at the exact threshold price', () => {
    const pa = open(preset());
    pa.apply(buy()); // long 100, balance 49,998
    pa.onBar(bar(1, 100, 150, 100, 150), 1); // equity peak 50,998 → threshold 48,998
    expect(pa.floor()).toBe(48_998);
    pa.onBar(bar(2, 150, 150, 40, 45), 1);
    expect(pa.status).toBe('blown');
    const [t] = pa.acc.state.trades;
    expect(t).toMatchObject({ exit: 50, exitReason: 'liquidation' });
    expect(pa.acc.state.balance).toBe(48_996); // threshold less the exit commission
  });

  it('a bar that rallies and dips is judged against the threshold before its own new high', () => {
    const pa = open(preset());
    pa.apply(buy());
    pa.onBar(bar(1, 100, 160, 40, 100), 1); // +60 and −60 points in one bar
    expect(pa.status).toBe('active');
    expect(pa.floor()).toBe(49_198); // the peak still counts for later bars
  });

  it('the threshold never moves down, and stops trailing at start + trailStopsAt (Apex PA: +$100)', () => {
    const pa = open(preset(), 'funded');
    pa.apply(buy());
    pa.onBar(bar(1, 100, 300, 100, 300), 1); // +$4,000
    expect(pa.floor()).toBe(50_100);
    const ev = open(preset()); // Apex evaluation on Tradovate: trails forever
    ev.apply(buy());
    ev.onBar(bar(1, 100, 240, 100, 140), 1);
    expect(ev.floor()).toBe(50_798);
  });

  it('a nearer stop-loss exits first, as an ordinary stop', () => {
    const pa = open(preset());
    pa.apply(buy(0, { sl: 80 }));
    pa.onBar(bar(1, 100, 100, 30, 40), 1);
    expect(pa.status).toBe('active');
    expect(pa.acc.state.trades[0]).toMatchObject({ exit: 80, exitReason: 'sl' });
  });

  it('a gap through the threshold liquidates at the open', () => {
    const pa = open(preset(), 'eval', 200); // threshold level 100.25
    pa.apply(buy());
    pa.onBar(bar(1, 90, 95, 80, 85), 1);
    expect(pa.status).toBe('blown');
    expect(pa.acc.state.trades[0].exit).toBe(90);
  });

  it('end of day: the threshold only moves on the closing balance of a day', () => {
    const pa = open(preset({ eval: { ...APEX.eval, drawdown: 'eod' } }));
    pa.apply(buy());
    pa.onBar(bar(1, 100, 180, 100, 120), 1); // +80 points intraday, closes +20
    expect(pa.floor()).toBe(48_000);
    pa.onBar(bar(2, 120, 120, 120, 120), 2); // day 1 closed at 50,398
    expect(pa.floor()).toBe(48_398);
  });

  it('static threshold never moves', () => {
    const pa = open(preset({ eval: { ...APEX.eval, drawdown: 'static' } }));
    pa.apply(buy());
    pa.onBar(bar(1, 100, 200, 100, 200), 1);
    expect(pa.floor()).toBe(48_000);
  });
});

describe('daily loss limit', () => {
  it('Apex PA: closes at exactly −$1,000 and pauses trading until the next session', () => {
    const pa = open(preset(), 'funded');
    pa.apply(buy());
    pa.onBar(bar(1, 100, 100, 30, 35), 1);
    expect(pa.status).toBe('locked');
    expect(pa.acc.state.trades[0]).toMatchObject({ exit: 50.25, exitReason: 'dll' });
    expect(() => pa.apply(buy(1))).toThrow(TradingError);
    pa.onBar(bar(2, 35, 36, 34, 35), 2);
    expect(pa.status).toBe('active');
    expect(() => pa.apply(buy(2))).not.toThrow();
  });

  it('lockout without a cut lets the open trade run but blocks new entries', () => {
    const pa = open(preset({ eval: { ...APEX.eval, dailyLossLimit: 1000, dllMode: 'lockout' } }));
    pa.apply(buy());
    pa.onBar(bar(1, 100, 100, 48, 49), 1);
    expect(pa.status).toBe('locked');
    expect(pa.acc.state.position).not.toBeNull();
    expect(() => pa.apply(buy(1))).toThrow(/Locked/);
    expect(() => pa.apply({ kind: 'flatten', t: 1 })).not.toThrow();
  });

  it('a hard-breach limit fails the account', () => {
    const pa = open(preset({ funded: { ...APEX.funded, scaling: null, dailyLossLimit: 1000, dllMode: 'fail' } }), 'funded');
    pa.apply(buy());
    pa.onBar(bar(1, 100, 100, 30, 35), 1);
    expect(pa.status).toBe('blown');
  });

  it('Apex EOD evaluation has a $1,000 limit; the Intraday evaluation has none', () => {
    const eod = open({ ...PROP_BY_ID.get('apex-50k-eod')!, flatBy: null, passCheck: 'instant' });
    eod.apply(buy());
    eod.onBar(bar(1, 100, 100, 45, 50), 1);
    expect(eod.status).toBe('locked');
    const intra = open(preset());
    intra.apply(buy());
    intra.onBar(bar(1, 100, 100, 45, 50), 1);
    expect(intra.status).toBe('active');
  });
});

describe('contracts and scaling', () => {
  it('rejects an order above the contract limit without failing the account', () => {
    const pa = open(preset()); // evaluation: 6 contracts
    pa.apply(buy(0, { qty: 4 }));
    expect(() => pa.apply(buy(0, { qty: 3 }))).toThrow(/more than 6 contracts/);
    expect(pa.status).toBe('active');
    expect(pa.acc.state.position!.qty).toBe(4);
  });

  it('PA levels follow the previous close: contracts and daily loss limit grow with profit', () => {
    const pa = open(preset(), 'funded');
    expect([pa.tier, pa.maxContracts, pa.dailyLossLimit]).toEqual([1, 2, 1000]);
    expect(() => pa.apply(buy(0, { qty: 3 }))).toThrow(/more than 2/);
    pa.apply(buy(0, { qty: 2, tp: 140 }));
    pa.onBar(bar(1, 100, 141, 100, 140), 1); // +$1,592
    expect(pa.tier).toBe(1); // levels change at the close only
    pa.onBar(bar(2, 140, 140, 140, 140), 2);
    expect([pa.tier, pa.maxContracts, pa.dailyLossLimit]).toEqual([2, 3, 1000]);
    pa.apply(buy(2, { qty: 2, tp: 180 }));
    pa.onBar(bar(3, 140, 181, 140, 180), 2); // +$1,596 → $3,188
    pa.onBar(bar(4, 180, 180, 180, 180), 3);
    expect([pa.tier, pa.maxContracts, pa.dailyLossLimit]).toEqual([3, 4, 2000]);
    expect(pa.log.filter((l) => l.kind === 'tier')).toHaveLength(2);
  });
});

describe('evaluation', () => {
  it('passes when flat with the target banked (instant check)', () => {
    const pa = open(preset());
    pa.apply(buy(0, { tp: 251 }));
    pa.onBar(bar(1, 100, 260, 100, 255), 1); // +151 points = $3,016 net
    expect(pa.status).toBe('passed');
    expect(pa.passedAt).toBe(1);
  });

  it('Apex reviews the target at the close: a give-back before the close means no pass', () => {
    const p = preset({ passCheck: 'close' });
    const won = open(p);
    won.apply(buy(0, { tp: 251 }));
    won.onBar(bar(1, 100, 260, 100, 255), 1);
    expect(won.status).toBe('active');
    won.onBar(bar(2, 255, 255, 255, 255), 2);
    expect(won.status).toBe('passed');
    expect(won.passedAt).toBe(1);

    const lost = open(p);
    lost.apply(buy(0, { tp: 251 }));
    lost.onBar(bar(1, 100, 260, 100, 255), 1);
    lost.apply({ kind: 'order', t: 1, id: 's', side: 'sell', type: 'market', qty: 1, tp: 245 });
    lost.onBar(bar(2, 255, 270, 255, 262), 1); // the short loses back below the target
    lost.apply({ kind: 'flatten', t: 2 });
    lost.onBar(bar(3, 262, 262, 262, 262), 2);
    expect(lost.status).toBe('active');
  });

  it('min trading days and the consistency rule defer, never fail, a pass', () => {
    const topstep = PROP_BY_ID.get('topstep50')!;
    // A 50% rule checked at once (Topstep's own is now 55%, judged at the close).
    const pa = open({ ...topstep, evalFee: 0, passCheck: 'instant', eval: { ...topstep.eval, consistencyPct: 0.5 } });
    pa.apply(buy(0, { tp: 251 }));
    pa.onBar(bar(1, 100, 260, 100, 255), 1); // $3,016 in one day: 1 day, and 100% of profit
    expect(pa.status).toBe('active');
    pa.onBar(bar(2, 255, 255, 255, 255), 2);
    pa.apply(buy(2, { tp: 400 }));
    pa.onBar(bar(3, 255, 410, 255, 400), 2); // day 2: +$2,896 → best day 51% of $5,912
    expect(pa.status).toBe('active');
    pa.onBar(bar(4, 400, 400, 400, 400), 3);
    pa.apply(buy(4, { tp: 410 }));
    pa.onBar(bar(5, 400, 411, 400, 410), 3); // day 3: +$196 → best day 49.4%
    expect(pa.status).toBe('passed');
  });

  it('expires after the access period', () => {
    const pa = open(preset());
    pa.onBar(bar(29 * DAY, 100, 100, 100, 100), 30);
    expect(pa.status).toBe('active');
    pa.onBar(bar(30 * DAY, 100, 100, 100, 100), 31);
    expect(pa.status).toBe('expired');
  });

  it('Topstep re-bills its fee every 30 days; a coupon discounts the evaluation fee', () => {
    const pa = new PropAccount(PROP_BY_ID.get('topstep50')!, 'eval', 0, NQ);
    expect(pa.fees).toBe(49);
    pa.onBar(bar(30 * DAY, 100, 100, 100, 100), 31);
    expect(pa.fees).toBe(98);
    const apex = new PropAccount(APEX, 'eval', 0, { ...NQ, evalDiscount: 0.9 });
    expect(apex.fees).toBeCloseTo(24.9);
    expect(new PropAccount(APEX, 'funded', 0, { ...NQ, evalDiscount: 0.9 }).fees).toBe(119);
  });
});

describe('flat by the close (Apex 4:59 PM ET)', () => {
  it('closes an open position at 16:59 and refuses new orders until the next session', () => {
    const pa = open(preset({ flatBy: '16:59' }));
    pa.apply(buy());
    pa.onBar(bar(1, 101, 102, 100, 101), 1, 16 * 60 + 58);
    expect(pa.acc.state.position).not.toBeNull();
    pa.onBar(bar(2, 103, 104, 102, 103), 1, 16 * 60 + 59);
    expect(pa.acc.state.position).toBeNull();
    expect(pa.acc.state.trades[0]).toMatchObject({ exit: 103, exitReason: 'flatten' });
    expect(() => pa.apply(buy(2))).toThrow(/No new orders after 16:59/);
    pa.onBar(bar(3, 103, 103, 103, 103), 2, 18 * 60);
    expect(() => pa.apply(buy(3))).not.toThrow();
  });
});

describe('funded payouts', () => {
  /** Funded Apex 50K Intraday with `days` winning days of +$596 (30 points less $4 commission). */
  function fundedWith(days: number, p: PropPreset = preset()) {
    const pa = open(p, 'funded');
    let t = 1;
    let px = 100;
    for (let d = 1; d <= days; d++) {
      pa.onBar(bar(t++, px, px, px, px), d);
      pa.apply(buy(t - 1, { tp: px + 30 }));
      pa.onBar(bar(t++, px, px + 31, px, px + 30), d);
      px += 30;
    }
    pa.onBar(bar(t++, px, px, px, px), days + 1); // closes the last day
    return pa;
  }

  it('needs the qualifying days, then pays the capped amount above the safety net', () => {
    expect(fundedWith(4).payoutBlocker()).toMatch(/4\/5 qualifying days/);
    const pa = fundedWith(5); // balance 52,980
    expect(pa.payoutBlocker()).toBeNull();
    expect(pa.payoutAmount()).toBeCloseTo(52_980 - 52_100);
    pa.apply({ kind: 'payout', t: 100 });
    expect(pa.payouts).toHaveLength(1);
    expect(pa.acc.state.balance).toBe(52_100);
    expect(pa.qualifyingDays).toBe(0);
    expect(pa.net).toBeCloseTo(880);
    expect(pa.floor()).toBe(50_100); // a payout does not move the threshold
    expect(() => pa.apply({ kind: 'payout', t: 101 })).toThrow(TradingError);
  });

  it('a mid-day payout: the day so far belongs to the old period, the rest to the new one', () => {
    const pa = fundedWith(5); // day 6 is open, balance 52,980
    pa.apply(buy(50, { tp: 280 })); // the helper left the price at 250
    pa.onBar(bar(51, 250, 281, 250, 280), 6); // +$596 before the payout
    pa.apply({ kind: 'payout', t: 51 });
    expect(pa.payouts[0].amount).toBeCloseTo(53_576 - 52_100);
    pa.apply(buy(51, { tp: 285 }));
    pa.onBar(bar(52, 280, 286, 280, 285), 6); // +$96 after it
    pa.onBar(bar(53, 285, 285, 285, 285), 7); // closes day 6: $692 on the day, $96 in the new period
    expect(pa.qualifyingDays).toBe(0); // $96 < $200, although the whole day made $692
  });

  it('caps a payout at a share of the profit (Topstep: 50% of the balance)', () => {
    const pa = fundedWith(5, preset({ payout: { ...APEX.payout, safetyNet: 0, caps: [5000], maxPctOfProfit: 0.5 } }));
    expect(pa.payoutAmount()).toBeCloseTo(2980 * 0.5);
  });

  it('can move the threshold to the starting balance at the first payout (Topstep: MLL to $0)', () => {
    const funded = { ...APEX.funded, maxDrawdown: 4000, trailStopsAt: null, scaling: null, dailyLossLimit: null, dllMode: 'none' as const, consistencyPct: null };
    const pa = fundedWith(5, preset({ funded, payout: { ...APEX.payout, safetyNet: 0, caps: [1000], floorToStartAfterPayout: true } }));
    expect(pa.floor()).toBeLessThan(50_000);
    pa.apply({ kind: 'payout', t: 100 });
    expect(pa.floor()).toBe(50_000);
  });

  it('the consistency rule blocks a payout when one day dominates', () => {
    const pa = open(preset(), 'funded');
    pa.apply(buy(0, { tp: 230, qty: 1 }));
    pa.onBar(bar(1, 100, 231, 100, 230), 1); // one big day of +$2,596
    for (let d = 2; d <= 6; d++) {
      pa.onBar(bar(d * 10, 230, 230, 230, 230), d);
      pa.apply(buy(d * 10, { tp: 241 }));
      pa.onBar(bar(d * 10 + 1, 230, 242, 230, 241), d);
      pa.apply({ kind: 'order', t: d * 10 + 1, id: `s${d}`, side: 'sell', type: 'market', qty: 1, tp: 230 });
      pa.onBar(bar(d * 10 + 2, 241, 241, 229, 230), d);
    }
    expect(pa.payoutBlocker()).toMatch(/Consistency/);
  });

  it('closes after the inactivity window without two $50 days', () => {
    const pa = fundedWith(1, preset({ inactivity: { windowDays: 30, minDays: 2, minProfit: 50 } }));
    for (let d = 3; d <= 32; d++) pa.onBar(bar(d * DAY, 130, 130, 130, 130), d);
    expect(pa.status).toBe('closed');
    expect(pa.log.at(-1)!.text).toMatch(/inactivity/);
  });
});

describe('rebuild', () => {
  it('replaying the actions over the bars reproduces the account exactly', () => {
    const bars = [bar(0, 100, 100, 100, 100), bar(60_000, 100, 150, 100, 150), bar(120_000, 150, 150, 40, 45), bar(180_000, 45, 46, 44, 45)];
    const days = [1, 1, 1, 2];
    const live = new PropAccount(preset(), 'eval', 0, NQ);
    live.begin(bars[0], 1);
    const actions: PropAction[] = [buy(0)];
    live.apply(actions[0]);
    for (let i = 1; i < bars.length; i++) live.onBar(bars[i], days[i]);
    const re = rebuildProp(() => new PropAccount(preset(), 'eval', 0, NQ), actions, (i) => bars[i], (t) => t / 60_000, (i) => days[i], 3);
    expect(re.status).toBe(live.status);
    expect(re.acc.state.balance).toBe(live.acc.state.balance);
    expect(re.log.map((l) => l.kind)).toEqual(live.log.map((l) => l.kind));
  });
});

describe('presets', () => {
  it('Apex: 4 sizes × Intraday/EOD × Standard/No Activation Fee, matching Apex help-center tables', () => {
    const apex = PROP_PRESETS.filter((p) => p.firm === 'Apex');
    expect(apex).toHaveLength(16);
    const a100 = PROP_BY_ID.get('apex-100k-eod')!;
    expect([a100.target, a100.eval.maxDrawdown, a100.eval.dailyLossLimit, a100.eval.maxContracts]).toEqual([6000, 3000, 1500, 8]);
    expect(a100.payout).toMatchObject({ minDayProfit: 300, safetyNet: 3100, caps: [2000, 2500, 2500, 3000, 4000, 4000] });
    expect(a100.funded.scaling!.at(-1)).toEqual({ minProfit: 10_000, maxContracts: 6, dailyLossLimit: 3500 });
    expect(PROP_BY_ID.get('apex-50k-intraday-naf')!.activationFee).toBe(0);
  });

  it('every preset is self-consistent', () => {
    for (const p of PROP_PRESETS) {
      // Straight-to-funded types have no target; LucidDaily pays everything above its buffer (no cap).
      if (!p.noEval) expect(p.target).toBeGreaterThan(0);
      expect(p.funded.maxDrawdown).toBeGreaterThan(0);
      if (p.id.startsWith('lucid-daily')) expect(p.payout.caps).toEqual([]);
      else expect(p.payout.caps.length).toBeGreaterThan(0);
      expect(normalizePreset(p)).toEqual(p);
    }
  });
});

describe('Phase 3 rules (Lucid, Tradeify, Topstep)', () => {
  /** Funded account of `p` after `days` winning days of +$596 (as fundedWith above), next day open. */
  function funded(days: number, p: PropPreset) {
    const pa = open(p, 'funded');
    let t = 1;
    let px = 100;
    for (let d = 1; d <= days; d++) {
      pa.onBar(bar(t++, px, px, px, px), d);
      pa.apply(buy(t - 1, { tp: px + 30 }));
      pa.onBar(bar(t++, px, px + 31, px, px + 30), d);
      px += 30;
    }
    pa.onBar(bar(t++, px, px, px, px), days + 1);
    return { pa, t, px, day: days + 1 };
  }
  const plain = (payout: Partial<PropPreset['payout']>, funded: Partial<PropPreset['funded']> = {}) =>
    preset({
      funded: { ...APEX.funded, scaling: null, dailyLossLimit: null, dllMode: 'none', consistencyPct: null, trailStopsAt: 100, ...funded },
      payout: { ...APEX.payout, safetyNet: 0, caps: [10_000], minAmount: 100, ...payout },
    });

  it('LucidScale: the daily loss limit becomes 60% of the best end-of-day profit past the trail balance', () => {
    const { pa } = funded(1, plain({}, { dailyLossLimit: 1200, dllMode: 'lockout-cut', dllScalePct: 0.6, dllScaleAfter: 2100 }));
    pa.peakEodProfit = 2000;
    expect(pa.dailyLossLimit).toBe(1200);
    pa.peakEodProfit = 3000;
    expect(pa.dailyLossLimit).toBe(1800);
  });

  it('profit goal per payout cycle (Lucid / Tradeify Lightning)', () => {
    expect(funded(5, plain({ minCycleProfit: [5000] })).pa.payoutBlocker()).toMatch(/Profit goal: \$2,980 of \$5,000/);
    expect(funded(5, plain({ minCycleProfit: [2000] })).pa.payoutBlocker()).toBeNull();
  });

  it('minimum balance to request (Tradeify Growth) gates the request, not the amount', () => {
    expect(funded(5, plain({ minBalance: 3500 })).pa.payoutBlocker()).toMatch(/Balance must reach \$53,500/);
    const ok = funded(5, plain({ minBalance: 2500 })).pa;
    expect(ok.payoutBlocker()).toBeNull();
    expect(ok.payoutAmount()).toBeCloseTo(2980);
  });

  it('from the 2nd payout, at most 2× the profit since the last one (Tradeify Select Daily)', () => {
    const { pa, t, px, day } = funded(5, plain({ qualifyingDays: 0, caps: [1000, 5000], maxCycleMultiple: 2 }));
    expect(pa.payoutAmount()).toBe(1000); // the first payout is not limited by the multiple
    pa.apply({ kind: 'payout', t });
    pa.apply(buy(t, { tp: px + 30 }));
    pa.onBar(bar(t + 1, px, px + 31, px, px + 30), day);
    pa.onBar(bar(t + 2, px + 30, px + 30, px + 30, px + 30), day + 1);
    expect(pa.payoutAmount()).toBeCloseTo(2 * 596);
  });

  it('consistency at exactly the limit passes when the firm says "at or below", and the limit can change by payout', () => {
    // Five equal days: the best is exactly 20% of the total.
    const atOrBelow = funded(5, plain({}, { consistencyPct: 0.3, consistencyByPayout: [0.2, 0.25, 0.3], consistencyInclusive: true })).pa;
    expect(atOrBelow.payoutConsistency).toBe(0.2);
    expect(atOrBelow.payoutBlocker()).toBeNull();
    const under = funded(5, plain({}, { consistencyPct: 0.2 })).pa;
    expect(under.payoutBlocker()).toMatch(/under 20%/);
  });

  it('a payout locks the floor at start + the trail stop; a straight-to-funded account charges its price', () => {
    const { pa } = funded(5, plain({ payoutLocksFloor: true }, { maxDrawdown: 4000, trailStopsAt: 100 }));
    expect(pa.floor()).toBeLessThan(50_100);
    pa.apply({ kind: 'payout', t: 100 });
    expect(pa.floor()).toBe(50_100);
    const direct = new PropAccount({ ...preset({ evalFee: 520, activationFee: 0 }), noEval: true }, 'funded', 0, NQ);
    expect(direct.fees).toBe(520);
    expect(direct.log.find((l) => l.kind === 'fee')!.text).toMatch(/Account price/);
  });

  it('firm presets: Topstep, Lucid and Tradeify sizes and paths are all there', () => {
    const ids = PROP_PRESETS.map((p) => p.id);
    for (const id of ['topstep50', 'topstep-100k-naf', 'topstep-150k', 'lucid-flex-25k', 'lucid-pro-150k', 'lucid-direct-50k', 'lucid-daily-50k', 'tradeify-growth-100k', 'tradeify-select-flex-50k', 'tradeify-select-daily-150k', 'tradeify-lightning-25k'])
      expect(ids).toContain(id);
    expect(PROP_BY_ID.get('tradeify-lightning-50k')).toMatchObject({ noEval: true, evalFee: 492, funded: { consistencyByPayout: [0.2, 0.25, 0.3] } });
    expect(PROP_BY_ID.get('topstep50')!.eval).toMatchObject({ consistencyPct: 0.55, consistencyInclusive: true, drawdown: 'eod', trailStopsAt: 0 });
  });
});

describe('contract limits', () => {
  const twoContracts = () => preset({ eval: { ...APEX.eval, maxContracts: 2, scaling: undefined } });
  it('counts minis one for one', () => {
    const pa = open(twoContracts());
    expect(() => pa.apply(buy(0, { qty: 3 }))).toThrow('more than 2 contracts');
    pa.apply(buy(0, { qty: 2 }));
  });
  it('counts micros as a tenth of a contract (10 micros = 1)', () => {
    const pa = new PropAccount(twoContracts(), 'eval', 0, { ...NQ, pointValue: 2, contractWeight: 0.1 });
    pa.begin(bar(0, 100, 100, 100, 100), 1);
    expect(() => pa.apply(buy(0, { qty: 21 }))).toThrow('more than 2 contracts (20 micros)');
    pa.apply(buy(0, { qty: 20 }));
    expect(pa.acc.state.position?.qty).toBe(20);
  });
});
