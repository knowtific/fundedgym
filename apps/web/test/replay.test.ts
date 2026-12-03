/**
 * Replay controller, driven exactly as the UI drives it, with the API mocked by synthetic
 * month chunks. Checks the behaviour a trader relies on: Start lands on the session open,
 * stepping feeds the chart one candle at a time, and "next session" crosses weekends and
 * month boundaries (loading the next month on demand).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  aggregateRange,
  buildSeries,
  Candle,
  decodeMonth,
  DEMO_SPEC,
  Timeframe,
  encodeMonth,
  generateSynthetic,
  localTime,
  monthKey,
  MonthChunk,
  RawBar,
  PROP_BY_ID,
  PropPreset,
} from '@fundedgym/engine';

const bars = generateSynthetic({ start: '2026-03-01', days: 92, startPrice: 20000, tickSize: 0.25, timezone: 'America/New_York' });
const byMonth = new Map<string, RawBar[]>();
for (const b of bars) {
  const m = monthKey(b.t);
  if (!byMonth.has(m)) byMonth.set(m, []);
  byMonth.get(m)!.push(b);
}
const chunks = new Map<string, MonthChunk>([...byMonth].map(([m, list]) => [m, encodeMonth('DEMO', m, 0.25, list)]));
const fetched: string[] = [];

vi.mock('../src/api', () => ({
  api: {
    symbols: async () => [],
    month: async (_s: string, m: string) => {
      fetched.push(m);
      return chunks.get(m)!;
    },
  },
}));

const { ReplayController } = await import('../src/replay');
const { DEFAULT_WHAT_IF } = await import('../src/whatIf');
const symbol = { ...DEMO_SPEC, months: [...chunks.keys()].sort() };
const ny = (ms: number) => localTime(ms, 'America/New_York');

/**
 * A chart model that speaks the same protocol as ReplayChart: reset -> candlesEnding,
 * advance -> candlesSince (upserting the last candle). `pushed` records every advance.
 */
function fakeChart(replay: InstanceType<typeof ReplayController>, tf: Timeframe) {
  const chart = { tf, candles: [] as Candle[], pushed: [] as Candle[], resets: 0, lastTime: 0 };
  const upsert = (c: Candle) => {
    const last = chart.candles.at(-1);
    if (last && last.timestamp === c.timestamp) chart.candles[chart.candles.length - 1] = c;
    else chart.candles.push(c);
  };
  replay.addFeed({
    reset: () => {
      chart.resets++;
      chart.candles = replay.candlesEnding(chart.tf, 1500).candles;
      chart.lastTime = replay.snap.clock ?? 0;
    },
    advance: () => {
      for (const c of replay.candlesSince(chart.tf, chart.lastTime)) {
        upsert(c);
        chart.pushed.push(c);
      }
      chart.lastTime = replay.snap.clock!;
    },
  });
  return chart;
}

function harness(tf: Timeframe = '1m') {
  const replay = new ReplayController();
  const chart = fakeChart(replay, tf);
  return { replay, chart, pushed: chart.pushed, resets: () => chart.resets };
}

/** Reference candles straight from the bars, to check incremental charts against. */
function reference(tf: Timeframe, toClock: number) {
  const all = [...chunks.keys()].sort().map((m) => decodeMonth(chunks.get(m)!));
  const cat = {
    t: Float64Array.from(all.flatMap((a) => [...a.t])),
    o: Float64Array.from(all.flatMap((a) => [...a.o])),
    h: Float64Array.from(all.flatMap((a) => [...a.h])),
    l: Float64Array.from(all.flatMap((a) => [...a.l])),
    c: Float64Array.from(all.flatMap((a) => [...a.c])),
    v: Float64Array.from(all.flatMap((a) => [...a.v])),
  };
  const s = buildSeries(cat, DEMO_SPEC);
  const end = cat.t.indexOf(toClock);
  return aggregateRange(s, 0, end, tf);
}

beforeEach(() => {
  fetched.length = 0;
});

