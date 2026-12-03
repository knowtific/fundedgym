/**
 * Prop-firm accounts, simulated bar by bar on top of the trading Account.
 *
 * A PropAccount is an evaluation or a funded account of an account type (`PropPreset`: Apex
 * 50K Intraday, Topstep 50K, or the user's own). Each 1-minute bar it applies the firm's rules:
 *
 *  - Drawdown threshold. `static`: start − maxDD. `intraday`: trails the highest EQUITY reached
 *    (open profit counts, as Apex does in real time). `eod`: trails the highest END-OF-DAY
 *    balance, enforced intraday. It never moves down and stops at start + `trailStopsAt`.
 *    The breach test uses the threshold from BEFORE this bar's new high (1-minute bars cannot
 *    order a rally and a dip). On a breach the position is liquidated at the exact price where
 *    equity touched it (a gap: the open) and the account is BLOWN.
 *  - Daily loss limit, on the day's P&L including open positions. `lockout`: locked until the
 *    next trading day, the open trade runs. `lockout-cut`: the position is also closed at the
 *    limit (Apex PA). `fail`: closed at the limit and the account is blown (a hard breach).
 *  - Scaling (funded): the previous close's profit picks a tier, which sets the maximum
 *    contracts and the daily loss limit for the next session (Apex PA levels).
 *  - Contract limit: an order that would take the position above the limit is rejected.
 *  - Flat by (e.g. 16:59 New York): a position still open then is closed, and new orders are
 *    refused until the next trading day.
 *  - Evaluation: PASSES with closed profit ≥ target, enough trading days and consistency,
 *    either at once (`instant`) or at the day's close (`close`, as Apex reviews it). Minimum
 *    days and consistency defer a pass, never fail it. EXPIRED after the access period.
 *  - Funded: payouts on request (qualifying days since the last payout, consistency since the
 *    last payout, cap ladder, safety net, split); CLOSED after the last payout or for
 *    inactivity (too few profitable days in a rolling window).
 *  - Fees: evaluation fee at purchase (re-billed every 30 days if monthly), activation fee
 *    when a funded account is created.
 *
 * Trading days roll at the symbol's trading-day start (18:00 New York for CME): the caller
 * passes each bar's trading-day key and its minute of the day in exchange time.
 */
import { Account, Bar, TradeEvent, TradingError } from './trading.js';
import { LUCID_PRESETS, TOPSTEP_PRESETS, TRADEIFY_PRESETS } from './firms.js';

export type DrawdownKind = 'static' | 'intraday' | 'eod';
export type DllMode = 'none' | 'lockout' | 'lockout-cut' | 'fail';
export type PassCheck = 'instant' | 'close';
export type PropPhase = 'eval' | 'funded';
export type PropStatus = 'active' | 'locked' | 'passed' | 'blown' | 'expired' | 'closed';

/** A scaling level: from this profit (balance − start, at the previous close) upward. */
export interface ScalingTier {
  minProfit: number;
  maxContracts: number;
  dailyLossLimit: number | null;
}

export interface PhaseRules {
  maxDrawdown: number;
  drawdown: DrawdownKind;
  /** The trailing threshold stops at start + this; null = it trails forever. */
  trailStopsAt: number | null;
  dailyLossLimit: number | null;
  dllMode: DllMode;
  /** Largest profitable day must be below this share of profit (0.5 = 50%), or null. */
  consistencyPct: number | null;
  /** Maximum open contracts (minis; 10 micros = 1), or null. */
  maxContracts: number | null;
  /** Levels by profit; when set they replace maxContracts and dailyLossLimit. */
  scaling: ScalingTier[] | null;
  /** A best day exactly AT the consistency limit passes ("at or below"); Apex says "under". */
  consistencyInclusive?: boolean;
  /** Funded: the consistency limit by payout number (Tradeify Lightning 20%, 25%, 30%…); the last repeats. */
  consistencyByPayout?: number[] | null;
  /**
   * Growing daily loss limit (Lucid's "LucidScale"): once the best end-of-day profit is above
   * `dllScaleAfter`, the limit is the larger of the fixed one and `dllScalePct` × that profit.
   */
  dllScalePct?: number | null;
  dllScaleAfter?: number | null;
}

export interface PayoutRules {
  qualifyingDays: number;
  minDayProfit: number;
  minAmount: number;
  /** Per-payout caps, by payout number; the last repeats. */
  caps: number[];
  /** Trader's share (0.9 = 90%). */
  split: number;
  /** Profit above the start that must stay in the account after a payout. */
  safetyNet: number;
  maxPayouts: number | null;
  /** A payout is at most this share of the profit (Topstep: 50% of the balance), or null. */
  maxPctOfProfit?: number | null;
  /** Older name of `payoutLocksFloor` (kept for saved account types). */
  floorToStartAfterPayout?: boolean;
  /**
   * A payout locks the drawdown threshold at its final level, start + the trail stop (Topstep's
   * "MLL set to $0", Lucid's and Tradeify's "locked" balance), even if the trail had not got there.
   */
  payoutLocksFloor?: boolean;
  /** Profit needed since the last payout, by payout number (the last repeats). Lucid's "profit goal". */
  minCycleProfit?: number[] | null;
  /** Profit above the start needed to REQUEST a payout (the payout itself may go below it). */
  minBalance?: number | null;
  /** From the 2nd payout: at most this multiple of the profit made since the last one (Tradeify Daily: 2). */
  maxCycleMultiple?: number | null;
}

