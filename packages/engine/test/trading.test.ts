import { describe, expect, it } from 'vitest';
import { Account, AccountConfig, accountStats, Bar, rebuildAccount, TradeEvent, TradingError } from '../src/trading.js';

// NQ-like: $20 per point, 0.25 tick, $2 per side, no slippage unless a test sets it.
const CFG: AccountConfig = { startingBalance: 50_000, pointValue: 20, tickSize: 0.25, commissionPerSide: 2, slippageTicks: 0 };
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c });

function acct(cfg: Partial<AccountConfig> = {}, at: Bar = bar(0, 100, 100, 100, 100)) {
  const a = new Account({ ...CFG, ...cfg });
  a.mark(at);
  return a;
}

describe('market orders', () => {
  it('fill now at the clock bar close, and commission comes off the balance', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 2 });
    expect(a.state.position).toMatchObject({ side: 'long', qty: 2, avg: 100 });
    expect(a.state.balance).toBe(50_000 - 4);
    a.onBar(bar(1, 100, 106, 99, 105));
    expect(a.unrealized()).toBe(5 * 2 * 20);
  });

  it('slippage makes market buys pay up and sells receive less', () => {
    const a = acct({ slippageTicks: 1 });
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1 });
    expect(a.state.position!.avg).toBe(100.25);
  });
});

describe('brackets', () => {
  it('take-profit closes the trade at the target with the right P&L and R', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 95, tp: 110 });
    a.onBar(bar(1, 100, 104, 99, 103));
    expect(a.state.position).not.toBeNull();
    a.onBar(bar(2, 103, 111, 102, 108));
    expect(a.state.position).toBeNull();
    const [t] = a.state.trades;
    expect(t).toMatchObject({ side: 'long', entry: 100, exit: 110, exitReason: 'tp', gross: 200, commission: 4, pnl: 196 });
    expect(t.r).toBeCloseTo(196 / 100); // risk = 5 points × $20
    expect(a.state.balance).toBe(50_000 + 196);
  });

  it('a gap through the stop fills at the open, not at the stop', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 95 });
    a.onBar(bar(1, 90, 92, 88, 91));
    expect(a.state.trades[0]).toMatchObject({ exit: 90, exitReason: 'sl' });
  });

  it('stop and target in the same bar: the stop fills first and the trade is flagged', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'sell', type: 'market', qty: 1, sl: 105, tp: 95 });
    a.onBar(bar(1, 100, 106, 94, 100));
    expect(a.state.trades[0]).toMatchObject({ side: 'short', exit: 105, exitReason: 'sl', ambiguous: true });
    expect(accountStats(a.state.trades).ambiguous).toBe(1);
  });

  it('rejects a stop on the wrong side of the price', () => {
    const a = acct();
    expect(() => a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 101 })).toThrow(TradingError);
    expect(a.state.position).toBeNull();
  });

  it('dragging the bracket on an open position moves the exit', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 95 });
    a.onBar(bar(1, 100, 101, 99, 100));
    a.apply({ kind: 'bracket', t: 1, sl: 99.5 });
    a.onBar(bar(2, 100, 100.5, 99, 99.5));
    expect(a.state.trades[0]).toMatchObject({ exit: 99.5, exitReason: 'sl' });
  });
});

describe('working orders', () => {
  it('a buy limit fills at its price, or at the open when the bar gaps below it', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 98 });
    a.onBar(bar(1, 99.5, 100, 98.5, 99));
    expect(a.state.orders).toHaveLength(1);
    a.onBar(bar(2, 99, 99, 97, 97.5));
    expect(a.state.position!.avg).toBe(98);

    const b = acct();
    b.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 98 });
    b.onBar(bar(1, 96, 97, 95, 96));
    expect(b.state.position!.avg).toBe(96); // gap: better price
  });

  it('a sell stop triggers on the low and slips', () => {
    const a = acct({ slippageTicks: 2 });
    a.apply({ kind: 'order', t: 0, id: 'S1', side: 'sell', type: 'stop', qty: 1, price: 97 });
    a.onBar(bar(1, 99, 99, 96, 96.5));
    expect(a.state.position).toMatchObject({ side: 'short', avg: 96.5 }); // 97 - 2 ticks
  });

  it('a marketable limit fills immediately at the market', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 101 });
    expect(a.state.orders).toHaveLength(0);
    expect(a.state.position!.avg).toBe(100);
  });

  it("an entry can be stopped out inside its own fill bar, but can't take profit there", () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 98, sl: 96, tp: 99 });
    a.onBar(bar(1, 99, 99.5, 95, 97)); // touches 98 (fill), 96 (stop) and 99 (target)
    expect(a.state.trades[0]).toMatchObject({ entry: 98, exit: 96, exitReason: 'sl', ambiguous: true });
  });

  it('cancel and modify', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 98 });
    a.apply({ kind: 'modifyOrder', t: 0, id: 'L1', price: 97 });
    a.onBar(bar(1, 99, 99, 97.5, 98));
    expect(a.state.position).toBeNull();
    a.apply({ kind: 'cancel', t: 1, id: 'L1' });
    expect(a.state.orders).toHaveLength(0);
  });
});

