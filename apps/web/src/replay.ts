/**
 * Replay controller: owns the loaded bars and the ONE replay clock, and feeds any number of
 * charts (a multi-chart layout), each on its own timeframe.
 *
 * Kept outside React on purpose. A replay step happens up to 60 times a second; it must
 * update the charts directly, not re-render components. React only gets a small snapshot
 * (clock, state) through `subscribe`.
 *
 * The clock moves in 1-minute bars. A "step" moves one `stepTf` interval: to the last 1-minute
 * bar of the next 5m/15m/1h… candle, so that candle closes. Every chart then pulls the candles
 * it is missing, so a 1h chart's forming candle grows while you step a 1m chart.
 *
 * Memory: months load on demand. Charts only ever receive bars up to the replay clock.
 *
 * Trading: one base (simulation) account plus any number of prop accounts (evaluations and
 * funded accounts with firm rules). The trade copier mirrors each base action into every
 * prop account whose copy switch is on, scaled by its multiplier. Each account keeps its own
 * stamped action list, so every account is rebuilt exactly on resume or step back.
 */
import {
  aggregateRange,
  BarArrays,
  bucketKey,
  buildSeries,
  Candle,
  concatBars,
  decodeMonth,
  findNextSessionOpen,
  findSessionOpenOnOrAfter,
  indexAtOrBefore,
  isoDateToKey,
  monthKey,
  Series,
  startOfCandlesBack,
  Timeframe,
  Account,
  AccountConfig,
  contractWeight,
  AccountState,
  Bar,
  ClosedTrade,
  rebuildAccount,
  TradeEvent,
  TradingError,
  Position,
  PropAccount,
  PropAction,
  PropLogEntry,
  PropPhase,
  PropPreset,
  PropStatus,
  PROP_PRESETS,
  normalizePreset,
  rebuildProp,
} from '@fundedgym/engine';

const DAY_MS = 86_400_000;
import { api, SymbolInfo } from './api';
import { simulateTypes, WhatIfOptions, WhatIfRow } from './whatIf';

/** A user action before it is stamped with the replay clock. */
export type TradeAction = TradeEvent extends infer E ? (E extends { t: number } ? Omit<E, 't'> : never) : never;

export interface TradingView {
  state: AccountState;
  config: AccountConfig;
  equity: number;
  unrealized: number;
}

export const DEFAULT_ACCOUNT = { startingBalance: 50_000, commissionPerSide: 2, slippageTicks: 1 };

/** A prop account as saved with the session. */
export interface PropAccountSaved {
  id: string;
  name: string;
  presetId: string;
  phase: PropPhase;
  /** Replay clock when it was opened (bought / activated). */
  createdAt: number;
  /** Copier switch: mirror the base account's actions into this account. */
  copy: boolean;
  /** Contracts per base contract. */
  multiplier: number;
  /** Its own actions (copied and manual), stamped with the clock. */
  actions: PropAction[];
  /** The evaluation this funded account came from. */
  parentId?: string;
  /** The account this evaluation was bought to replace (auto-rebuy). */
  replacesId?: string;
  /** The account type's rules as they were when the account opened (custom types can change later). */
  preset?: PropPreset;
  /** Open the funded account automatically when this evaluation passes. */
  autoActivate?: boolean;
  /** Buy a new evaluation automatically when this account fails, expires or closes. */
  autoRebuy?: boolean;
  /** Coupon on the evaluation fee, 0–1. */
  evalDiscount?: number;
}

/** Options when opening a prop account. */
export interface NewPropAccount {
  name?: string;
  parentId?: string;
  replacesId?: string;
  copy?: boolean;
  multiplier?: number;
  autoActivate?: boolean;
  autoRebuy?: boolean;
  evalDiscount?: number;
}

/** What the UI sees of a prop account. */
export interface PropAccountView {
  id: string;
  name: string;
  preset: PropPreset;
  phase: PropPhase;
  status: PropStatus;
  copy: boolean;
  multiplier: number;
  parentId?: string;
  createdAt: number;
  balance: number;
  equity: number;
  unrealized: number;
  floor: number;
  /** Closed profit since it opened. */
  profit: number;
  dayPnl: number;
  tradingDays: number;
  qualifyingDays: number;
  payouts: Array<{ t: number; amount: number; received: number }>;
  fees: number;
  net: number;
  payoutBlocker: string | null;
  payoutAmount: number;
  position: Position | null;
  orders: number;
  trades: number;
  /** Closed trades, oldest first (for the results report). */
  closedTrades: ClosedTrade[];
  log: PropLogEntry[];
  /** True once a funded account was activated from this evaluation. */
  activated: boolean;
  /** Scaling level (funded accounts that scale), contracts and daily loss limit in force. */
  tier: number | null;
  maxContracts: number | null;
  dailyLossLimit: number | null;
  passedAt: number | null;
  /** Last moment the funded account can be activated, or null (no deadline / not passed). */
  activationDeadline: number | null;
  autoActivate: boolean;
  autoRebuy: boolean;
  evalDiscount: number;
  replacesId?: string;
  /** A replacement evaluation was bought for this account. */
  replaced: boolean;
}