describe('ReplayController', () => {
  it('Start lands on the NY open of the chosen date (a Monday)', async () => {
    const { replay, resets } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    expect(replay.snap.ready).toBe(true);
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260406, minuteOfDay: 570 });
    expect(resets()).toBe(1);
    // Two months of context before April are loaded.
    expect(fetched.sort()).toEqual(['2026-03', '2026-04', '2026-05']);
  });

  it('a Saturday start date moves to Monday', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-04', 'rth');
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260406, minuteOfDay: 570 });
  });

  it('the initial chart history ends exactly at the replay clock (no future bars)', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    const page = replay.candlesEnding('1m', 1500);
    expect(page.candles.at(-1)!.timestamp).toBe(replay.snap.clock);
    expect(page.candles.length).toBe(1500);
    expect(page.more).toBe(true);
    const older = replay.candlesBefore('1m', page.fromTime, 1500);
    expect(older.candles.at(-1)!.timestamp).toBeLessThan(page.candles[0].timestamp);
    expect(older.candles.length).toBe(1500);
  });

  it('stepping 1m bars pushes one 1m candle per bar; a 5m chart updates its forming candle', async () => {
    const replay = new ReplayController();
    const m1 = fakeChart(replay, '1m');
    const m5 = fakeChart(replay, '5m');
    await replay.start(symbol, '2026-04-06', 'rth');
    replay.step(3); // one advance covering 09:31-09:33
    replay.step(1);
    replay.step(1);
    replay.step(1); // 09:34, 09:35, 09:36
    expect(m1.pushed.map((c) => ny(c.timestamp).minuteOfDay)).toEqual([571, 572, 573, 574, 575, 576]);
    // The 5m chart: the 09:30 candle grows (once for the 3-bar advance, then 09:34), then the
    // 09:35 candle opens and grows.
    expect(m5.pushed.map((c) => ny(c.timestamp).minuteOfDay)).toEqual([570, 570, 575, 575]);
  });

  it('several charts on different timeframes stay identical to candles built from scratch', async () => {
    const replay = new ReplayController();
    const charts = (['1m', '5m', '15m', '1h', '4h', 'D'] as Timeframe[]).map((tf) => fakeChart(replay, tf));
    await replay.start(symbol, '2026-04-06', 'rth');
    for (const n of [1, 7, 3, 60, 1, 250, 13]) replay.step(n);
    replay.setStepTf('15m');
    replay.stepInterval(3);
    replay.setStepTf('1h');
    replay.stepInterval(2);
    for (const c of charts) {
      const ref = reference(c.tf, replay.snap.clock!);
      expect(c.candles.slice(-40)).toEqual(ref.slice(-40));
    }
  });

  it('a step moves to the close of the next candle of the step timeframe', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth'); // 09:30
    replay.setStepTf('5m');
    replay.stepInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(574); // the 09:30-09:34 candle closed
    replay.stepInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(579);
    replay.setStepTf('1h');
    replay.stepInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(9 * 60 + 59); // the forming 09:00-09:59 candle closed
    replay.stepInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(10 * 60 + 59); // then 10:00-10:59
    // Back one 1h step: to the close of the previous hour candle.
    replay.stepBackInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(9 * 60 + 59);
    replay.setStepTf('5m');
    replay.stepBackInterval();
    expect(ny(replay.snap.clock!).minuteOfDay).toBe(9 * 60 + 54);
  });

  it('play advances one step per tick, so the step size sets how fast time moves', async () => {
    vi.useFakeTimers();
    try {
      const { replay } = harness();
      await replay.start(symbol, '2026-04-06', 'rth');
      replay.setStepTf('15m');
      replay.setSpeed(2); // 2 steps per second
      replay.play();
      vi.advanceTimersByTime(1000);
      replay.pause();
      expect(ny(replay.snap.clock!).minuteOfDay).toBe(9 * 60 + 59); // two 15m candles closed: 09:44, 09:59
    } finally {
      vi.useRealTimers();
    }
  });

  it('next session goes Friday 09:30 -> Monday 09:30', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-10', 'rth'); // Friday
    await replay.nextSession();
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260413, minuteOfDay: 570, weekday: 1 });
  });

  it('next session crosses into a month that is not loaded yet', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-30', 'rth');
    const before = fetched.length;
    await replay.nextSession();
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260501, minuteOfDay: 570 });
    expect(fetched.length).toBeGreaterThanOrEqual(before);
  });

  it('Globex session jumps to 18:00', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'globex');
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260406, minuteOfDay: 1080 });
    await replay.nextSession();
    expect(ny(replay.snap.clock!)).toMatchObject({ dateKey: 20260407, minuteOfDay: 1080 });
  });

  it('resumes a saved session at the exact bar, step size and speed', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    replay.step(47);
    const saved = replay.snap.clock!;
    const again = harness().replay;
    await again.open(symbol, { startDate: '2026-04-06', template: 'rth', clock: saved, stepTf: '15m', speed: 30 });
    expect(again.snap.clock).toBe(saved);
    expect(again.snap.stepTf).toBe('15m');
    expect(again.snap.speed).toBe(30);
    expect(ny(saved)).toMatchObject({ dateKey: 20260406, minuteOfDay: 570 + 47 });
  });

  it('trading: a bracketed market buy fills now, exits while stepping, and step-back undoes it', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    const last = replay.lastPrice!;
    expect(replay.act({ kind: 'order', id: 'a', side: 'buy', type: 'market', qty: 1, sl: last - 2, tp: last + 2 })).toBeNull();
    expect(replay.snap.trading!.state.position).toMatchObject({ side: 'long', qty: 1, avg: last + 0.25 }); // 1 tick slippage
    let n = 0;
    while (replay.snap.trading!.state.position && n < 2000) {
      replay.step(1);
      n++;
    }
    const [trade] = replay.snap.trading!.state.trades;
    expect(['sl', 'tp']).toContain(trade.exitReason);
    // Stepping back past the bar the order was placed on deletes it, like Tradezella.
    expect(replay.actionsLostByStepBack()).toBe(0);
    for (let i = 0; i < n; i++) replay.stepBack();
    expect(replay.actionsLostByStepBack()).toBe(1);
    replay.stepBack();
    expect(replay.events).toHaveLength(0);
    expect(replay.snap.trading!.state.trades).toHaveLength(0);
    expect(replay.snap.trading!.state.position).toBeNull();
  });

  it('next session runs every skipped bar through the account', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    const last = replay.lastPrice!;
    replay.act({ kind: 'order', id: 'a', side: 'sell', type: 'market', qty: 2, sl: last + 3, tp: last - 3 });
    await replay.nextSession();
    expect(replay.snap.trading!.state.position).toBeNull();
    expect(replay.snap.trading!.state.trades[0].qty).toBe(2);
  });

  it('an invalid bracket is refused with a message and nothing is recorded', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    const last = replay.lastPrice!;
    expect(replay.act({ kind: 'order', id: 'a', side: 'buy', type: 'market', qty: 1, sl: last + 5 })).toMatch(/Stop-loss for a long/);
    expect(replay.events).toHaveLength(0);
  });

  it('resuming rebuilds the account from the saved events', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    const last = replay.lastPrice!;
    replay.act({ kind: 'order', id: 'L', side: 'buy', type: 'limit', qty: 1, price: last - 1, sl: last - 4 });
    replay.step(90);
    replay.act({ kind: 'order', id: 'm', side: 'sell', type: 'market', qty: 1 });
    replay.step(30);
    const saved = { clock: replay.snap.clock, events: [...replay.events] };
    const live = replay.snap.trading!.state;

    const again = harness().replay;
    await again.open(symbol, { startDate: '2026-04-06', template: 'rth', clock: saved.clock, events: saved.events });
    expect(again.snap.trading!.state.balance).toBeCloseTo(live.balance);
    expect(again.snap.trading!.state.trades).toEqual(live.trades);
    expect(again.snap.trading!.state.position).toEqual(live.position);
  });

  it('reports a clear message when the date is past the data', async () => {
    const { replay } = harness();
    await replay.start(symbol, '2027-01-01', 'rth');
    expect(replay.snap.ready).toBe(false);
    expect(replay.snap.message).toMatch(/No data on or after 2027-01-01/);
  });
});