export interface InactivityRule {
  /** Rolling window in calendar days. */
  windowDays: number;
  /** Profitable days needed inside the window. */
  minDays: number;
  /** A day counts when its net P&L is at least this. */
  minProfit: number;
}

export interface PropPreset {
  id: string;
  firm: string;
  name: string;
  accountSize: number;
  evalFee: number;
  evalFeeMonthly: boolean;
  activationFee: number;
  target: number;
  minDays: number;
  /** Evaluation access period in calendar days, or null. */
  evalExpiryDays: number | null;
  /** When a reached target counts: at once, or at the day's close. */
  passCheck: PassCheck;
  /** Days after passing to activate the funded account, or null (no deadline). */
  activationWindowDays: number | null;
  eval: PhaseRules;
  funded: PhaseRules;
  payout: PayoutRules;
  /** Funded accounts only. */
  inactivity: InactivityRule | null;
  /** "HH:MM" in exchange time: positions are closed and new orders refused until the next day. */
  flatBy: string | null;
  /** Most funded accounts of this firm active at once, or null. */
  maxFunded: number | null;
  commissionPerSide: number;
  /** Where and when the rules were checked, and caveats. */
  verified: string;
  notes: string;
  /** Made by the user (editable), not built in. */
  custom?: boolean;
  /** Sold straight to funded: no evaluation (LucidDirect, Tradeify Lightning). The price is `evalFee`. */
  noEval?: boolean;
  /** The user's edit of a built-in type (same id): it replaces the firm's version until reset. */
  edited?: boolean;
}

export interface PropLogEntry {
  t: number;
  kind: 'created' | 'fee' | 'locked' | 'unlocked' | 'passed' | 'blown' | 'expired' | 'payout' | 'closed' | 'flat' | 'tier';
  text: string;
  amount?: number;
}

export type PropAction = TradeEvent | { kind: 'payout'; t: number };

export interface PropAccountOptions {
  pointValue: number;
  tickSize: number;
  slippageTicks: number;
  commissionPerSide?: number;
  /** Discount on the evaluation fee (a coupon), 0–1. */
  evalDiscount?: number;
  /** How much one contract counts against the contract limit: 0.1 for micros (10 micros = 1). */
  contractWeight?: number;
}

const EPS = 1e-9;
const DAY_MS = 86_400_000;