/** Months of history loaded before the start date, for indicators and context. */
const CONTEXT_MONTHS = 2;

/**
 * Months of history a higher-timeframe chart wants behind the clock, loaded only while such a
 * chart is shown (a weekly chart needs two years; a 1-minute chart needs none of it).
 */
const HISTORY_MONTHS: Partial<Record<Timeframe, number>> = { '4h': 4, D: 8, W: 24 };

export interface ReplaySnapshot {
  ready: boolean;
  loading: boolean;
  playing: boolean;
  symbol: SymbolInfo | null;
  /** How far one step (→, ←, each play tick) moves the clock. */
  stepTf: Timeframe;
  /** Steps per second while playing. */
  speed: number;
  /** Epoch ms of the replay clock (open time of the current 1-minute bar). */
  clock: number | null;
  sessionId: string;
  message: string;
  /** Simulated account (base account). New object on every change. */
  trading: TradingView | null;
  /** Prop accounts fed by the trade copier. */
  accounts: PropAccountView[];
}

/** A chart fed by the replay. */
export type ChartFeed = {
  /** Replace everything the chart shows (start, jump, step back). */
  reset: () => void;
  /** The clock moved forward: pull the new/updated candles (`candlesSince`). */
  advance: () => void;
};

export interface CandlePage {
  candles: Candle[];
  /** Open time (UTC ms) of the first 1-minute bar in the page. */
  fromTime: number;
  /** Older candles exist before this page. */
  more: boolean;
}

export class ReplayController {
  private months = new Map<string, BarArrays>();
  /** Months being fetched, so charts asking at the same time share one request. */
  private pending = new Map<string, Promise<void>>();
  /** Bumped by open(): a month fetched for the previous session is dropped. */
  private generation = 0;
  private series: Series | null = null;
  private cursor = -1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  private feeds = new Set<ChartFeed>();

  snap: ReplaySnapshot = {
    ready: false,
    loading: false,
    playing: false,
    symbol: null,
    stepTf: '1m',
    speed: 5,
    clock: null,
    sessionId: 'rth',
    message: '',
    trading: null,
    accounts: [],
  };

  /** Prop accounts: saved definition + live state. */
  private props: Array<{ cfg: PropAccountSaved; pa: PropAccount }> = [];
  /** Account types: built in + the user's own. */
  private types = new Map<string, PropPreset>(PROP_PRESETS.map((p) => [p.id, p]));
  /** Shown to the user when the copier could not mirror an action into an account. */
  onNotice: ((msg: string) => void) | null = null;