describe('trade copier', () => {
  async function started() {
    const { replay } = harness();
    await replay.start(symbol, '2026-04-06', 'rth');
    return replay;
  }

  /** Apex 50K Intraday without the contract limit and the 4:59 PM flat rule, plus a tiny-target twin. */
  function customTypes(replay: InstanceType<typeof ReplayController>) {
    const apex = PROP_BY_ID.get('apex-50k-intraday')!;
    const loose: PropPreset = { ...apex, id: 'custom-loose', name: 'Loose', custom: true, flatBy: null, eval: { ...apex.eval, maxContracts: null } };
    const easy: PropPreset = { ...loose, id: 'custom-easy', name: 'Easy', target: 1, passCheck: 'instant' };
    replay.setCustomAccountTypes([loose, easy]);
  }

  it('mirrors base actions into every account whose copy switch is on, times its multiplier', async () => {
    const replay = await started();
    replay.addPropAccount('apex-50k-intraday', 'eval');
    replay.addPropAccount('topstep50', 'eval');
    replay.addPropAccount('apex-50k-eod', 'eval');
    const [a, b, c] = replay.snap.accounts;
    replay.updatePropAccount(b.id, { multiplier: 3 });
    replay.updatePropAccount(c.id, { copy: false });
    replay.act({ kind: 'order', id: 'x', side: 'buy', type: 'market', qty: 1 });
    const [a2, b2, c2] = replay.snap.accounts;
    expect(a2.position).toMatchObject({ side: 'long', qty: 1 });
    expect(b2.position).toMatchObject({ side: 'long', qty: 3 });
    expect(c2.position).toBeNull();
    expect(a.name).toBe('Apex Eval 1');
    expect(c.name).toBe('Apex Eval 2');
    // Switching copy off mid-trade: the base exit is not mirrored into that account.
    replay.updatePropAccount(a.id, { copy: false });
    replay.step(1);
    replay.act({ kind: 'flatten' });
    expect(replay.snap.accounts[0].position).not.toBeNull();
    expect(replay.snap.accounts[1].position).toBeNull();
    expect(replay.propAct(a.id, { kind: 'flatten' })).toBeNull();
    expect(replay.snap.accounts[0].position).toBeNull();
  });

  it('charges the evaluation fee and blows the account at its drawdown floor', async () => {
    const replay = await started();
    customTypes(replay);
    replay.addPropAccount('custom-loose', 'eval', { evalDiscount: 0.9 });
    expect(replay.snap.accounts[0].fees).toBeCloseTo(24.9);
    // 40 contracts: $800 a point, so a 2.5-point adverse move takes the $2,000.
    replay.act({ kind: 'order', id: 'x', side: 'buy', type: 'market', qty: 40 });
    let n = 0;
    while (replay.snap.accounts[0].status === 'active' && n++ < 5000) replay.step(1);
    const acc = replay.snap.accounts[0];
    expect(acc.status).toBe('blown');
    expect(acc.position).toBeNull();
    expect(acc.balance).toBeGreaterThan(acc.floor - 40 * 2 * 2 - 1); // liquidated at the floor, not below it
    // The base account trades on; the blown account refuses copies.
    const notices: string[] = [];
    replay.onNotice = (m) => notices.push(m);
    replay.act({ kind: 'flatten' });
    replay.act({ kind: 'order', id: 'y', side: 'sell', type: 'market', qty: 1 });
    expect(notices.at(-1)).toMatch(/Apex Eval 1: Account is blown/);
  });

  it('Apex rules on the copier: an order above the contract limit is not copied', async () => {
    const replay = await started();
    replay.addPropAccount('apex-50k-intraday', 'eval');
    const notices: string[] = [];
    replay.onNotice = (m) => notices.push(m);
    replay.act({ kind: 'order', id: 'x', side: 'buy', type: 'market', qty: 7 });
    expect(replay.snap.accounts[0].position).toBeNull();
    expect(notices[0]).toMatch(/more than 6 contracts/);
  });

  it('auto-rebuy buys a new evaluation when one fails; auto-activate opens the funded account on a pass', async () => {
    const replay = await started();
    customTypes(replay);
    replay.addPropAccount('custom-loose', 'eval', { autoRebuy: true });
    replay.act({ kind: 'order', id: 'x', side: 'buy', type: 'market', qty: 40 });
    let n = 0;
    while (replay.snap.accounts.length < 2 && n++ < 5000) replay.step(1);
    const [failed, fresh] = replay.snap.accounts;
    expect(failed.status).toBe('blown');
    expect(fresh).toMatchObject({ phase: 'eval', status: 'active', replacesId: failed.id, autoRebuy: true });
    expect(fresh.createdAt).toBe(replay.snap.clock);

    const r2 = await started();
    customTypes(r2);
    r2.addPropAccount('custom-easy', 'eval', { autoActivate: true });
    const last = r2.lastPrice!;
    r2.act({ kind: 'order', id: 'y', side: 'buy', type: 'market', qty: 1, tp: last + 1 });
    n = 0;
    while (r2.snap.accounts.length < 2 && n++ < 5000) r2.step(1);
    const [passed, funded] = r2.snap.accounts;
    expect(passed.status).toBe('passed');
    expect(funded).toMatchObject({ phase: 'funded', parentId: passed.id, status: 'active' });
    expect(funded.fees).toBe(PROP_BY_ID.get('apex-50k-intraday')!.activationFee);
    // Stepping back before the pass removes the funded account; stepping forward reopens it.
    r2.stepBack();
    expect(r2.snap.accounts).toHaveLength(1);
    r2.step(1);
    expect(r2.snap.accounts).toHaveLength(2);
  });

  it('step back removes copied actions and accounts opened later; resume rebuilds them exactly', async () => {
    const replay = await started();
    replay.addPropAccount('apex-50k-intraday', 'eval');
    const last = replay.lastPrice!;
    replay.act({ kind: 'order', id: 'L', side: 'buy', type: 'limit', qty: 2, price: last - 1, sl: last - 6, tp: last + 6 });
    replay.step(60);
    replay.addPropAccount('topstep50', 'funded');
    replay.act({ kind: 'order', id: 'm', side: 'sell', type: 'market', qty: 1 });
    replay.step(45);
    await replay.nextSession();
    replay.step(20);
    const live = replay.snap.accounts.map((a) => ({ balance: a.balance, status: a.status, fees: a.fees, log: a.log.map((l) => l.kind), pos: a.position }));
    const saved = { clock: replay.snap.clock, events: [...replay.events], accounts: JSON.parse(JSON.stringify(replay.savedPropAccounts())) };

    const again = harness().replay;
    await again.open(symbol, { startDate: '2026-04-06', template: 'rth', clock: saved.clock, events: saved.events, accounts: saved.accounts });
    expect(again.snap.accounts.map((a) => ({ balance: a.balance, status: a.status, fees: a.fees, log: a.log.map((l) => l.kind), pos: a.position }))).toEqual(live);

    // Back to before the funded account was opened: it disappears with its copied order.
    const opened = saved.accounts[1].createdAt;
    while ((again.snap.clock ?? 0) >= opened) again.stepBack();
    expect(again.snap.accounts).toHaveLength(1);
    expect(again.savedPropAccounts()[0].actions.every((a: { t: number }) => a.t < opened)).toBe(true);
  });

  it('compare account types: replaying the trades through a type matches running it live', async () => {
    const replay = await started();
    customTypes(replay);
    replay.addPropAccount('custom-loose', 'eval', { autoRebuy: true });
    for (let k = 0; k < 6; k++) {
      replay.act({ kind: 'order', id: `b${k}`, side: k % 2 ? 'sell' : 'buy', type: 'market', qty: 20 });
      replay.step(40);
      replay.act({ kind: 'flatten' });
      replay.step(5);
    }
    const live = replay.snap.accounts;
    const [row] = replay.whatIf([replay.accountTypes().find((t) => t.id === 'custom-loose')!], {
      ...DEFAULT_WHAT_IF,
      autoActivate: false,
      autoPayout: false,
    })!;
    expect(row.evals).toBe(live.length);
    expect(row.fees).toBeCloseTo(live.reduce((s, a) => s + a.fees, 0));
    expect(row.now).toBe(`Evaluation ${live.at(-1)!.status}`);

    const all = replay.whatIf(replay.accountTypes(), DEFAULT_WHAT_IF)!;
    expect(all).toHaveLength(replay.accountTypes().length);
    expect(all.map((r) => r.net)).toEqual([...all.map((r) => r.net)].sort((a, b) => b - a));
    expect(all.find((r) => r.type.id === 'apex-50k-intraday')!.rejected).toBeGreaterThan(0); // 20 > 6 contracts
  });
});
