import { describe, expect, it } from 'vitest';
import type { SymbolSpec } from '@fundedgym/engine';
import { DEFAULT_TICKET, sizeOrder, ticketBeOffset, ticketManagement, ticketOrder, TicketState } from '../src/ui/OrderTicket';

// NQ: $20 a point, 0.25 tick.
const NQ = { symbol: 'NQ', tickSize: 0.25, pointValue: 20 } as SymbolSpec;
const T = (p: Partial<TicketState>): TicketState => ({ ...DEFAULT_TICKET, ...p });

describe('risk sizing', () => {
  it('fixed contracts: risk is the stop distance times the size', () => {
    expect(sizeOrder(T({ qty: 3 }), NQ, 25, 50_000)).toEqual({ qty: 3, risk: 1500, budget: null, error: null });
  });

  it('risk $ rounds DOWN so the real risk never exceeds the budget', () => {
    // 10-point stop = $200 a contract: $500 buys 2 ($400), never 3 ($600).
    expect(sizeOrder(T({ sizing: 'usd', riskUsd: 500 }), NQ, 10, 50_000)).toMatchObject({ qty: 2, risk: 400, budget: 500 });
    // Exactly 1 contract at a 25-point stop.
    expect(sizeOrder(T({ sizing: 'usd', riskUsd: 500 }), NQ, 25, 50_000)).toMatchObject({ qty: 1, risk: 500 });
  });

  it('risk % is a share of the balance', () => {
    // 1% of $50,000 = $500; 5-point stop = $100 a contract → 5.
    expect(sizeOrder(T({ sizing: 'pct', riskPct: 1 }), NQ, 5, 50_000)).toMatchObject({ qty: 5, risk: 500, budget: 500 });
  });

  it('refuses rather than over-risk, and needs a stop', () => {
    expect(sizeOrder(T({ sizing: 'usd', riskUsd: 300 }), NQ, 25, 50_000).error).toMatch(/less than 1 contract/);
    expect(sizeOrder(T({ sizing: 'usd' }), NQ, null, 50_000).error).toMatch(/needs a stop/);
  });
});

describe('ticket orders', () => {
  it('builds the bracket and stop management from the ticket', () => {
    const t = T({ sizing: 'usd', riskUsd: 1000, sl: 20, tp: 40, beOn: true, beTrigger: 20, beOffset: 1, trailOn: true, trailDist: 15, trailStart: 30 });
    const o = ticketOrder(t, 'sell', 'market', 21000, NQ, 'x', 50_000);
    if (!('action' in o)) throw new Error(o.error);
    expect(o.action).toMatchObject({ kind: 'order', side: 'sell', type: 'market', qty: 2, sl: 21020, tp: 20960, be: { trigger: 20, offset: 1 }, trail: { distance: 15, start: 30 } });
  });

  it('"$" distances are per contract under risk sizing, whole position otherwise', () => {
    // $500 stop on 2 contracts = 12.5 points; with risk sizing $500 = 25 points per contract.
    const fixed = ticketOrder(T({ qty: 2, unit: 'usd', sl: 500, tpOn: false }), 'buy', 'market', 100, NQ, 'a', 50_000);
    const risk = ticketOrder(T({ sizing: 'usd', riskUsd: 1000, unit: 'usd', sl: 500, tpOn: false }), 'buy', 'market', 100, NQ, 'b', 50_000);
    expect('action' in fixed && fixed.action.sl).toBe(87.5);
    expect('action' in risk && risk.action).toMatchObject({ sl: 75, qty: 2 });
  });

  it('management distances land on the tick grid, at least one tick', () => {
    const m = ticketManagement(T({ unit: 'ticks', trailOn: true, trailDist: 0.4, beOn: true, beTrigger: 10, beOffset: 2 }), NQ, 1);
    expect(m.trail).toEqual({ distance: 0.25, start: 0 });
    expect(m.be).toEqual({ trigger: 2.5, offset: 0.5 });
    expect(ticketBeOffset(T({ unit: 'ticks', beOffset: 4 }), NQ, 1)).toBe(1);
  });

  it('a sizing error comes back instead of an order', () => {
    const o = ticketOrder(T({ sizing: 'pct', riskPct: 0.1 }), 'buy', 'market', 100, NQ, 'c', 50_000);
    expect(o).toEqual({ error: expect.stringMatching(/less than 1 contract/) });
  });
});
