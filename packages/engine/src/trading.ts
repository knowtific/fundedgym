/**
 * Simulated trading account for bar replay: orders, one net position per account, brackets,
 * fills, commissions, closed trades.
 *
 * Event-sourced: every user action is a TradeEvent stamped with the replay clock (the open
 * time of the 1-minute bar on screen when the user acted). Account state is a pure function
 * of (config, events, bars), which makes three things exact and simple:
 *  - stepping back: drop events after the new clock and rebuild,
 *  - resuming a saved session: rebuild from the saved events,
 *  - jumping ahead (next session): run every skipped bar through `onBar`, so stops and
 *    targets that would have hit while you were away do hit.
 *
 * Fill rules (1-minute bars; plan §4.4):
 *  - An action at the clock happens "now": after the clock bar closed, at its close price.
 *    Market orders fill there (plus slippage).
 *  - Working limit/stop orders and position stop-loss/take-profit are checked from the NEXT
 *    bar onwards. A gap through the price fills at the bar's open (worse for stops, better
 *    for limits).
 *  - If one bar reaches both the stop-loss and the take-profit, the STOP is assumed to fill
 *    first (pessimistic) and the trade is flagged `ambiguous`.
 *  - An entry that fills inside a bar can still be stopped out in that same bar
 *    (pessimistic). Its take-profit is only considered from the next bar.
 *  - Slippage (ticks) applies to market and stop fills, including stop-loss exits. Limits
 *    and take-profits fill at their price.
 *
 * Stop management (break-even and trailing stops, set on the order or on the open position):
 *  - Both only ever tighten the stop, never loosen it.
 *  - On each bar the stop is checked FIRST with its old level, then moved using the bar's
 *    best price (high for a long). The new level applies from the next bar: inside one
 *    1-minute bar we cannot know whether the high came before the low, so we assume the worst.
 *  - Not in the bar an order filled inside (its high may have come before the fill).
 *  - A trade stopped out by a moved stop is reported as 'be' or 'trail', not 'sl'.
 */

export type Side = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop';
export type PositionSide = 'long' | 'short';
export type FillReason = 'market' | 'limit' | 'stop' | 'sl' | 'be' | 'trail' | 'tp' | 'close' | 'flatten' | 'liquidation' | 'dll';

/** Trailing stop: follow the best price at `distance` points once the trade is `start` points in profit. */
export interface TrailRule {
  distance: number;
  start: number;
}

/** Auto break-even: once the trade is `trigger` points in profit, move the stop to entry + `offset` points. */
export interface BreakEvenRule {
  trigger: number;
  offset: number;
}

/** Who set the stop where it is now (reported as the exit reason when it fills). */
export type StopKind = 'sl' | 'be' | 'trail';

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface AccountConfig {
  startingBalance: number;
  pointValue: number;
  tickSize: number;
  /** Dollars per contract per side (NQ is about $2). */
  commissionPerSide: number;
  /** Adverse ticks on market and stop fills. */
  slippageTicks: number;
}

export interface WorkingOrder {
  id: string;
  side: Side;
  type: 'limit' | 'stop';
  qty: number;
  price: number;
  sl: number | null;
  tp: number | null;
  placedAt: number;
  trail?: TrailRule | null;
  be?: BreakEvenRule | null;
}

export interface Position {
  side: PositionSide;
  qty: number;
  avg: number;
  sl: number | null;
  tp: number | null;
  openedAt: number;
  /** Bar time of the most recent entry fill (stop can hit in that bar, target cannot). */
  enteredBar: number;
  /** Dollar risk to the stop at entry (0 if no stop), for R multiples. */
  initialRisk: number;
  /** Trailing stop in force, or null. */
  trail: TrailRule | null;
  /** Auto break-even still waiting for its trigger, or null (none, or already done). */
  be: BreakEvenRule | null;
  stopKind: StopKind;
}

export interface Fill {
  t: number;
  side: Side;
  qty: number;
  price: number;
  reason: FillReason;
  orderId?: string;
}