  private account: Account | null = null;
  /** Every trading action, stamped with the replay clock. The account is a function of these. */
  events: TradeEvent[] = [];

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(patch: Partial<ReplaySnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  /** Register a chart. Returns the unregister function. */
  addFeed(feed: ChartFeed) {
    this.feeds.add(feed);
    return () => {
      this.feeds.delete(feed);
    };
  }

  private resetFeeds() {
    this.feeds.forEach((f) => f.reset());
  }

  private advanceFeeds() {
    this.feeds.forEach((f) => f.advance());
  }

  get spec() {
    return this.snap.symbol;
  }

  // ---- data loading -------------------------------------------------------------------

  private async ensureMonths(wanted: string[]) {
    const sym = this.snap.symbol!;
    const missing = wanted.filter((m) => sym.months.includes(m) && !this.months.has(m));
    if (!missing.length) return false;
    const gen = this.generation;
    for (const m of missing) {
      if (this.pending.has(m)) continue;
      const p = api
        .month(sym.symbol, m)
        .then((c) => {
          if (gen === this.generation) this.months.set(m, decodeMonth(c));
        })
        .finally(() => this.pending.delete(m));
      this.pending.set(m, p);
    }
    await Promise.all(missing.map((m) => this.pending.get(m)));
    if (gen !== this.generation) return false;
    this.rebuild();
    return true;
  }

  /**
   * Load the history a chart of `tf` needs behind the clock (daily and weekly charts want
   * months, not days). Resolves true when older bars were added, so the chart redraws.
   */
  async ensureHistory(tf: Timeframe): Promise<boolean> {
    const want = HISTORY_MONTHS[tf];
    if (!want || !this.series || this.cursor < 0) return false;
    const months = this.snap.symbol!.months;
    const i = months.indexOf(this.currentMonth());
    if (i < 0) return false;
    return this.ensureMonths(months.slice(Math.max(0, i - want), i));
  }

  /** True when the data has a month before the first one loaded. */
  hasOlderMonths(): boolean {
    const first = [...this.months.keys()].sort()[0];
    return !!first && this.snap.symbol!.months.indexOf(first) > 0;
  }

  /** Load the month before the first one loaded (the user scrolled past the start). */
  async loadOlderMonth(): Promise<boolean> {
    const months = this.snap.symbol!.months;
    const first = [...this.months.keys()].sort()[0];
    const prev = first ? months[months.indexOf(first) - 1] : undefined;
    return prev ? this.ensureMonths([prev]) : false;
  }

  /** Rebuild the contiguous series from loaded months, keeping the clock on the same bar. */
  private rebuild() {
    const keepTime = this.series && this.cursor >= 0 ? this.series.t[this.cursor] : null;
    const keys = [...this.months.keys()].sort();
    this.series = buildSeries(concatBars(keys.map((k) => this.months.get(k)!)), this.snap.symbol!);
    if (keepTime !== null) this.cursor = indexAtOrBefore(this.series, keepTime);
  }

  private neighbourMonths(month: string, before: number, after: number): string[] {
    const months = this.snap.symbol!.months;
    const i = months.indexOf(month);
    if (i < 0) return [];
    return months.slice(Math.max(0, i - before), i + after + 1);
  }

  private currentMonth(): string {
    const d = new Date(this.series!.t[this.cursor]);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  /** Prefetch the next month when the clock gets near the end of what is loaded. */
  private async prefetchAhead() {
    if (!this.series || this.cursor < this.series.length - 3000) return;
    const sym = this.snap.symbol!;
    const last = [...this.months.keys()].sort().pop()!;
    const next = sym.months[sym.months.indexOf(last) + 1];
    if (next) await this.ensureMonths([next]);
  }

  // ---- session control -----------------------------------------------------------------

  /** Start a fresh replay at the session open on (or after) `isoDate`. */
  start(symbol: SymbolInfo, isoDate: string, sessionId: string) {
    return this.open(symbol, { startDate: isoDate, template: sessionId });
  }

  /**
   * Open a replay. With `clock`, resume exactly at that bar (a saved session); otherwise
   * start at the template's session open on or after `startDate`.
   */
  async open(
    symbol: SymbolInfo,
    o: {
      startDate: string;
      template: string;
      clock?: number | null;
      stepTf?: Timeframe;
      speed?: number;
      events?: TradeEvent[];
      account?: Partial<Pick<AccountConfig, 'startingBalance' | 'commissionPerSide' | 'slippageTicks'>>;
      accounts?: PropAccountSaved[];
    },
  ) {
    this.pause();
    this.generation++;
    this.months.clear();
    this.series = null;
    this.cursor = -1;
    this.events = [];
    this.account = null;
    this.props = [];
    this.emit({
      trading: null,
      accounts: [],
      symbol,
      sessionId: o.template,
      stepTf: o.stepTf ?? this.snap.stepTf,
      speed: o.speed ?? this.snap.speed,
      loading: true,
      ready: false,
      message: '',
    });
    try {
      const resumeAt = o.clock ?? null;
      const month = resumeAt !== null ? monthKey(resumeAt) : o.startDate.slice(0, 7);
      const anchor = symbol.months.find((m) => m >= month);
      if (!anchor) throw new Error(`No data on or after ${resumeAt !== null ? month : o.startDate}. Data ends ${symbol.months.at(-1)}.`);
      await this.ensureMonths(this.neighbourMonths(anchor, CONTEXT_MONTHS, 1));
      // Rebuilding the account needs every bar since the first trade.
      this.events = [...(o.events ?? [])].sort((a, b) => a.t - b.t);
      const saved = (o.accounts ?? []).filter((a) => a.preset || this.types.has(a.presetId));
      const starts = [...(this.events.length ? [this.events[0].t] : []), ...saved.map((a) => a.createdAt)];
      if (starts.length) {
        const first = monthKey(Math.min(...starts));
        await this.ensureMonths(symbol.months.filter((m) => m >= first && m <= anchor));
      }
      let i: number;
      if (resumeAt !== null) {
        i = Math.max(0, indexAtOrBefore(this.series!, resumeAt));
      } else {
        const open = this.sessionOpen();
        const target = Math.max(isoDateToKey(o.startDate), isoDateToKey(`${anchor}-01`));
        i = findSessionOpenOnOrAfter(this.series!, target, open);
        if (i < 0) throw new Error(`No ${open} session found on or after ${o.startDate}.`);
      }
      this.cursor = i;
      this.accountConfig = {
        ...DEFAULT_ACCOUNT,
        ...o.account,
        pointValue: symbol.pointValue,
        tickSize: symbol.tickSize,
      };
      this.props = saved.map((cfg) => ({ cfg: { ...cfg, actions: [...cfg.actions].sort((a, b) => a.t - b.t) }, pa: null as unknown as PropAccount }));
      this.rebuildAccount();
      this.emit({ loading: false, ready: true, clock: this.series!.t[i] });
      this.resetFeeds();
    } catch (e) {
      this.emit({ loading: false, message: (e as Error).message });
    }
  }

  private sessionOpen(): string {
    const s = this.snap.symbol!.sessions.find((x) => x.id === this.snap.sessionId);
    return (s ?? this.snap.symbol!.sessions[0]).open;
  }

  setSession(sessionId: string) {
    this.emit({ sessionId });
  }

  setStepTf(tf: Timeframe) {
    this.emit({ stepTf: tf });
  }

  setSpeed(speed: number) {
    this.emit({ speed });
    if (this.snap.playing) {
      this.pause();
      this.play();
    }
  }

  // ---- replay clock --------------------------------------------------------------------

  /** Advance n one-minute bars. */
  step(n = 1) {
    const s = this.series;
    if (!s || this.cursor < 0) return;
    this.advanceTo(Math.min(s.length - 1, this.cursor + n), this.cursor + n > s.length - 1);
  }

  /** Advance one step of `stepTf`: to the close of the next 5m/15m/1h… candle. */
  stepInterval(count = 1) {
    const s = this.series;
    if (!s || this.cursor < 0) return;
    let target = this.cursor;
    for (let k = 0; k < count; k++) {
      const next = this.nextIntervalEnd(target);
      if (next < 0) break;
      target = next;
    }
    this.advanceTo(target, target === this.cursor || target === s.length - 1);
  }

  /** Last 1-minute bar of the `stepTf` candle after the one containing bar `from`, or -1. */
  private nextIntervalEnd(from: number): number {
    const s = this.series!;
    let j = from + 1;
    if (j >= s.length) return -1;
    const tf = this.snap.stepTf;
    const k = bucketKey(s, j, tf);
    while (j + 1 < s.length && bucketKey(s, j + 1, tf) === k) j++;
    return j;
  }

  private advanceTo(target: number, atEnd: boolean) {
    const s = this.series!;
    while (this.cursor < target) {
      this.cursor++;
      this.processBar(this.cursor);
    }
    if (atEnd && this.cursor >= s.length - 1) {
      this.pause();
      void this.prefetchAhead().then(() => {
        if (this.cursor >= (this.series?.length ?? 0) - 1) this.emit({ message: 'End of data.' });
      });
    }
    this.emitTrading();
    this.emit({ clock: s.t[this.cursor] });
    this.advanceFeeds();
    void this.prefetchAhead();
  }

  /** One 1-minute bar back. */
  stepBack() {
    if (!this.series || this.cursor <= 0) return;
    this.goBackTo(this.cursor - 1);
  }

  /** One `stepTf` interval back: to the close of the previous candle. */
  stepBackInterval() {
    const j = this.backIntervalTarget();
    if (j >= 0) this.goBackTo(j);
  }

  private backIntervalTarget(): number {
    const s = this.series;
    if (!s || this.cursor <= 0) return -1;
    const tf = this.snap.stepTf;
    const k = bucketKey(s, this.cursor, tf);
    let j = this.cursor;
    while (j > 0 && bucketKey(s, j, tf) === k) j--;
    return j;
  }

  private goBackTo(i: number) {
    const s = this.series!;
    this.cursor = i;
    const t = s.t[i];
    // Like Tradezella: going back in time deletes the trading actions made after that point.
    this.events = this.events.filter((e) => e.t <= t);
    this.props = this.props.filter((p) => p.cfg.createdAt <= t);
    for (const p of this.props) p.cfg.actions = p.cfg.actions.filter((a) => a.t <= t);
    this.rebuildAccount();
    this.emit({ clock: t });
    this.resetFeeds();
  }

  /** Number of trading actions a step back would delete (`interval` = one stepTf step). */
  actionsLostByStepBack(interval = false): number {
    if (!this.series || this.cursor <= 0) return 0;
    const j = interval ? this.backIntervalTarget() : this.cursor - 1;
    if (j < 0) return 0;
    const t = this.series.t[j];
    let n = this.events.filter((e) => e.t > t).length;
    for (const p of this.props) n += p.cfg.createdAt > t ? 1 : p.cfg.actions.filter((a) => a.t > t && a.kind === 'payout').length;
    return n;
  }

  async nextSession() {
    if (!this.series) return;
    this.pause();
    const open = this.sessionOpen();
    let j = findNextSessionOpen(this.series, this.cursor, open);
    if (j < 0) {
      // Load the following month and try again.
      const sym = this.snap.symbol!;
      const last = [...this.months.keys()].sort().pop()!;
      const next = sym.months[sym.months.indexOf(last) + 1];
      if (next && (await this.ensureMonths([next]))) j = findNextSessionOpen(this.series, this.cursor, open);
    }
    if (j < 0) {
      this.emit({ message: 'No later session in the data.' });
      return;
    }
    // Every skipped bar goes through the account, so stops and targets still fill.
    for (let k = this.cursor + 1; k <= j; k++) this.processBar(k);
    this.cursor = j;
    this.emitTrading();
    this.emit({ clock: this.series.t[j], message: '' });
    this.resetFeeds();
    void this.prefetchAhead();
  }

  play() {
    if (!this.series || this.timer !== null) return;
    // Up to 60 timer ticks a second; faster speeds advance several steps per tick.
    const perSecond = this.snap.speed;
    const tickMs = Math.max(1000 / 60, 1000 / perSecond);
    const stepsPerTick = Math.max(1, Math.round(perSecond / (1000 / tickMs)));
    this.timer = setInterval(() => this.stepInterval(stepsPerTick), tickMs);
    this.emit({ playing: true });
  }

  pause() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.snap.playing) this.emit({ playing: false });
  }