describe('position management', () => {
  it('adds average in, partial closes keep the rest open', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1 });
    a.onBar(bar(1, 100, 102, 100, 102));
    a.apply({ kind: 'order', t: 1, id: 'o2', side: 'buy', type: 'market', qty: 1 });
    expect(a.state.position).toMatchObject({ qty: 2, avg: 101 });
    a.onBar(bar(2, 102, 104, 102, 104));
    a.apply({ kind: 'close', t: 2, qty: 1 });
    expect(a.state.position!.qty).toBe(1);
    expect(a.state.trades[0]).toMatchObject({ qty: 1, entry: 101, exit: 104, gross: 60 });
  });

  it('an opposite order larger than the position reverses it', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1 });
    a.onBar(bar(1, 100, 101, 99, 99));
    a.apply({ kind: 'order', t: 1, id: 'o2', side: 'sell', type: 'market', qty: 3 });
    expect(a.state.trades).toHaveLength(1);
    expect(a.state.position).toMatchObject({ side: 'short', qty: 2, avg: 99 });
  });

  it('flatten closes everything and cancels working orders; balance reconciles', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'sell', type: 'market', qty: 2 });
    a.apply({ kind: 'order', t: 0, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 90 });
    a.onBar(bar(1, 100, 100, 97, 97));
    a.apply({ kind: 'flatten', t: 1 });
    expect(a.state.position).toBeNull();
    expect(a.state.orders).toHaveLength(0);
    const net = a.state.trades.reduce((s, t) => s + t.pnl, 0);
    expect(a.state.balance).toBeCloseTo(50_000 + net);
    expect(net).toBe(3 * 2 * 20 - 8);
  });
});

describe('event sourcing', () => {
  it('rebuilding from events equals the live account, so step-back and resume are exact', () => {
    const bars = [
      bar(0, 100, 100, 100, 100),
      bar(60, 100, 103, 99, 102),
      bar(120, 102, 104, 101, 103),
      bar(180, 103, 103, 96, 97),
      bar(240, 97, 99, 95.5, 98), // stays above the 95 stop
      bar(300, 98, 112, 98, 111),
    ];
    const events: TradeEvent[] = [
      { kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 94, tp: 110 },
      { kind: 'order', t: 60, id: 'L1', side: 'buy', type: 'limit', qty: 1, price: 97 },
      { kind: 'bracket', t: 120, sl: 95 },
    ];
    const live = new Account(CFG);
    live.mark(bars[0]);
    for (let i = 0; i < bars.length; i++) {
      if (i > 0) live.onBar(bars[i]);
      for (const e of events.filter((x) => x.t === bars[i].t)) live.apply(e);
    }
    const rebuilt = rebuildAccount(CFG, events, (i) => bars[i], (t) => bars.findIndex((b) => b.t === t), bars.length - 1);
    expect(rebuilt.state).toEqual(live.state);
    expect(live.state.trades[0]).toMatchObject({ qty: 2, entry: 98.5, exit: 110, exitReason: 'tp' });

    // Step back to before the limit filled: drop later events and rebuild to bar 2.
    const back = rebuildAccount(CFG, events.filter((e) => e.t <= 120), (i) => bars[i], (t) => bars.findIndex((b) => b.t === t), 2);
    expect(back.state.orders).toHaveLength(1);
    expect(back.state.position!.qty).toBe(1);
  });
});