export interface ClosedTrade {
  id: string;
  side: PositionSide;
  qty: number;
  entry: number;
  exit: number;
  entryTime: number;
  exitTime: number;
  gross: number;
  commission: number;
  /** Net of commission. */
  pnl: number;
  /** pnl / initial risk, null when there was no stop at entry. */
  r: number | null;
  exitReason: FillReason;
  ambiguous: boolean;
}

export type TradeEvent =
  | {
      kind: 'order';
      t: number;
      id: string;
      side: Side;
      type: OrderType;
      qty: number;
      price?: number;
      sl?: number | null;
      tp?: number | null;
      trail?: TrailRule | null;
      be?: BreakEvenRule | null;
    }
  | { kind: 'cancel'; t: number; id: string }
  | { kind: 'modifyOrder'; t: number; id: string; price?: number; sl?: number | null; tp?: number | null }
  | { kind: 'bracket'; t: number; sl?: number | null; tp?: number | null }
  | { kind: 'close'; t: number; qty?: number }
  /** Set (or with null, cancel) the open position's trailing stop and/or auto break-even. */
  | { kind: 'manage'; t: number; trail?: TrailRule | null; be?: BreakEvenRule | null }
  /** Move the stop to entry + offset points now. */
  | { kind: 'breakeven'; t: number; offset?: number }
  | { kind: 'flatten'; t: number };

export interface AccountState {
  /** Cash: starting balance + realised P&L - all commissions paid. */
  balance: number;
  position: Position | null;
  orders: WorkingOrder[];
  trades: ClosedTrade[];
  fills: Fill[];
  lastPrice: number;
  lastTime: number;
}

export class TradingError extends Error {}

const EPS = 1e-9;

export class Account {
  state: AccountState;

  constructor(readonly config: AccountConfig) {
    this.state = {
      balance: config.startingBalance,
      position: null,
      orders: [],
      trades: [],
      fills: [],
      lastPrice: NaN,
      lastTime: NaN,
    };
  }

  /** Unrealised P&L of the open position at the last price (before exit commission). */
  unrealized(price = this.state.lastPrice): number {
    const p = this.state.position;
    if (!p || !Number.isFinite(price)) return 0;
    return (p.side === 'long' ? price - p.avg : p.avg - price) * p.qty * this.config.pointValue;
  }

  equity(price = this.state.lastPrice): number {
    return this.state.balance + this.unrealized(price);
  }

  /** Mark the clock bar (the bar the user is looking at when acting). */
  mark(bar: Bar) {
    this.state.lastPrice = bar.c;
    this.state.lastTime = bar.t;
  }

  // ---- user actions -------------------------------------------------------------------