  toggle() {
    if (this.snap.playing) this.pause();
    else this.play();
  }

  // ---- trading ------------------------------------------------------------------------

  private accountConfig: AccountConfig | null = null;

  private barAt(i: number): Bar {
    const s = this.series!;
    return { t: s.t[i], o: s.o[i], h: s.h[i], l: s.l[i], c: s.c[i] };
  }

  private rebuildAccount() {
    if (!this.series || !this.accountConfig || this.cursor < 0) return;
    const s = this.series;
    this.account = rebuildAccount(
      this.accountConfig,
      this.events,
      (i) => this.barAt(i),
      (t) => {
        const i = indexAtOrBefore(s, t);
        return i >= 0 && s.t[i] === t ? i : -1;
      },
      this.cursor,
    );
    for (const p of this.props) p.pa = this.rebuildProp(p.cfg);
    this.props = this.props.filter((p) => p.pa);
    this.emitTrading();
  }

  private indexOfExact = (t: number) => {
    const s = this.series!;
    const i = indexAtOrBefore(s, t);
    return i >= 0 && s.t[i] === t ? i : -1;
  };

  private makeProp(cfg: PropAccountSaved) {
    const c = this.accountConfig!;
    const preset = normalizePreset(cfg.preset ?? this.types.get(cfg.presetId)!);
    return new PropAccount(preset, cfg.phase, cfg.createdAt, {
      pointValue: c.pointValue,
      tickSize: c.tickSize,
      slippageTicks: c.slippageTicks,
      commissionPerSide: c.commissionPerSide,
      evalDiscount: cfg.evalDiscount ?? 0,
      contractWeight: contractWeight(this.snap.symbol),
    });
  }