describe('trailing stop', () => {
  it('starts at the trail distance, ratchets on each high, and exits as "trail"', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, trail: { distance: 5, start: 0 } });
    // Takes effect at once from the current price.
    expect(a.state.position).toMatchObject({ sl: 95, stopKind: 'trail' });
    a.onBar(bar(1, 100, 104, 99, 103));
    expect(a.state.position!.sl).toBe(99);
    a.onBar(bar(2, 103, 103, 98, 99)); // the old level (99) is checked before any new high
    expect(a.state.trades[0]).toMatchObject({ exit: 99, exitReason: 'trail', ambiguous: false });
    expect(a.state.trades[0].r).toBeNull(); // no stop at entry → no R
  });

  it('a close through the moved stop exits in the same bar at the stop', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 90, trail: { distance: 5, start: 0 } });
    a.onBar(bar(1, 100, 110, 100, 104)); // high 110 → stop 105; closes at 104, below it
    expect(a.state.position).toBeNull();
    expect(a.state.trades[0]).toMatchObject({ exit: 105, exitReason: 'trail' });
    expect(a.state.trades[0].r).toBeCloseTo((5 * 20 - 4) / (10 * 20));
  });

  it('never loosens a tighter stop, and waits for its start profit', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 98, trail: { distance: 4, start: 6 } });
    expect(a.state.position).toMatchObject({ sl: 98, stopKind: 'sl' });
    a.onBar(bar(1, 100, 105, 99, 104)); // +5 < start 6: not trailing yet
    expect(a.state.position!.sl).toBe(98);
    a.onBar(bar(2, 104, 107, 104, 106)); // +7: trail to 103
    expect(a.state.position).toMatchObject({ sl: 103, stopKind: 'trail' });
  });

  it('works for shorts', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'sell', type: 'market', qty: 2, sl: 106, trail: { distance: 3, start: 0 } });
    expect(a.state.position!.sl).toBe(103);
    a.onBar(bar(1, 100, 101, 95, 96));
    expect(a.state.position!.sl).toBe(98);
    a.onBar(bar(2, 96, 99, 95.5, 98.5));
    expect(a.state.trades[0]).toMatchObject({ side: 'short', qty: 2, exit: 98, exitReason: 'trail' });
  });

  it('is not moved by the bar a working order filled in', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'L', side: 'buy', type: 'limit', qty: 1, price: 98, sl: 94, trail: { distance: 3, start: 0 } });
    a.onBar(bar(1, 100, 106, 97, 99)); // fills at 98; the 106 high may have come first
    expect(a.state.position).toMatchObject({ avg: 98, sl: 94, stopKind: 'sl' });
    a.onBar(bar(2, 99, 104, 99, 103));
    expect(a.state.position!.sl).toBe(101);
  });

  it('can be set, changed and cancelled on the open position', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 90 });
    a.onBar(bar(1, 100, 108, 100, 107));
    a.apply({ kind: 'manage', t: 1, trail: { distance: 4, start: 0 } });
    expect(a.state.position).toMatchObject({ sl: 103, stopKind: 'trail' }); // from the close, 107
    a.apply({ kind: 'manage', t: 1, trail: null });
    a.onBar(bar(2, 107, 115, 107, 114));
    expect(a.state.position!.sl).toBe(103);
    expect(() => a.apply({ kind: 'manage', t: 2, trail: { distance: 0, start: 0 } })).toThrow(TradingError);
  });

  it('removing the stop also cancels the trail', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, trail: { distance: 5, start: 0 } });
    a.apply({ kind: 'bracket', t: 0, sl: null });
    a.onBar(bar(1, 100, 110, 100, 109));
    expect(a.state.position).toMatchObject({ sl: null, trail: null });
  });
});

describe('break-even', () => {
  it('auto break-even moves the stop to entry + offset once the trigger is reached', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 90, be: { trigger: 10, offset: 1 } });
    a.onBar(bar(1, 100, 109, 99, 108));
    expect(a.state.position!.sl).toBe(90);
    a.onBar(bar(2, 108, 111, 107, 108));
    expect(a.state.position).toMatchObject({ sl: 101, stopKind: 'be', be: null });
    a.onBar(bar(3, 108, 108, 100, 101));
    expect(a.state.trades[0]).toMatchObject({ exit: 101, exitReason: 'be' });
    expect(a.state.trades[0].r).toBeCloseTo((20 - 4) / 200);
  });

  it('the break-even button needs the price past entry + offset', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'sell', type: 'market', qty: 1, sl: 105 });
    expect(() => a.apply({ kind: 'breakeven', t: 0 })).toThrow('not past break-even');
    a.onBar(bar(1, 100, 100, 96, 97));
    a.apply({ kind: 'breakeven', t: 1, offset: 0.5 });
    expect(a.state.position).toMatchObject({ sl: 99.5, stopKind: 'be' });
    expect(() => a.apply({ kind: 'breakeven', t: 1 })).toThrow('already');
  });

  it('rounds an averaged entry in the trade’s favour', () => {
    const a = acct();
    a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1 });
    a.onBar(bar(1, 100, 100.5, 100, 100.25));
    a.apply({ kind: 'order', t: 1, id: 'o2', side: 'buy', type: 'market', qty: 1 }); // avg 100.125
    a.onBar(bar(2, 100.25, 103, 100.25, 102));
    a.apply({ kind: 'breakeven', t: 2 });
    expect(a.state.position!.sl).toBe(100.25);
  });

  it('rejects an offset at or beyond its trigger', () => {
    const a = acct();
    expect(() => a.apply({ kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, be: { trigger: 5, offset: 5 } })).toThrow(TradingError);
  });

  it('rebuilds exactly from events', () => {
    const bars = [bar(0, 100, 100, 100, 100), bar(60, 100, 106, 99, 105), bar(120, 105, 112, 104, 111), bar(180, 111, 111, 104, 105)];
    const events: TradeEvent[] = [
      { kind: 'order', t: 0, id: 'o1', side: 'buy', type: 'market', qty: 1, sl: 95, be: { trigger: 5, offset: 0 } },
      { kind: 'manage', t: 60, trail: { distance: 4, start: 8 } },
    ];
    const live = new Account(CFG);
    live.mark(bars[0]);
    for (let i = 0; i < bars.length; i++) {
      if (i > 0) live.onBar(bars[i]);
      for (const e of events.filter((x) => x.t === bars[i].t)) live.apply(e);
    }
    const rebuilt = rebuildAccount(CFG, events, (i) => bars[i], (t) => bars.findIndex((b) => b.t === t), bars.length - 1);
    expect(rebuilt.state).toEqual(live.state);
    expect(live.state.trades[0]).toMatchObject({ exit: 108, exitReason: 'trail' });
  });
});