  /** Applies a user action at the current clock. Throws TradingError if it is invalid. */
  apply(ev: TradeEvent): void {
    const s = this.state;
    if (!Number.isFinite(s.lastPrice)) throw new TradingError('No price yet');
    switch (ev.kind) {
      case 'order':
        return this.placeOrder(ev);
      case 'cancel': {
        const before = s.orders.length;
        s.orders = s.orders.filter((o) => o.id !== ev.id);
        if (s.orders.length === before) throw new TradingError('Order not found');
        return;
      }
      case 'modifyOrder': {
        const o = s.orders.find((x) => x.id === ev.id);
        if (!o) throw new TradingError('Order not found');
        const next = { ...o };
        if (ev.price !== undefined) next.price = this.round(ev.price);
        if (ev.sl !== undefined) next.sl = ev.sl === null ? null : this.round(ev.sl);
        if (ev.tp !== undefined) next.tp = ev.tp === null ? null : this.round(ev.tp);
        this.checkBracket(next.side === 'buy' ? 'long' : 'short', next.price, next.sl, next.tp);
        Object.assign(o, next);
        // A modified order that is now marketable fills immediately, like a real exchange.
        if (this.marketable(o, s.lastPrice)) {
          this.fillWorking(o, s.lastPrice, s.lastTime, true);
          this.manageNow();
        }
        return;
      }
      case 'bracket': {
        const p = s.position;
        if (!p) throw new TradingError('No open position');
        const sl = ev.sl === undefined ? p.sl : ev.sl === null ? null : this.round(ev.sl);
        const tp = ev.tp === undefined ? p.tp : ev.tp === null ? null : this.round(ev.tp);
        this.checkBracket(p.side, s.lastPrice, sl, tp);
        if (sl !== p.sl) p.stopKind = 'sl';
        // Removing the stop means "no stop": a trailing stop or break-even must not bring it back.
        if (sl === null) {
          p.trail = null;
          p.be = null;
        }
        p.sl = sl;
        p.tp = tp;
        return;
      }
      case 'manage': {
        const p = s.position;
        if (!p) throw new TradingError('No open position');
        const trail = ev.trail === undefined ? p.trail : ev.trail === null ? null : this.trailRule(ev.trail);
        const be = ev.be === undefined ? p.be : ev.be === null ? null : this.beRule(ev.be);
        p.trail = trail;
        p.be = be;
        // Takes effect now, from the current price (the clock bar's close).
        this.manageStop(p, s.lastPrice);
        return;
      }
      case 'breakeven': {
        const p = s.position;
        if (!p) throw new TradingError('No open position');
        const level = this.beLevel(p, ev.offset ?? 0);
        const long = p.side === 'long';
        if (long ? level >= s.lastPrice - EPS : level <= s.lastPrice + EPS) throw new TradingError('The price is not past break-even yet');
        if (p.sl !== null && (long ? p.sl >= level - EPS : p.sl <= level + EPS)) throw new TradingError('The stop is already at or past break-even');
        p.sl = level;
        p.stopKind = 'be';
        p.be = null;
        return;
      }
      case 'close': {
        const p = s.position;
        if (!p) throw new TradingError('No open position');
        const qty = ev.qty === undefined ? p.qty : Math.min(p.qty, this.qty(ev.qty));
        this.fill(p.side === 'long' ? 'sell' : 'buy', qty, this.slip(s.lastPrice, p.side === 'long' ? 'sell' : 'buy'), s.lastTime, 'close');
        return;
      }
      case 'flatten': {
        s.orders = [];
        const p = s.position;
        if (p) this.fill(p.side === 'long' ? 'sell' : 'buy', p.qty, this.slip(s.lastPrice, p.side === 'long' ? 'sell' : 'buy'), s.lastTime, 'flatten');
        return;
      }
    }
  }

  private placeOrder(ev: Extract<TradeEvent, { kind: 'order' }>) {
    const s = this.state;
    const qty = this.qty(ev.qty);
    const sl = ev.sl == null ? null : this.round(ev.sl);
    const tp = ev.tp == null ? null : this.round(ev.tp);
    const dir: PositionSide = ev.side === 'buy' ? 'long' : 'short';
    const trail = ev.trail == null ? null : this.trailRule(ev.trail);
    const be = ev.be == null ? null : this.beRule(ev.be);
    if (ev.type === 'market') {
      const price = this.slip(s.lastPrice, ev.side);
      this.checkBracket(dir, price, sl, tp);
      this.fill(ev.side, qty, price, s.lastTime, 'market', { sl, tp, trail, be }, ev.id);
      this.manageNow();
      return;
    }
    if (ev.price === undefined || !Number.isFinite(ev.price)) throw new TradingError('Price required');
    const order: WorkingOrder = { id: ev.id, side: ev.side, type: ev.type, qty, price: this.round(ev.price), sl, tp, placedAt: ev.t, trail, be };
    this.checkBracket(dir, order.price, sl, tp);
    if (this.marketable(order, s.lastPrice)) {
      this.fillWorking(order, s.lastPrice, s.lastTime, true);
      this.manageNow();
      return;
    }
    s.orders.push(order);
  }

  /** Would this order trigger at `price` right now? (e.g. a buy limit above the market) */
  private marketable(o: WorkingOrder, price: number) {
    if (o.type === 'limit') return o.side === 'buy' ? price <= o.price + EPS : price >= o.price - EPS;
    return o.side === 'buy' ? price >= o.price - EPS : price <= o.price + EPS;
  }

  private fillWorking(o: WorkingOrder, at: number, t: number, immediate: boolean) {
    this.state.orders = this.state.orders.filter((x) => x.id !== o.id);
    let price = at;
    if (!immediate) price = o.price;
    if (o.type === 'stop') price = this.slip(immediate ? at : price, o.side);
    else if (immediate) price = at; // marketable limit fills at the market (never worse than its limit)
    this.fill(o.side, o.qty, price, t, o.type, { sl: o.sl, tp: o.tp, trail: o.trail, be: o.be }, o.id);
  }