  /** Built-in account types plus the user's own (`custom`). */
  accountTypes(): PropPreset[] {
    return [...this.types.values()];
  }

  /** Replace the user's own account types (built-ins stay). */
  setCustomAccountTypes(list: PropPreset[]) {
    this.types = new Map<string, PropPreset>(PROP_PRESETS.map((p) => [p.id, p]));
    for (const p of list) this.types.set(p.id, normalizePreset({ ...p, custom: true, edited: PROP_PRESETS.some((b) => b.id === p.id) }));
    this.emitTrading();
  }

  private rebuildProp(cfg: PropAccountSaved): PropAccount {
    const s = this.series!;
    try {
      return rebuildProp(() => this.makeProp(cfg), cfg.actions, (i) => this.barAt(i), this.indexOfExact, (i) => s.tradeDay[i], this.cursor, (i) => s.minuteOfDay[i]);
    } catch {
      return null as unknown as PropAccount; // opened on bars that are not loaded: dropped
    }
  }

  /** One 1-minute bar through every account. */
  private processBar(i: number) {
    this.account?.onBar(this.barAt(i));
    if (!this.props.length) return;
    const bar = this.barAt(i);
    const day = this.series!.tradeDay[i];
    const minute = this.series!.minuteOfDay[i];
    for (const p of this.props) p.pa.onBar(bar, day, minute);
    this.automate(i);
  }