const parseHm = (s: string | null) => {
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export class PropAccount {
  readonly acc: Account;
  /** 0.1 for micros: firms count 10 micros as one contract. */
  readonly contractWeight: number;
  status: PropStatus = 'active';
  /** Highest equity (intraday) or end-of-day balance (eod) reached. */
  peak: number;
  /** The drawdown threshold: never moves down. */
  private threshold: number;
  dayKey: number | null = null;
  dayStartBalance: number;
  private dayTraded = false;
  private flatDone = false;
  /** Minute of the day (exchange time) of the last bar seen. */
  private minute: number | null = null;
  private lastBarT: number;
  /** Closed trading days. */
  days: Array<{ key: number; t: number; pnl: number; traded: boolean }> = [];
  tradingDays = 0;
  /** Qualifying payout days since the last payout. */
  qualifyingDays = 0;
  /** Index in `days` where the current payout period starts (the day of the last payout). */
  private payoutFromDay = 0;
  /**
   * A payout can be taken mid-day: the P&L made that day BEFORE it belongs to the old period,
   * the rest of the day to the new one (consistency and qualifying days).
   */
  private payoutDayKey: number | null = null;
  private payoutCarry = 0;
  payouts: Array<{ t: number; amount: number; received: number }> = [];
  fees = 0;
  log: PropLogEntry[] = [];
  passedAt: number | null = null;
  /** Current scaling level (1-based), funded accounts with scaling. */
  tier = 1;
  /** Highest end-of-day profit (for a growing daily loss limit). */
  peakEodProfit = 0;
  private lastFeeAt: number;
  private lastPayoutBalance: number;
  private flatByMin: number | null;

  constructor(
    readonly preset: PropPreset,
    readonly phase: PropPhase,
    readonly createdAt: number,
    o: PropAccountOptions,
  ) {
    this.contractWeight = o.contractWeight ?? 1;
    this.acc = new Account({
      startingBalance: preset.accountSize,
      pointValue: o.pointValue,
      tickSize: o.tickSize,
      commissionPerSide: o.commissionPerSide ?? preset.commissionPerSide,
      slippageTicks: o.slippageTicks,
    });
    this.peak = preset.accountSize;
    this.threshold = preset.accountSize - this.rules.maxDrawdown;
    this.dayStartBalance = preset.accountSize;
    this.lastFeeAt = createdAt;
    this.lastBarT = createdAt;
    this.lastPayoutBalance = preset.accountSize;
    this.flatByMin = parseHm(preset.flatBy);
    this.note(createdAt, 'created', `${phase === 'eval' ? 'Evaluation' : 'Funded account'} opened (${preset.name})`);
    const discount = Math.min(1, Math.max(0, o.evalDiscount ?? 0));
    const off = discount > 0 ? ` (${Math.round(discount * 100)}% off)` : '';
    if (phase === 'eval' && preset.evalFee > 0) this.charge(createdAt, preset.evalFee * (1 - discount), `Evaluation fee${off}`);
    // A straight-to-funded account is bought, not earned: its price is charged when it opens.
    if (phase === 'funded' && preset.noEval && preset.evalFee > 0) this.charge(createdAt, preset.evalFee * (1 - discount), `Account price${off}`);
    if (phase === 'funded' && preset.activationFee > 0) this.charge(createdAt, preset.activationFee, 'Activation fee');
  }

  get rules(): PhaseRules {
    return this.phase === 'eval' ? this.preset.eval : this.preset.funded;
  }

  get start() {
    return this.preset.accountSize;
  }

  /** Current drawdown threshold (equity at which the account is blown). */
  floor(): number {
    return this.threshold;
  }

  /** Threshold implied by a high-water mark (before the never-down rule). */
  private thresholdFor(peak: number) {
    const r = this.rules;
    if (r.drawdown === 'static') return this.start - r.maxDrawdown;
    let f = peak - r.maxDrawdown;
    if (r.trailStopsAt !== null) f = Math.min(f, this.start + r.trailStopsAt);
    return f;
  }

  private raisePeak(v: number) {
    if (v <= this.peak) return;
    this.peak = v;
    this.threshold = Math.max(this.threshold, this.thresholdFor(v));
  }

  /** Closed profit since the account opened. */
  get profit() {
    return this.acc.state.balance - this.start;
  }

  /** The scaling level in force, if the phase scales. */
  get currentTier(): ScalingTier | null {
    const s = this.rules.scaling;
    return s && s.length ? s[Math.min(this.tier, s.length) - 1] : null;
  }

  get maxContracts(): number | null {
    return this.currentTier?.maxContracts ?? this.rules.maxContracts;
  }

  get dailyLossLimit(): number | null {
    if (this.rules.dllMode === 'none') return null;
    const t = this.currentTier;
    const fixed = t ? t.dailyLossLimit : this.rules.dailyLossLimit;
    const { dllScalePct: pct, dllScaleAfter: after } = this.rules;
    if (fixed !== null && pct != null && after != null && this.peakEodProfit > after + EPS) return Math.max(fixed, this.peakEodProfit * pct);
    return fixed;
  }

  private note(t: number, kind: PropLogEntry['kind'], text: string, amount?: number) {
    this.log.push({ t, kind, text, amount });
  }

  private charge(t: number, amount: number, what: string) {
    this.fees += amount;
    this.note(t, 'fee', `${what}: $${amount.toFixed(2)}`, amount);
  }

  /** Trading days so far, today included once it has a trade. */
  get daysTraded() {
    return this.tradingDays + (this.dayTraded ? 1 : 0);
  }

  /** P&L of the current trading day, open positions included. */
  get dayPnl() {
    return this.acc.equity() - this.dayStartBalance;
  }

  private get pastFlatBy() {
    return this.flatByMin !== null && this.minute !== null && this.minute >= this.flatByMin && this.minute < 18 * 60;
  }

  /** User or copier action. Throws TradingError if the account may not take it. */
  apply(a: PropAction) {
    if (a.kind === 'payout') return this.payout(a.t);
    const exits = a.kind === 'close' || a.kind === 'flatten' || a.kind === 'cancel';
    if (this.status === 'locked' && !exits) throw new TradingError('Locked for today (daily loss limit)');
    if (this.status !== 'active' && this.status !== 'locked') throw new TradingError(`Account is ${this.status}`);
    if (a.kind === 'order') {
      if (this.pastFlatBy) throw new TradingError(`No new orders after ${this.preset.flatBy} until the next session`);
      const max = this.maxContracts;
      if (max !== null) {
        const p = this.acc.state.position;
        const dir = a.side === 'buy' ? 'long' : 'short';
        const after = !p ? a.qty : p.side === dir ? p.qty + a.qty : Math.abs(p.qty - a.qty);
        const w = this.contractWeight;
        if (after * w > max + EPS) {
          const micros = w < 1 ? ` (${Math.round(max / w)} micros)` : '';
          throw new TradingError(`Order rejected: more than ${max} contract${max === 1 ? '' : 's'}${micros}`);
        }
      }
    }
    this.acc.apply(a);
    if (a.kind === 'order') this.dayTraded = true;
  }

  // ---- days ---------------------------------------------------------------------------

  private closeDay() {
    if (this.dayKey === null) return;
    const t = this.lastBarT;
    // Nobody may hold through the close: anything still open goes at the last price.
    if (this.flatByMin !== null && this.acc.state.position && (this.status === 'active' || this.status === 'locked')) this.forceFlat(this.acc.state.lastPrice, t);
    const pnl = this.acc.equity() - this.dayStartBalance;
    this.days.push({ key: this.dayKey, t, pnl, traded: this.dayTraded });
    if (this.dayTraded) this.tradingDays++;
    const live = this.status === 'active' || this.status === 'locked';
    if (this.status === 'locked') {
      this.status = 'active';
      this.note(t, 'unlocked', 'New trading day: daily loss limit reset');
    }
    if (!live) return;
    if (this.rules.drawdown === 'eod') this.raisePeak(this.acc.equity());
    this.peakEodProfit = Math.max(this.peakEodProfit, this.acc.state.balance - this.start);
    if (this.phase === 'funded' && this.dayTraded && this.periodPnl(this.dayKey, pnl) >= this.preset.payout.minDayProfit - EPS) this.qualifyingDays++;
    if (this.phase === 'eval' && this.preset.passCheck === 'close') this.checkPass(t, false);
    if (this.phase === 'funded') {
      this.checkInactivity(t);
      this.updateTier(t);
    }
  }

  private openDay(key: number) {
    this.dayKey = key;
    this.dayStartBalance = this.acc.equity();
    this.dayTraded = false;
    this.flatDone = false;
  }

  private updateTier(t: number) {
    const s = this.rules.scaling;
    if (!s || !s.length) return;
    const profit = this.acc.state.balance - this.start;
    let level = 1;
    s.forEach((tier, i) => {
      if (profit >= tier.minProfit - EPS) level = i + 1;
    });
    if (level !== this.tier) {
      const tier = s[level - 1];
      this.note(t, 'tier', `Level ${level}: ${tier.maxContracts} contracts, daily loss limit ${tier.dailyLossLimit === null ? 'none' : money(tier.dailyLossLimit)}`);
      this.tier = level;
    }
  }

  private checkInactivity(t: number) {
    const r = this.preset.inactivity;
    if (!r || t - this.createdAt < r.windowDays * DAY_MS) return;
    const since = t - r.windowDays * DAY_MS;
    const good = this.days.filter((d) => d.t > since && d.pnl >= r.minProfit - EPS).length;
    if (good < r.minDays) {
      this.status = 'closed';
      this.note(t, 'closed', `Closed for inactivity: fewer than ${r.minDays} days of ${money(r.minProfit)}+ in ${r.windowDays} days`);
    }
  }

  /** Pass the evaluation if every requirement is met. `intraday`: today is still open. */
  private checkPass(t: number, intraday: boolean) {
    if (this.status !== 'active' || this.acc.state.position || this.profit < this.preset.target - EPS) return;
    const days = this.tradingDays + (intraday && this.dayTraded ? 1 : 0);
    if (days < this.preset.minDays) return;
    if (!this.consistencyOk(this.rules.consistencyPct, this.profit, intraday ? this.dayPnl : null, 0)) return;
    this.acc.state.orders = [];
    this.status = 'passed';
    this.passedAt = t;
    this.note(t, 'passed', `Target ${money(this.preset.target)} reached in ${days} trading day${days === 1 ? '' : 's'}: evaluation PASSED`);
  }

  // ---- bar processing -----------------------------------------------------------------

  /** Start the account on the bar it is opened at (no rules run on that bar). */
  begin(bar: Bar, dayKey: number, minute: number | null = null) {
    this.acc.mark(bar);
    this.dayKey = dayKey;
    this.minute = minute;
    this.lastBarT = bar.t;
  }

  /** One 1-minute bar. `minute` = minute of the day in exchange time (for flat-by). */
  onBar(bar: Bar, dayKey: number, minute: number | null = null) {
    if (this.dayKey !== dayKey) {
      this.closeDay();
      this.openDay(dayKey);
    }
    this.minute = minute;
    this.lastBarT = bar.t;
    if (this.status !== 'active' && this.status !== 'locked') {
      this.acc.mark(bar);
      return;
    }

    // Monthly evaluation re-bill.
    if (this.phase === 'eval' && this.preset.evalFeeMonthly && bar.t - this.lastFeeAt >= 30 * DAY_MS) {
      this.lastFeeAt += 30 * DAY_MS;
      this.charge(bar.t, this.preset.evalFee, 'Monthly evaluation fee');
    }
    // Access period over.
    if (this.phase === 'eval' && this.preset.evalExpiryDays !== null && bar.t - this.createdAt >= this.preset.evalExpiryDays * DAY_MS) {
      if (this.acc.state.position) this.acc.liquidate(bar.o, bar.t, 'liquidation');
      this.acc.state.orders = [];
      this.acc.mark(bar);
      this.status = 'expired';
      this.note(bar.t, 'expired', `Evaluation expired after ${this.preset.evalExpiryDays} days`);
      return;
    }
    // Flat by the close.
    if (this.pastFlatBy && !this.flatDone) {
      this.flatDone = true;
      if (this.acc.state.position || this.acc.state.orders.length) this.forceFlat(bar.o, bar.t);
    }

    // A position carried into this bar meets the firm's stop (threshold, or the DLL) before its
    // own stop-loss when the firm's price is nearer: liquidate there, never at the worse SL.
    if (this.firmStopBeforeOwn(bar)) return;

    const fillsBefore = this.acc.state.fills.length;
    this.acc.onBar(bar);
    if (this.acc.state.fills.length > fillsBefore) this.dayTraded = true;

    const pos = this.acc.state.position;
    const worst = pos ? (pos.side === 'long' ? bar.l : bar.h) : bar.c;
    const best = pos ? (pos.side === 'long' ? bar.h : bar.l) : bar.c;
    const eqWorst = this.acc.equity(worst);
    const floor = this.threshold;

    // 1) Drawdown threshold.
    if (eqWorst <= floor + EPS) {
      if (pos) this.acc.liquidate(this.priceAtEquity(floor, bar), bar.t, 'liquidation');
      this.acc.state.orders = [];
      this.status = 'blown';
      this.note(bar.t, 'blown', `Drawdown threshold ${money(floor)} touched: account ${this.phase === 'eval' ? 'failed' : 'closed'}`);
      return;
    }
    if (this.rules.drawdown === 'intraday') this.raisePeak(this.acc.equity(best));

    // 2) Daily loss limit.
    const dll = this.dailyLossLimit;
    if (dll !== null && this.status === 'active' && eqWorst - this.dayStartBalance <= -dll + EPS) {
      const mode = this.rules.dllMode;
      if ((mode === 'lockout-cut' || mode === 'fail') && pos) this.acc.liquidate(this.priceAtEquity(this.dayStartBalance - dll, bar), bar.t, 'dll');
      this.acc.state.orders = [];
      this.hitDll(bar.t, dll, mode === 'lockout' && pos !== null);
      if (this.status !== 'active') return;
    }

    // 3) Evaluation target (instant check).
    if (this.phase === 'eval' && this.preset.passCheck === 'instant') this.checkPass(bar.t, true);
  }

  private hitDll(t: number, dll: number, running: boolean) {
    if (this.rules.dllMode === 'fail') {
      this.status = 'blown';
      this.note(t, 'blown', `Daily loss limit −${money(dll)} reached: hard breach, account ${this.phase === 'eval' ? 'failed' : 'closed'}`);
      return;
    }
    this.status = 'locked';
    this.note(t, 'locked', `Daily loss limit −${money(dll)} reached: ${running ? 'open trade runs, ' : 'position closed, '}no new orders until the next session`);
  }

  private forceFlat(price: number, t: number) {
    this.acc.state.orders = [];
    if (this.acc.state.position) {
      this.acc.liquidate(price, t, 'flatten');
      this.note(t, 'flat', `Position closed at ${this.preset.flatBy}: the firm does not allow holding through the close`);
    }
  }

  /**
   * The nearest forced-exit level for the open position: the threshold and, when the daily
   * loss limit closes positions, the day's −DLL. Null when flat.
   */
  private firmStop(): { equity: number; reason: 'liquidation' | 'dll' } | null {
    if (!this.acc.state.position) return null;
    const floor = this.threshold;
    const dll = this.dailyLossLimit;
    const mode = this.rules.dllMode;
    if (dll !== null && (mode === 'lockout-cut' || mode === 'fail') && this.status === 'active') {
      const dllEq = this.dayStartBalance - dll;
      if (dllEq > floor) return { equity: dllEq, reason: 'dll' };
    }
    return { equity: floor, reason: 'liquidation' };
  }

  /** Handles a carried position that reaches the firm's stop before its own SL. True if it did. */
  private firmStopBeforeOwn(bar: Bar): boolean {
    const p = this.acc.state.position;
    const stop = this.firmStop();
    if (!p || !stop) return false;
    const per = p.qty * this.acc.config.pointValue;
    const level = p.side === 'long' ? p.avg + (stop.equity - this.acc.state.balance) / per : p.avg - (stop.equity - this.acc.state.balance) / per;
    const reached = p.side === 'long' ? bar.l <= level + EPS : bar.h >= level - EPS;
    if (!reached) return false;
    const ownFirst = p.sl !== null && (p.side === 'long' ? p.sl >= level - EPS : p.sl <= level + EPS);
    if (ownFirst) return false;
    const tick = this.acc.config.tickSize;
    let price = p.side === 'long' ? Math.ceil(level / tick - EPS) * tick : Math.floor(level / tick + EPS) * tick;
    // A gap through the level fills at the open.
    if (p.side === 'long' && bar.o < price) price = bar.o;
    if (p.side === 'short' && bar.o > price) price = bar.o;
    this.acc.liquidate(price, bar.t, stop.reason);
    this.acc.state.orders = [];
    this.acc.mark(bar);
    if (stop.reason === 'dll') this.hitDll(bar.t, this.dailyLossLimit!, false);
    else {
      this.status = 'blown';
      this.note(bar.t, 'blown', `Drawdown threshold ${money(this.threshold)} touched: account ${this.phase === 'eval' ? 'failed' : 'closed'}`);
    }
    return true;
  }

  /** Price at which equity equals `target` for the open position, clamped to the bar's range. */
  private priceAtEquity(target: number, bar: Bar): number {
    const p = this.acc.state.position!;
    const per = p.qty * this.acc.config.pointValue;
    const bal = this.acc.state.balance;
    const raw = p.side === 'long' ? p.avg + (target - bal) / per : p.avg - (target - bal) / per;
    const tick = this.acc.config.tickSize;
    const snapped = p.side === 'long' ? Math.ceil(raw / tick) * tick : Math.floor(raw / tick) * tick;
    return Math.min(bar.h, Math.max(bar.l, snapped));
  }

  /**
   * Consistency: the largest profitable day (from day index `fromDay`, plus `today` when given)
   * must be below `pct` of `total`. Null pct: no rule.
   */
  consistencyOk(pct: number | null, total: number, today: number | null, fromDay: number): boolean {
    if (pct === null) return true;
    if (total <= EPS) return false;
    const pnls = this.days.slice(fromDay).map((d) => this.periodPnl(d.key, d.pnl));
    if (today !== null) pnls.push(this.periodPnl(this.dayKey, today));
    const best = Math.max(0, ...pnls);
    if (best === 0) return true;
    return this.rules.consistencyInclusive ? best <= pct * total + EPS : best < pct * total - EPS;
  }

  /** The consistency limit for the next payout (it can change with the payout number). */
  get payoutConsistency(): number | null {
    const by = this.rules.consistencyByPayout;
    return by && by.length ? by[Math.min(this.payouts.length, by.length - 1)] : this.rules.consistencyPct;
  }

  /** A day's P&L counted in the current payout period (the payout day: only after the payout). */
  private periodPnl(key: number | null, pnl: number) {
    return key !== null && key === this.payoutDayKey ? pnl - this.payoutCarry : pnl;
  }

  // ---- payouts ------------------------------------------------------------------------

  /** Why a payout is not possible now, or null when it is. */
  payoutBlocker(): string | null {
    if (this.phase !== 'funded') return 'Only funded accounts get payouts';
    if (this.status !== 'active' && this.status !== 'locked') return `Account is ${this.status}`;
    if (this.acc.state.position) return 'Close the position first';
    const pr = this.preset.payout;
    if (this.qualifyingDays < pr.qualifyingDays)
      return pr.minDayProfit > 0 ? `${this.qualifyingDays}/${pr.qualifyingDays} qualifying days (≥ ${money(pr.minDayProfit)})` : `${this.qualifyingDays}/${pr.qualifyingDays} trading days`;
    const profit = this.acc.state.balance - this.start;
    if (pr.minBalance != null && profit < pr.minBalance - EPS) return `Balance must reach ${money(this.start + pr.minBalance)} to request a payout`;
    const since = this.acc.state.balance - this.lastPayoutBalance;
    const goals = pr.minCycleProfit;
    if (goals && goals.length) {
      const goal = goals[Math.min(this.payouts.length, goals.length - 1)];
      if (since < goal - EPS) return goal > 1 ? `Profit goal: ${money(Math.max(0, since))} of ${money(goal)} since the last payout` : 'You need a net profit since the last payout';
    }
    const amount = this.payoutAmount();
    if (amount < pr.minAmount - EPS) return `Withdrawable ${money(amount)} is below the ${money(pr.minAmount)} minimum`;
    const pct = this.payoutConsistency;
    if (!this.consistencyOk(pct, since, this.dayPnl, this.payoutFromDay))
      return `Consistency: your best day must be ${this.rules.consistencyInclusive ? 'at or below' : 'under'} ${Math.round(pct! * 100)}% of the ${money(Math.max(0, since))} made since the last payout`;
    return null;
  }

  payoutAmount(): number {
    const pr = this.preset.payout;
    const cap = pr.caps.length ? pr.caps[Math.min(this.payouts.length, pr.caps.length - 1)] : Infinity;
    let available = this.acc.state.balance - (this.start + pr.safetyNet);
    if (pr.maxPctOfProfit != null) available = Math.min(available, (this.acc.state.balance - this.start) * pr.maxPctOfProfit);
    if (pr.maxCycleMultiple != null && this.payouts.length > 0) available = Math.min(available, (this.acc.state.balance - this.lastPayoutBalance) * pr.maxCycleMultiple);
    return Math.max(0, Math.min(cap, available));
  }

  private payout(t: number) {
    const why = this.payoutBlocker();
    if (why) throw new TradingError(why);
    const amount = this.payoutAmount();
    const received = amount * this.preset.payout.split;
    this.acc.withdraw(amount);
    this.payouts.push({ t, amount, received });
    this.qualifyingDays = 0;
    // Today's P&L so far belongs to the old period, the rest of today to the new one.
    this.payoutFromDay = this.days.length;
    this.payoutDayKey = this.dayKey;
    this.lastPayoutBalance = this.acc.state.balance;
    this.dayStartBalance -= amount; // the withdrawal is not a trading loss
    this.payoutCarry = this.dayPnl;
    const pr = this.preset.payout;
    if (pr.payoutLocksFloor || pr.floorToStartAfterPayout) {
      const lock = this.start + (this.rules.trailStopsAt ?? 0);
      if (lock > this.threshold + EPS) {
        this.threshold = lock;
        this.note(t, 'tier', `Drawdown threshold locked at ${money(lock)} by the payout`);
      }
    }
    this.note(t, 'payout', `Payout #${this.payouts.length}: ${money(amount)} withdrawn, ${money(received)} to you`, received);
    const max = this.preset.payout.maxPayouts;
    if (max !== null && this.payouts.length >= max) {
      this.status = 'closed';
      this.note(t, 'closed', `Maximum of ${max} payouts reached: account closed`);
    }
  }

  /** Money in minus money out for this account. */
  get net(): number {
    return this.payouts.reduce((s, p) => s + p.received, 0) - this.fees;
  }
}

/** Rebuild a prop account from its actions by replaying bars from its creation. */
export function rebuildProp(
  make: () => PropAccount,
  actions: PropAction[],
  bars: (i: number) => Bar,
  indexOf: (t: number) => number,
  dayOf: (i: number) => number,
  toIndex: number,
  minuteOf: (i: number) => number | null = () => null,
): PropAccount {
  const pa = make();
  const start = indexOf(pa.createdAt);
  if (start < 0) throw new TradingError('Account starts before the loaded bars');
  const byTime = new Map<number, PropAction[]>();
  for (const a of actions) {
    if (!byTime.has(a.t)) byTime.set(a.t, []);
    byTime.get(a.t)!.push(a);
  }
  for (let i = start; i <= toIndex; i++) {
    const bar = bars(i);
    if (i === start) pa.begin(bar, dayOf(i), minuteOf(i));
    else pa.onBar(bar, dayOf(i), minuteOf(i));
    for (const a of byTime.get(bar.t) ?? []) {
      try {
        pa.apply(a);
      } catch {
        // Valid when recorded, so valid on replay; ignore defensively.
      }
    }
  }
  return pa;
}


// ---- presets ------------------------------------------------------------------------------

/**
 * Apex Trader Funding, current products (since March 1, 2026), read from Apex's own help
 * center and the product data on apextraderfunding.com on 2026-12-02. Prices are list prices
 * (Tradovate); Apex often sells evaluations with a coupon, so add accounts with your discount.
 */
const APEX_VERIFIED =
  "Read from apextraderfunding.com (help center articles + product data) on 2026-12-02. List prices, Tradovate; Rithmic/WealthCharts activation can differ by a few dollars, and Rithmic/WealthCharts evaluations stop trailing at the target balance (Tradovate never does). Firms change rules: check theirs.";

interface ApexSize {
  k: string;
  size: number;
  target: number;
  dd: number;
  evalContracts: number;
  eodEvalDll: number;
  minDay: { intraday: number; eod: number };
  caps: { intraday: number[]; eod: number[] };
  tiers: Array<[number, number, number]>;
  price: { intraday: number; eod: number; nafIntraday: number; nafEod: number };
  activation: { intraday: number; eod: number };
}

const APEX_SIZES: ApexSize[] = [
  {
    k: '25K', size: 25_000, target: 1500, dd: 1000, evalContracts: 4, eodEvalDll: 500,
    minDay: { intraday: 100, eod: 100 },
    caps: { intraday: [1000, 1000, 1000, 1000, 1000, 1000], eod: [1000, 1000, 1000, 1000, 1000, 1000] },
    tiers: [[0, 1, 500], [1000, 2, 500], [2000, 2, 1250]],
    price: { intraday: 167, eod: 490, nafIntraday: 690, nafEod: 1090 },
    activation: { intraday: 115, eod: 149 },
  },
  {
    k: '50K', size: 50_000, target: 3000, dd: 2000, evalContracts: 6, eodEvalDll: 1000,
    minDay: { intraday: 200, eod: 250 },
    caps: { intraday: [1500, 2000, 2500, 2500, 3000, 3000], eod: [1500, 1500, 2000, 2500, 2500, 3000] },
    tiers: [[0, 2, 1000], [1500, 3, 1000], [3000, 4, 2000], [6000, 4, 3000]],
    price: { intraday: 249, eod: 599, nafIntraday: 890, nafEod: 1190 },
    activation: { intraday: 119, eod: 149 },
  },
  {
    k: '100K', size: 100_000, target: 6000, dd: 3000, evalContracts: 8, eodEvalDll: 1500,
    minDay: { intraday: 250, eod: 300 },
    caps: { intraday: [2000, 2500, 3000, 3000, 4000, 4000], eod: [2000, 2500, 2500, 3000, 4000, 4000] },
    tiers: [[0, 3, 1750], [2000, 4, 1750], [3000, 5, 1750], [5000, 6, 2500], [10000, 6, 3500]],
    price: { intraday: 790, eod: 1190, nafIntraday: 1290, nafEod: 1590 },
    activation: { intraday: 139, eod: 149 },
  },
  {
    k: '150K', size: 150_000, target: 9000, dd: 4000, evalContracts: 12, eodEvalDll: 2000,
    minDay: { intraday: 300, eod: 350 },
    caps: { intraday: [2500, 3000, 3000, 4000, 4000, 5000], eod: [2500, 3000, 3000, 3000, 4000, 5000] },
    tiers: [[0, 4, 2500], [2000, 5, 2500], [3000, 7, 2500], [5000, 10, 3000], [10000, 10, 4000]],
    price: { intraday: 1190, eod: 2190, nafIntraday: 1890, nafEod: 2490 },
    activation: { intraday: 155, eod: 149 },
  },
];

function apexPreset(s: ApexSize, kind: 'intraday' | 'eod', naf: boolean): PropPreset {
  const eod = kind === 'eod';
  const dd: DrawdownKind = eod ? 'eod' : 'intraday';
  return {
    id: `apex-${s.k.toLowerCase()}-${kind}${naf ? '-naf' : ''}`,
    firm: 'Apex',
    name: `Apex ${s.k} ${eod ? 'EOD' : 'Intraday'}${naf ? ' (No Activation Fee)' : ''}`,
    accountSize: s.size,
    evalFee: naf ? (eod ? s.price.nafEod : s.price.nafIntraday) : eod ? s.price.eod : s.price.intraday,
    evalFeeMonthly: false,
    activationFee: naf ? 0 : eod ? s.activation.eod : s.activation.intraday,
    target: s.target,
    minDays: 1,
    evalExpiryDays: 30,
    passCheck: 'close',
    activationWindowDays: 7,
    eval: {
      maxDrawdown: s.dd,
      drawdown: dd,
      trailStopsAt: null,
      dailyLossLimit: eod ? s.eodEvalDll : null,
      dllMode: eod ? 'lockout-cut' : 'none',
      consistencyPct: null,
      maxContracts: s.evalContracts,
      scaling: null,
    },
    funded: {
      maxDrawdown: s.dd,
      drawdown: dd,
      trailStopsAt: 100,
      dailyLossLimit: s.tiers[0][2],
      dllMode: 'lockout-cut',
      consistencyPct: 0.5,
      maxContracts: s.tiers.at(-1)![1],
      scaling: s.tiers.map(([minProfit, maxContracts, dailyLossLimit]) => ({ minProfit, maxContracts, dailyLossLimit })),
    },
    payout: {
      qualifyingDays: 5,
      minDayProfit: eod ? s.minDay.eod : s.minDay.intraday,
      minAmount: 500,
      caps: eod ? s.caps.eod : s.caps.intraday,
      split: 1,
      safetyNet: s.dd + 100,
      maxPayouts: 6,
    },
    inactivity: { windowDays: 30, minDays: 2, minProfit: 50 },
    flatBy: '16:59',
    maxFunded: 20,
    commissionPerSide: 2,
    verified: APEX_VERIFIED,
    notes: eod
      ? 'Threshold trails the end-of-day balance (set at 4:59 PM ET), enforced intraday. Evaluation and PA daily loss limits close the position and pause the day.'
      : 'Threshold trails the highest balance in real time, open profit included. No daily loss limit in the evaluation; the PA has one by level.',
  };
}

const APEX_PRESETS = APEX_SIZES.flatMap((s) => [apexPreset(s, 'intraday', false), apexPreset(s, 'intraday', true), apexPreset(s, 'eod', false), apexPreset(s, 'eod', true)]);



/** Built-in account types. The user can add their own (custom: true) in the app. */
export const PROP_PRESETS: PropPreset[] = [...APEX_PRESETS, ...TOPSTEP_PRESETS, ...LUCID_PRESETS, ...TRADEIFY_PRESETS];

export const PROP_BY_ID = new Map(PROP_PRESETS.map((p) => [p.id, p]));

/** Fill in fields an older saved account type may lack. */
export function normalizePreset(p: PropPreset): PropPreset {
  const phase = (r: Partial<PhaseRules> | undefined, legacyStop: number | null): PhaseRules => ({
    // Optional rules (consistency options, a growing daily loss limit…) pass through as they are.
    ...r,
    maxDrawdown: r?.maxDrawdown ?? 2000,
    drawdown: r?.drawdown ?? 'intraday',
    trailStopsAt: r?.trailStopsAt !== undefined ? r.trailStopsAt : legacyStop,
    dailyLossLimit: r?.dailyLossLimit ?? null,
    dllMode: r?.dllMode ?? 'none',
    consistencyPct: r?.consistencyPct ?? null,
    maxContracts: r?.maxContracts ?? null,
    scaling: r?.scaling ?? null,
  });
  const legacy = (p as unknown as { trailStopsAt?: number | null }).trailStopsAt ?? null;
  return {
    ...p,
    passCheck: p.passCheck ?? 'instant',
    activationWindowDays: p.activationWindowDays ?? null,
    inactivity: p.inactivity ?? null,
    flatBy: p.flatBy ?? null,
    maxFunded: p.maxFunded ?? null,
    eval: phase(p.eval, legacy),
    funded: phase(p.funded, legacy),
  };
}