  /**
   * Forced exit by the firm (drawdown breach or daily-loss cut): cancel orders and close the
   * whole position at `price`, no slippage (the firm's liquidation price).
   */
  liquidate(price: number, t: number, reason: FillReason) {
    const s = this.state;
    s.orders = [];
    const p = s.position;
    if (p) this.fill(p.side === 'long' ? 'sell' : 'buy', p.qty, price, t, reason);
  }

  /** Cash leaves the account (a payout). */
  withdraw(amount: number) {
    this.state.balance -= amount;
  }

  // ---- bar processing -----------------------------------------------------------------

  /** Advance the account through one new 1-minute bar. */
  onBar(bar: Bar): void {
    const s = this.state;
    // 1) working entry orders, oldest first
    for (const o of [...s.orders]) {
      if (!s.orders.includes(o)) continue;
      const hit =
        o.type === 'limit'
          ? o.side === 'buy'
            ? bar.l <= o.price + EPS
            : bar.h >= o.price - EPS
          : o.side === 'buy'
            ? bar.h >= o.price - EPS
            : bar.l <= o.price + EPS;
      if (!hit) continue;
      let price: number;
      if (o.type === 'limit') price = o.side === 'buy' ? Math.min(o.price, bar.o) : Math.max(o.price, bar.o);
      else price = this.slip(o.side === 'buy' ? Math.max(o.price, bar.o) : Math.min(o.price, bar.o), o.side);
      s.orders = s.orders.filter((x) => x.id !== o.id);
      this.fill(o.side, o.qty, price, bar.t, o.type, { sl: o.sl, tp: o.tp, trail: o.trail, be: o.be }, o.id);
    }
    // 2) position stop-loss / take-profit
    const p = s.position;
    if (p) {
      const long = p.side === 'long';
      const slHit = p.sl !== null && (long ? bar.l <= p.sl + EPS : bar.h >= p.sl - EPS);
      const tpHit = p.tp !== null && p.enteredBar !== bar.t && (long ? bar.h >= p.tp - EPS : bar.l <= p.tp + EPS);
      const exitSide: Side = long ? 'sell' : 'buy';
      if (slHit) {
        // Gap through the stop fills at the open; then slippage.
        const raw = p.enteredBar === bar.t ? p.sl! : long ? Math.min(p.sl!, bar.o) : Math.max(p.sl!, bar.o);
        this.fill(exitSide, p.qty, this.slip(raw, exitSide), bar.t, p.stopKind, undefined, undefined, tpHit || p.enteredBar === bar.t);
      } else if (tpHit) {
        const raw = long ? Math.max(p.tp!, bar.o) : Math.min(p.tp!, bar.o);
        this.fill(exitSide, p.qty, raw, bar.t, 'tp');
      }
    }
    // 3) break-even / trailing stop, moved by this bar's best price. The high (for a long) always
    //    comes before the close, so a close through the moved stop means it was hit at that
    //    level inside this bar.
    const q = s.position;
    if (q && q.enteredBar !== bar.t && (q.trail || q.be)) {
      const long = q.side === 'long';
      const before = q.sl;
      this.manageStop(q, long ? bar.h : bar.l);
      if (q.sl !== null && q.sl !== before && (long ? bar.c <= q.sl + EPS : bar.c >= q.sl - EPS)) {
        const exitSide: Side = long ? 'sell' : 'buy';
        this.fill(exitSide, q.qty, this.slip(q.sl, exitSide), bar.t, q.stopKind);
      }
    }
    this.mark(bar);
  }

  // ---- fills --------------------------------------------------------------------------