  /**
   * Auto-activate and auto-rebuy, run after every bar. The accounts they open are saved like
   * any other, so a rebuild just replays them; stepping back past one removes it, and stepping
   * forward again opens it again.
   */
  private automate(i: number) {
    for (const p of [...this.props]) {
      const { cfg, pa } = p;
      const inherit: NewPropAccount = {
        copy: cfg.copy,
        multiplier: cfg.multiplier,
        autoActivate: cfg.autoActivate,
        autoRebuy: cfg.autoRebuy,
        evalDiscount: cfg.evalDiscount,
      };
      if (cfg.autoActivate && cfg.phase === 'eval' && pa.status === 'passed' && !this.props.some((x) => x.cfg.parentId === cfg.id)) {
        const err = this.openProp(pa.preset, 'funded', { ...inherit, parentId: cfg.id }, i);
        if (err) this.onNotice?.(`${cfg.name} passed, but its funded account could not open: ${err}`);
      }
      const deadline = this.activationDeadline(pa);
      const unactivated = pa.status === 'passed' && deadline !== null && this.series!.t[i] > deadline && !this.props.some((x) => x.cfg.parentId === cfg.id);
      const ended = pa.status === 'blown' || pa.status === 'expired' || pa.status === 'closed' || unactivated;
      if (cfg.autoRebuy && ended && !this.props.some((x) => x.cfg.replacesId === cfg.id)) {
        this.openProp(pa.preset, 'eval', { ...inherit, replacesId: cfg.id }, i);
      }
    }
  }

  private emitTrading() {
    const a = this.account;
    if (!a) return this.emit({ trading: null, accounts: [] });
    const st = a.state;
    this.emit({
      accounts: this.props.map(({ cfg, pa }) => this.viewOf(cfg, pa)),
      trading: {
        state: { ...st, position: st.position ? { ...st.position } : null, orders: [...st.orders], trades: [...st.trades] },
        config: a.config,
        equity: a.equity(),
        unrealized: a.unrealized(),
      },
    });
  }

  /**
   * Place a trading action at the current clock. Returns an error message, or null on success.
   */
  act(action: TradeAction): string | null {
    if (!this.account || !this.series || this.cursor < 0) return 'Start a session first';
    const ev = { ...action, t: this.series.t[this.cursor] } as TradeEvent;
    try {
      this.account.apply(ev);
    } catch (e) {
      if (e instanceof TradingError) return e.message;
      throw e;
    }
    this.events.push(ev);
    // Trade copier: mirror into every prop account whose copy switch is on.
    const skipped: string[] = [];
    for (const p of this.props) {
      if (!p.cfg.copy) continue;
      const m = mirror(ev, p.cfg.multiplier);
      try {
        p.pa.apply(m);
        p.cfg.actions.push(m);
      } catch (e) {
        if (!(e instanceof TradingError)) throw e;
        // Exits for orders/positions the account never copied are not worth reporting.
        if (ev.kind === 'order' || ev.kind === 'bracket' || ev.kind === 'manage' || ev.kind === 'breakeven' || p.pa.status !== 'active') skipped.push(`${p.cfg.name}: ${e.message}`);
      }
    }
    if (skipped.length) this.onNotice?.(`Not copied to ${skipped.join('; ')}`);
    this.emitTrading();
    return null;
  }

  // ---- prop accounts -------------------------------------------------------------------

  /** Open a new prop account at the clock (buy an evaluation, or start a funded account). */
  addPropAccount(presetId: string, phase: PropPhase, o: NewPropAccount = {}): string | null {
    const preset = this.types.get(presetId);
    if (!preset) return 'Unknown account type';
    if (!this.series || !this.accountConfig || this.cursor < 0) return 'Start a session first';
    const err = this.openProp(preset, phase, o, this.cursor);
    this.emitTrading();
    return err;
  }

  private openProp(preset: PropPreset, phase: PropPhase, o: NewPropAccount, i: number): string | null {
    const s = this.series!;
    // Bought straight to funded (LucidDirect, Tradeify Lightning): there is no evaluation to open.
    if (preset.noEval) phase = 'funded';
    const live = (st: PropStatus) => st === 'active' || st === 'locked';
    if (phase === 'funded' && preset.maxFunded !== null) {
      const open = this.props.filter((p) => p.cfg.phase === 'funded' && p.pa.preset.firm === preset.firm && live(p.pa.status)).length;
      if (open >= preset.maxFunded) return `${preset.firm} allows at most ${preset.maxFunded} funded accounts at once`;
    }
    const n = this.props.filter((p) => p.cfg.phase === phase && p.pa.preset.firm === preset.firm).length + 1;
    const cfg: PropAccountSaved = {
      id: `pa-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`,
      name: o.name ?? `${preset.firm} ${phase === 'eval' ? 'Eval' : 'Funded'} ${n}`,
      presetId: preset.id,
      phase,
      createdAt: s.t[i],
      copy: o.copy ?? true,
      multiplier: o.multiplier ?? 1,
      actions: [],
      parentId: o.parentId,
      replacesId: o.replacesId,
      preset,
      autoActivate: o.autoActivate ?? false,
      autoRebuy: o.autoRebuy ?? false,
      evalDiscount: o.evalDiscount ?? 0,
    };
    const pa = this.makeProp(cfg);
    pa.begin(this.barAt(i), s.tradeDay[i], s.minuteOfDay[i]);
    this.props.push({ cfg, pa });
    return null;
  }