  private fill(
    side: Side,
    qty: number,
    price: number,
    t: number,
    reason: FillReason,
    bracket?: { sl: number | null; tp: number | null; trail?: TrailRule | null; be?: BreakEvenRule | null },
    orderId?: string,
    ambiguous = false,
  ) {
    const s = this.state;
    const c = this.config;
    price = this.round(price);
    s.fills.push({ t, side, qty, price, reason, orderId });
    s.balance -= c.commissionPerSide * qty;
    const dir: PositionSide = side === 'buy' ? 'long' : 'short';
    let p = s.position;
    let remaining = qty;

    if (p && p.side !== dir) {
      // Closing (fully or partly), possibly reversing.
      const closeQty = Math.min(remaining, p.qty);
      const gross = (p.side === 'long' ? price - p.avg : p.avg - price) * closeQty * c.pointValue;
      const commission = 2 * c.commissionPerSide * closeQty;
      const riskShare = p.initialRisk * (closeQty / p.qty);
      const pnl = gross - commission;
      s.balance += gross;
      s.trades.push({
        id: `T${s.trades.length + 1}`,
        side: p.side,
        qty: closeQty,
        entry: p.avg,
        exit: price,
        entryTime: p.openedAt,
        exitTime: t,
        gross,
        commission,
        pnl,
        r: riskShare > 0 ? pnl / riskShare : null,
        exitReason: reason,
        ambiguous,
      });
      p.initialRisk -= riskShare;
      p.qty -= closeQty;
      remaining -= closeQty;
      if (p.qty === 0) {
        s.position = null;
        p = null;
      }
    }
    if (remaining <= 0) return;

    if (!p) {
      const sl = bracket?.sl ?? null;
      const tp = bracket?.tp ?? null;
      s.position = {
        side: dir,
        qty: remaining,
        avg: price,
        sl,
        tp,
        openedAt: t,
        enteredBar: t,
        initialRisk: sl === null ? 0 : Math.abs(price - sl) * remaining * c.pointValue,
        trail: bracket?.trail ?? null,
        be: bracket?.be ?? null,
        stopKind: 'sl',
      };
      return;
    }
    // Adding to the position in the same direction.
    const total = p.qty + remaining;
    p.avg = (p.avg * p.qty + price * remaining) / total;
    p.qty = total;
    p.enteredBar = t;
    if (bracket?.sl != null) {
      p.sl = bracket.sl;
      p.stopKind = 'sl';
    }
    if (bracket?.tp != null) p.tp = bracket.tp;
    if (bracket?.trail) p.trail = bracket.trail;
    if (bracket?.be) p.be = bracket.be;
    p.initialRisk = p.sl === null ? 0 : Math.abs(p.avg - p.sl) * p.qty * c.pointValue;
  }

  // ---- stop management ----------------------------------------------------------------

  /** Tighten the stop for break-even / trailing, given the best price reached (`best`). */
  private manageStop(p: Position, best: number) {
    const long = p.side === 'long';
    const gain = long ? best - p.avg : p.avg - best;
    const tighter = (level: number) => p.sl === null || (long ? level > p.sl + EPS : level < p.sl - EPS);
    if (p.be && gain >= p.be.trigger - EPS) {
      const level = this.beLevel(p, p.be.offset);
      if (tighter(level)) {
        p.sl = level;
        p.stopKind = 'be';
      }
      p.be = null;
    }
    if (p.trail && (p.trail.start <= 0 || gain >= p.trail.start - EPS)) {
      // Never nearer than the trail distance: round away from the price.
      const tick = this.config.tickSize;
      const level = long ? Math.floor((best - p.trail.distance) / tick + EPS) * tick : Math.ceil((best + p.trail.distance) / tick - EPS) * tick;
      if (tighter(level)) {
        p.sl = level;
        p.stopKind = 'trail';
      }
    }
  }

  /** A position just opened at the clock: apply its stop management from the current price. */
  private manageNow() {
    const p = this.state.position;
    if (p && (p.trail || p.be)) this.manageStop(p, this.state.lastPrice);
  }

  /** Entry + offset points, on the tick grid, rounded in the trade's favour. */
  private beLevel(p: Position, offset: number) {
    const tick = this.config.tickSize;
    return p.side === 'long' ? Math.ceil((p.avg + offset) / tick - EPS) * tick : Math.floor((p.avg - offset) / tick + EPS) * tick;
  }

  private trailRule(r: TrailRule): TrailRule {
    if (!(r.distance > 0) || !Number.isFinite(r.distance)) throw new TradingError('Trailing distance must be above 0');
    const start = r.start ?? 0;
    if (!(start >= 0) || !Number.isFinite(start)) throw new TradingError('Trailing start must be 0 or more');
    return { distance: r.distance, start };
  }