  /** Activate the funded account of a passed evaluation. */
  activateFunded(evalId: string): string | null {
    const p = this.props.find((x) => x.cfg.id === evalId);
    if (!p || p.pa.status !== 'passed') return 'Only a passed evaluation can be activated';
    if (this.props.some((x) => x.cfg.parentId === evalId)) return 'Already activated';
    const deadline = this.activationDeadline(p.pa);
    if (deadline !== null && this.series && this.series.t[this.cursor] > deadline)
      return `The ${p.pa.preset.activationWindowDays}-day activation window has passed`;
    const { cfg } = p;
    const err = this.openProp(p.pa.preset, 'funded', { parentId: evalId, copy: cfg.copy, multiplier: cfg.multiplier, autoActivate: cfg.autoActivate, autoRebuy: cfg.autoRebuy, evalDiscount: cfg.evalDiscount }, this.cursor);
    this.emitTrading();
    return err;
  }

  private activationDeadline(pa: PropAccount): number | null {
    const w = pa.preset.activationWindowDays;
    return pa.passedAt !== null && w !== null ? pa.passedAt + w * DAY_MS : null;
  }

  /** Copy switch, multiplier, name or automation. */
  updatePropAccount(id: string, patch: Partial<Pick<PropAccountSaved, 'copy' | 'multiplier' | 'name' | 'autoActivate' | 'autoRebuy'>>) {
    const p = this.props.find((x) => x.cfg.id === id);
    if (!p) return;
    if (patch.multiplier !== undefined) patch.multiplier = Math.max(1, Math.min(50, Math.round(patch.multiplier)));
    Object.assign(p.cfg, patch);
    this.emitTrading();
  }

  /** Remove an account (and the funded account activated from it). */
  removePropAccount(id: string) {
    const gone = this.props.filter((p) => p.cfg.id === id || p.cfg.parentId === id);
    this.props = this.props.filter((p) => !gone.includes(p));
    // Otherwise the automation would immediately reopen what was just removed.
    for (const g of gone) {
      for (const p of this.props) {
        if (p.cfg.id === g.cfg.replacesId) p.cfg.autoRebuy = false;
        if (p.cfg.id === g.cfg.parentId) p.cfg.autoActivate = false;
      }
    }
    this.emitTrading();
  }

  /** A manual action on one prop account (flatten, close, payout). */
  propAct(id: string, action: TradeAction | { kind: 'payout' }): string | null {
    const p = this.props.find((x) => x.cfg.id === id);
    if (!p || !this.series || this.cursor < 0) return 'No such account';
    const a = { ...action, t: this.series.t[this.cursor] } as PropAction;
    try {
      p.pa.apply(a);
    } catch (e) {
      if (e instanceof TradingError) return e.message;
      throw e;
    }
    p.cfg.actions.push(a);
    this.emitTrading();
    return null;
  }

  /**
   * Replay this session's base-account trades through each account type, from the first trade
   * to the clock (see whatIf.ts). Null when there is nothing to replay yet.
   */
  whatIf(types: PropPreset[], o: WhatIfOptions): WhatIfRow[] | null {
    const s = this.series;
    if (!s || !this.accountConfig || this.cursor < 0 || !this.events.length) return null;
    const from = this.indexOfExact(this.events[0].t);
    if (from < 0) return null;
    const c = this.accountConfig;
    return simulateTypes(
      types,
      {
        bars: (i) => this.barAt(i),
        dayOf: (i) => s.tradeDay[i],
        minuteOf: (i) => s.minuteOfDay[i],
        from,
        to: this.cursor,
        events: this.events,
        config: { pointValue: c.pointValue, tickSize: c.tickSize, slippageTicks: c.slippageTicks, commissionPerSide: c.commissionPerSide, contractWeight: contractWeight(this.snap.symbol) },
      },
      o,
    );
  }

  /** The prop accounts as they are saved with the session. */
  savedPropAccounts(): PropAccountSaved[] {
    return this.props.map((p) => p.cfg);
  }

  private viewOf(cfg: PropAccountSaved, pa: PropAccount): PropAccountView {
    const st = pa.acc.state;
    return {
      id: cfg.id,
      name: cfg.name,
      preset: pa.preset,
      phase: cfg.phase,
      status: pa.status,
      copy: cfg.copy,
      multiplier: cfg.multiplier,
      parentId: cfg.parentId,
      createdAt: cfg.createdAt,
      balance: st.balance,
      equity: pa.acc.equity(),
      unrealized: pa.acc.unrealized(),
      floor: pa.floor(),
      profit: pa.profit,
      dayPnl: pa.dayPnl,
      tradingDays: pa.daysTraded,
      qualifyingDays: pa.qualifyingDays,
      payouts: [...pa.payouts],
      fees: pa.fees,
      net: pa.net,
      payoutBlocker: pa.payoutBlocker(),
      payoutAmount: pa.payoutAmount(),
      position: st.position ? { ...st.position } : null,
      orders: st.orders.length,
      trades: st.trades.length,
      closedTrades: [...st.trades],
      log: [...pa.log],
      activated: this.props.some((x) => x.cfg.parentId === cfg.id),
      tier: pa.currentTier ? pa.tier : null,
      maxContracts: pa.maxContracts,
      dailyLossLimit: pa.dailyLossLimit,
      passedAt: pa.passedAt,
      activationDeadline: this.activationDeadline(pa),
      autoActivate: cfg.autoActivate ?? false,
      autoRebuy: cfg.autoRebuy ?? false,
      evalDiscount: cfg.evalDiscount ?? 0,
      replacesId: cfg.replacesId,
      replaced: this.props.some((x) => x.cfg.replacesId === cfg.id),
    };
  }

  get lastPrice(): number | null {
    return this.series && this.cursor >= 0 ? this.series.c[this.cursor] : null;
  }

  // ---- what the charts see (all per timeframe; nothing after the clock) -----------------

  /** The last `count` candles of `tf` up to the clock (the last one may still be forming). */
  candlesEnding(tf: Timeframe, count: number): CandlePage {
    const s = this.series;
    if (!s || this.cursor < 0) return { candles: [], fromTime: 0, more: false };
    const from = startOfCandlesBack(s, this.cursor, tf, count);
    return { candles: aggregateRange(s, from, this.cursor, tf), fromTime: s.t[from], more: from > 0 };
  }

  /** `count` older candles ending just before the bar at `beforeTime` (scrolling left). */
  candlesBefore(tf: Timeframe, beforeTime: number, count: number): CandlePage {
    const s = this.series;
    if (!s) return { candles: [], fromTime: beforeTime, more: false };
    const to = indexAtOrBefore(s, beforeTime - 1);
    if (to < 0) return { candles: [], fromTime: beforeTime, more: false };
    // Pages always start on a candle boundary, so they join cleanly.
    const from = startOfCandlesBack(s, to, tf, count);
    return { candles: aggregateRange(s, from, to, tf), fromTime: s.t[from], more: from > 0 };
  }

  /**
   * Candles covering every bar after `afterTime` up to the clock. The first one may be the
   * chart's current last candle, updated (it starts at that candle's first bar).
   */
  candlesSince(tf: Timeframe, afterTime: number): Candle[] {
    const s = this.series;
    if (!s || this.cursor < 0) return [];
    const first = indexAtOrBefore(s, afterTime) + 1;
    if (first > this.cursor) return [];
    let start = first;
    const k = bucketKey(s, first, tf);
    while (start > 0 && bucketKey(s, start - 1, tf) === k) start--;
    return aggregateRange(s, start, this.cursor, tf);
  }

  /** Trading-day key of the 1-minute bar at (or before) `timestamp`, for session VWAP. */
  tradeDayAt = (timestamp: number): number => {
    const s = this.series;
    if (!s) return 0;
    const i = indexAtOrBefore(s, timestamp);
    return i >= 0 ? s.tradeDay[i] : 0;
  };

  currentMonthLabel(): string {
    return this.series && this.cursor >= 0 ? this.currentMonth() : '';
  }
}

/** A base-account action as copied into an account trading `multiplier` contracts per contract. */
export function mirror(ev: TradeEvent, multiplier: number): TradeEvent {
  if (multiplier === 1) return { ...ev };
  if (ev.kind === 'order') return { ...ev, qty: ev.qty * multiplier };
  if (ev.kind === 'close' && ev.qty !== undefined) return { ...ev, qty: ev.qty * multiplier };
  return { ...ev };
}