  private beRule(r: BreakEvenRule): BreakEvenRule {
    if (!(r.trigger > 0) || !Number.isFinite(r.trigger)) throw new TradingError('Break-even trigger must be above 0');
    const offset = r.offset ?? 0;
    if (!Number.isFinite(offset) || offset >= r.trigger) throw new TradingError('Break-even offset must be smaller than its trigger');
    return { trigger: r.trigger, offset };
  }

  // ---- helpers ------------------------------------------------------------------------

  private round(price: number) {
    const tick = this.config.tickSize;
    return Math.round(price / tick) * tick;
  }

  private slip(price: number, side: Side) {
    const d = this.config.slippageTicks * this.config.tickSize;
    return side === 'buy' ? price + d : price - d;
  }

  private qty(q: number) {
    if (!Number.isInteger(q) || q < 1) throw new TradingError('Quantity must be a whole number ≥ 1');
    return q;
  }

  private checkBracket(side: PositionSide, ref: number, sl: number | null, tp: number | null) {
    if (side === 'long') {
      if (sl !== null && sl >= ref) throw new TradingError('Stop-loss for a long must be below the entry/current price');
      if (tp !== null && tp <= ref) throw new TradingError('Take-profit for a long must be above the entry/current price');
    } else {
      if (sl !== null && sl <= ref) throw new TradingError('Stop-loss for a short must be above the entry/current price');
      if (tp !== null && tp >= ref) throw new TradingError('Take-profit for a short must be below the entry/current price');
    }
  }
}

/**
 * Rebuild an account from its events by replaying bars. `bars(i)` returns bar i of a
 * contiguous 1-minute series, and `indexOf(t)` the index of the bar opening at time t.
 * Replays from the bar of the first event up to and including `toIndex`.
 */
export function rebuildAccount(
  config: AccountConfig,
  events: TradeEvent[],
  bars: (i: number) => Bar,
  indexOf: (t: number) => number,
  toIndex: number,
): Account {
  const acc = new Account(config);
  if (!events.length) {
    if (toIndex >= 0) acc.mark(bars(toIndex));
    return acc;
  }
  const byTime = new Map<number, TradeEvent[]>();
  for (const e of events) {
    if (!byTime.has(e.t)) byTime.set(e.t, []);
    byTime.get(e.t)!.push(e);
  }
  const start = indexOf(events[0].t);
  if (start < 0) throw new TradingError('Events start before the loaded bars');
  for (let i = start; i <= toIndex; i++) {
    const bar = bars(i);
    if (i === start) acc.mark(bar);
    else acc.onBar(bar);
    for (const e of byTime.get(bar.t) ?? []) {
      try {
        acc.apply(e);
      } catch {
        // An event that was valid when placed is always valid on replay; ignore defensively.
      }
    }
  }
  return acc;
}

export interface AccountStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  net: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  avgR: number | null;
  maxDrawdown: number;
  commissions: number;
  ambiguous: number;
}

export function accountStats(trades: ClosedTrade[]): AccountStats {
  let gp = 0;
  let gl = 0;
  let wins = 0;
  let losses = 0;
  let commissions = 0;
  let rSum = 0;
  let rN = 0;
  let eq = 0;
  let peak = 0;
  let dd = 0;
  let amb = 0;
  for (const t of trades) {
    if (t.pnl > 0) {
      gp += t.pnl;
      wins++;
    } else {
      gl += -t.pnl;
      losses++;
    }
    commissions += t.commission;
    if (t.r !== null) {
      rSum += t.r;
      rN++;
    }
    if (t.ambiguous) amb++;
    eq += t.pnl;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const n = trades.length;
  return {
    trades: n,
    wins,
    losses,
    winRate: n ? wins / n : null,
    net: gp - gl,
    grossProfit: gp,
    grossLoss: gl,
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : null,
    avgWin: wins ? gp / wins : null,
    avgLoss: losses ? gl / losses : null,
    avgR: rN ? rSum / rN : null,
    maxDrawdown: dd,
    commissions,
    ambiguous: amb,
  };
}
