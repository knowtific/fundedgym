import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { TIMEFRAMES, Timeframe } from '@fundedgym/engine';
import { api, JournalEntry, LayoutTemplate, SavedSession, SessionPatch, SessionSummary, SymbolInfo, Templates, IS_DEMO } from './api';
import { ReplayController, TradeAction, TradingView } from './replay';
import { ChartCallbacks, ReplayChart, TradeLine } from './chart/ReplayChart';
import { defaultStudies, newStudy, StudyConfig, STUDY_BY_ID } from './chart/studyDefs';
import { IndicatorsDialog, StudySettings } from './ui/IndicatorsDialog';
import type { StudyAction } from './ui/Legend';
import { DrawingType, positionToolInfo, TOOLS } from './chart/drawings';
import { DrawingStore } from './chart/drawingStore';
import { ChartCell } from './ui/ChartCell';
import { LayoutPicker } from './ui/LayoutPicker';
import { CELL_NAMES, DEFAULT_CELL_TFS, Layout, layoutById } from './ui/layouts';
import { AccountPanel } from './ui/AccountPanel';
import { DEFAULT_TICKET, newOrderId, OrderTicket, sizeOrder, ticketBeOffset, ticketManagement, ticketOrder, TicketState, toPriceDistance } from './ui/OrderTicket';
import { ShortcutsDialog } from './ui/ShortcutsDialog';
import { JournalDialog } from './ui/JournalDialog';
import { DemoNotice } from './ui/DemoNotice';
import { DataDialog } from './ui/DataDialog';
import { TemplatesMenu } from './ui/TemplatesMenu';
import { DrawingSettings } from './ui/DrawingSettings';
import { styleOf } from './chart/drawings';
import { downloadText, slug, tradeKey as journalKey, tradesCsv } from './exportCsv';
import type { ClosedTrade } from '@fundedgym/engine';
import { DrawBar, DrawFlags } from './ui/DrawBar';
import { NewSessionInput, SessionDialog } from './ui/SessionDialog';
import { Icons } from './ui/icons';
import { ContextMenu } from './ui/ContextMenu';
import { AccountTypesDialog } from './ui/AccountTypesDialog';
import { ResultsDialog, ReportSource } from './ui/ResultsDialog';
import type { NewPropAccount } from './replay';

const SPEEDS = [1, 2, 5, 10, 30, 60, 120, 300];
const STEP_TFS: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', 'D', 'W'];
/** Indicators for a chart from an old session that only stored EMA/VWAP/VOL flags. */
function studiesFromFlags(flags?: { EMA?: boolean; VWAP?: boolean; VOL?: boolean }): StudyConfig[] {
  const all = defaultStudies();
  if (!flags) return all;
  return all.filter((s) => (s.id === 'ema' ? flags.EMA !== false : s.id === 'vwap' ? flags.VWAP !== false : flags.VOL !== false));
}
const TOOL_KEYS: Record<string, DrawingType> = { t: 'trendline', h: 'hline', v: 'vline', f: 'fib', r: 'rect' };
/** Shift + key trading shortcuts (when "Keyboard trading" is on in the order panel). */
type TradeKey = 'buy' | 'sell' | 'close' | 'flatten' | 'breakeven' | 'trail';
const TRADE_KEYS: Record<string, TradeKey> = { KeyB: 'buy', KeyS: 'sell', KeyC: 'close', KeyF: 'flatten', KeyE: 'breakeven', KeyT: 'trail' };

const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function loadTicket(): TicketState {
  try {
    return { ...DEFAULT_TICKET, ...JSON.parse(localStorage.getItem('fg.ticket') ?? '{}') };
  } catch {
    return DEFAULT_TICKET;
  }
}

/** Position, stop, target and working-order lines drawn on the chart. */
function tradeLines(t: TradingView | null): TradeLine[] {
  if (!t) return [];
  const pv = t.config.pointValue;
  const lines: TradeLine[] = [];
  const p = t.state.position;
  if (p) {
    const dir = p.side === 'long' ? 1 : -1;
    lines.push({ key: 'pos', kind: 'position', price: p.avg, color: '#2962ff', text: `${p.side === 'long' ? 'LONG' : 'SHORT'} ${p.qty}  ${money(t.unrealized)}`, draggable: false });
    if (p.sl !== null) {
      // Which rule put the stop there, and whether it is still trailing.
      const name = p.stopKind === 'be' ? 'BE' : p.stopKind === 'trail' ? 'TRAIL' : 'SL';
      const tag = p.trail && p.stopKind !== 'trail' ? ' · trail armed' : p.be ? ' · BE armed' : '';
      lines.push({ key: 'sl', kind: 'sl', price: p.sl, color: '#f23645', text: `${name}  ${money(dir * (p.sl - p.avg) * p.qty * pv)}${tag}`, draggable: true });
    }
    if (p.tp !== null) lines.push({ key: 'tp', kind: 'tp', price: p.tp, color: '#089981', text: `TP  ${money(dir * (p.tp - p.avg) * p.qty * pv)}`, draggable: true });
  }
  for (const o of t.state.orders) {
    lines.push({
      key: `o-${o.id}`,
      kind: 'order',
      orderId: o.id,
      price: o.price,
      color: o.side === 'buy' ? '#2962ff' : '#f23645',
      text: `${o.side === 'buy' ? 'BUY' : 'SELL'} ${o.type === 'limit' ? 'LMT' : 'STP'} ${o.qty}`,
      draggable: true,
    });
  }
  return lines;
}

function fmtClock(ms: number | null, tz: string): string {
  if (ms === null) return '';
  const d = new Date(ms);
  const date = d.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: 'short', day: '2-digit' });
  const time = d.toLocaleTimeString('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' });
  return `${date}  ${time}`;
}

export function App() {
  const replay = useMemo(() => new ReplayController(), []);
  const snap = useSyncExternalStore(
    (fn) => replay.subscribe(fn),
    () => replay.snap,
  );
  /** Charts of the layout by cell index; the active one gets the timeframe buttons. */
  const charts = useRef(new Map<number, ReplayChart>());
  const [layout, setLayout] = useState<Layout>(layoutById('1'));
  const [cellTfs, setCellTfs] = useState<Timeframe[]>(DEFAULT_CELL_TFS);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  activeRef.current = active;
  const activeChart = () => charts.current.get(activeRef.current) ?? charts.current.get(0) ?? null;

  const [symbols, setSymbols] = useState<SymbolInfo[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [current, setCurrent] = useState<SavedSession | null>(null);
  const [dialog, setDialog] = useState<'list' | 'new' | null>(null);
  const [dialogError, setDialogError] = useState('');
  /** Indicators of each chart cell (index = cell). */
  const [cellStudies, setCellStudies] = useState<StudyConfig[][]>(() => [0, 1, 2, 3].map(() => defaultStudies()));
  const [showIndicators, setShowIndicators] = useState(false);
  const [showTypes, setShowTypes] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showData, setShowData] = useState(false);
  /** The drawing whose Settings window is open (double-click a drawing). */
  const [settingsId, setSettingsId] = useState<string | null>(null);
  /** Trade journal of the open session, by trade key. */
  const [journal, setJournal] = useState<Record<string, JournalEntry>>({});
  const [journalFor, setJournalFor] = useState<{ trade: ClosedTrade; number: number } | null>(null);
  const [templates, setTemplates] = useState<Templates>({ layouts: [], drawingStyles: {} });
  const [accountTypes, setAccountTypes] = useState(() => replay.accountTypes());
  const [editStudy, setEditStudy] = useState<{ cell: number; uid: string } | null>(null);
  const [tool, setTool] = useState<DrawingType | null>(null);
  const [drawingCount, setDrawingCount] = useState(0);
  const [drawFlags, setDrawFlags] = useState<DrawFlags>(() => {
    try {
      return { magnet: false, stay: false, locked: false, hidden: false, ...JSON.parse(localStorage.getItem('fg.drawflags') ?? '{}') };
    } catch {
      return { magnet: false, stay: false, locked: false, hidden: false };
    }
  });
  const [, bumpStyle] = useState(0);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const lastSaved = useRef('');
  const [ticket, setTicketState] = useState<TicketState>(loadTicket);
  const ticketRef = useRef(ticket);
  const setTicket = (t: TicketState) => {
    ticketRef.current = t;
    setTicketState(t);
    try {
      localStorage.setItem('fg.ticket', JSON.stringify(t));
    } catch {
      /* private mode */
    }
  };
  const [showTicket, setShowTicket] = useState(true);
  const [accountCollapsed, setAccountCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; target: { drawingId: string } | { line: TradeLine } } | null>(null);
  const tradingRef = useRef<TradingView | null>(null);
  tradingRef.current = snap.trading;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((m) => (m === msg ? '' : m)), 3500);
  }, []);

  useEffect(() => {
    replay.onNotice = showToast;
    return () => {
      replay.onNotice = null;
    };
  }, [replay, showToast]);

  const propHandlers = useMemo(
    () => ({
      onEditTypes: () => setShowTypes(true),
      onAdd: (presetId: string, phase: 'eval' | 'funded', o: NewPropAccount) => {
        const err = replay.addPropAccount(presetId, phase, o);
        if (err) showToast(err);
      },
      onUpdate: (id: string, patch: Parameters<ReplayController['updatePropAccount']>[1]) => replay.updatePropAccount(id, patch),
      onRemove: (id: string) => replay.removePropAccount(id),
      onActivate: (id: string) => {
        const err = replay.activateFunded(id);
        if (err) showToast(err);
      },
      onAct: (id: string, a: Parameters<ReplayController['propAct']>[1]) => {
        const err = replay.propAct(id, a);
        if (err) showToast(err);
      },
    }),
    [replay, showToast],
  );

  const act = useCallback(
    (a: TradeAction) => {
      const err = replay.act(a);
      if (err) showToast(err);
      return err;
    },
    [replay, showToast],
  );

  const balanceNow = () => tradingRef.current?.state.balance ?? 0;

  /** Market order from the order panel's settings (quick-trade buttons and Shift+B / Shift+S). */
  const placeMarket = useCallback(
    (side: 'buy' | 'sell', announce: boolean) => {
      const spec = replay.snap.symbol;
      const last = replay.lastPrice;
      if (!spec || last === null) return;
      const o = ticketOrder(ticketRef.current, side, 'market', last, spec, newOrderId(), balanceNow());
      if ('error' in o) return void showToast(o.error);
      const err = act(o.action);
      if (!err && announce) showToast(`${side === 'buy' ? 'Bought' : 'Sold'} ${o.size.qty} ${spec.symbol} at market`);
    },
    [replay, act, showToast],
  );

  /** Stop to entry + the panel's break-even offset. */
  const breakEven = useCallback(() => {
    const p = tradingRef.current?.state.position;
    const spec = replay.snap.symbol;
    if (!p || !spec) return void showToast('No open position');
    if (!act({ kind: 'breakeven', offset: ticketBeOffset(ticketRef.current, spec, p.qty) })) showToast('Stop moved to break-even');
  }, [replay, act, showToast]);

  /** Start (with the panel's trailing settings) or stop trailing the open position's stop. */
  const toggleTrail = useCallback(() => {
    const p = tradingRef.current?.state.position;
    const spec = replay.snap.symbol;
    if (!p || !spec) return void showToast('No open position');
    if (p.trail) {
      if (!act({ kind: 'manage', trail: null })) showToast('Trailing stop off');
      return;
    }
    const t = ticketRef.current;
    const { trail } = ticketManagement({ ...t, trailOn: true }, spec, p.qty);
    if (!trail) return void showToast('Set a trailing distance in the order panel first');
    if (!act({ kind: 'manage', trail }))
      showToast(`Trailing stop on: ${trail.distance} pts behind${trail.start > 0 ? `, from +${trail.start} pts` : ''}`);
  }, [replay, act, showToast]);

  const tradeKey = useCallback(
    (k: TradeKey) => {
      if (k === 'buy' || k === 'sell') return placeMarket(k, true);
      if (k === 'breakeven') return breakEven();
      if (k === 'trail') return toggleTrail();
      const st = tradingRef.current?.state;
      if (k === 'close') {
        if (!st?.position) return void showToast('No open position');
        if (!act({ kind: 'close' })) showToast('Position closed');
        return;
      }
      if (!st?.position && !st?.orders.length) return void showToast('Nothing to flatten');
      if (!act({ kind: 'flatten' })) showToast('Flat: position closed, orders cancelled');
    },
    [act, placeMarket, breakEven, toggleTrail, showToast],
  );

  // ---- charts --------------------------------------------------------------------------
  const store = useMemo(
    () =>
      new DrawingStore({
        onToolChange: setTool,
        onSelectionChange: setSelectedId,
        onDrawingsChange: () => setDrawingCount(store.drawings.length),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const callbacks = useMemo<ChartCallbacks>(
    () => ({
      positionToolDefaults: () => {
        const t = ticketRef.current;
        const spec = replay.snap.symbol;
        if (!spec) return { stopDistance: 25, rr: 2, qty: t.qty };
        const stopDistance = t.slOn ? toPriceDistance(t.sl, t.unit, spec, t.sizing === 'contracts' ? t.qty : 1) : 100 * spec.tickSize;
        const rr = t.slOn && t.tpOn && t.sl > 0 ? t.tp / t.sl : 2;
        const sized = sizeOrder(t, spec, stopDistance, tradingRef.current?.state.balance ?? 0);
        return { stopDistance, rr, qty: sized.error ? Math.max(1, t.qty) : sized.qty };
      },
      getTradeLines: () => tradeLines(tradingRef.current),
      onTradeLineMoved: (line, price) => {
        let err: string | null = null;
        if (line.kind === 'sl') err = replay.act({ kind: 'bracket', sl: price });
        else if (line.kind === 'tp') err = replay.act({ kind: 'bracket', tp: price });
        else if (line.kind === 'order' && line.orderId) err = replay.act({ kind: 'modifyOrder', id: line.orderId, price });
        if (err) showToast(err);
        charts.current.forEach((c) => c.refreshTrading());
      },
      onContextMenu: (target, x, y) => setMenu({ target, x, y }),
      onDrawingSettings: (id) => setSettingsId(id),
    }),
    [replay, showToast],
  );

  useEffect(() => {
    store.setFlags(drawFlags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const onChart = useCallback((index: number, chart: ReplayChart | null) => {
    if (chart) charts.current.set(index, chart);
    else charts.current.delete(index);
  }, []);

  // Read-only handle for the browser smoke test (scripts/e2e/smoke.mjs).
  useEffect(() => {
    (window as unknown as { __fundedgym?: unknown }).__fundedgym = {
      replay,
      store,
      tools: TOOLS.map((t) => ({ type: t.type, points: t.points })),
      get chart() {
        return activeChart();
      },
      get charts() {
        return [...charts.current.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, store]);

  useEffect(() => {
    charts.current.forEach((c) => c.refreshTrading());
  }, [snap.trading]);

  const updateCellStudies = (cell: number, fn: (list: StudyConfig[]) => StudyConfig[]) =>
    setCellStudies((all) => all.map((list, i) => (i === cell ? fn(list) : list)));

  const onStudy = useCallback((cell: number, action: StudyAction, uid: string) => {
    if (action === 'settings') return setEditStudy({ cell, uid });
    setCellStudies((all) =>
      all.map((list, i) =>
        i !== cell ? list : action === 'remove' ? list.filter((s) => s.uid !== uid) : list.map((s) => (s.uid === uid ? { ...s, hidden: !s.hidden } : s)),
      ),
    );
  }, []);

  const setActiveTf = (tf: Timeframe) => setCellTfs((tfs) => tfs.map((x, i) => (i === active ? tf : x)));
  const chooseLayout = (l: Layout) => {
    setLayout(l);
    if (active >= l.cells) setActive(0);
  };

  // ---- data + session dialog on open ---------------------------------------------------
  const refreshSessions = useCallback(async () => {
    const list = await api.sessions();
    setSessions(list);
    return list;
  }, []);

  useEffect(() => {
    api
      .accountTypes()
      .then((list) => {
        replay.setCustomAccountTypes(list);
        setAccountTypes(replay.accountTypes());
      })
      .catch(() => {
        /* built-in types still work */
      });
    api
      .templates()
      .then((t) => {
        setTemplates(t);
        store.defaultStyles = t.drawingStyles;
      })
      .catch(() => {
        /* no templates yet */
      });
    Promise.all([api.symbols(), refreshSessions()])
      .then(([syms, list]) => {
        setSymbols(syms);
        setDialog(list.length ? 'list' : 'new');
      })
      .catch((e: Error) => {
        setDialogError(e.message);
        setDialog('new');
      });
  }, [refreshSessions]);

  const openSession = useCallback(
    async (s: SavedSession) => {
      const sym = symbols.find((x) => x.symbol === s.symbol);
      if (!sym) throw new Error(`No data for ${s.symbol} on this server.`);
      store.setTool(null);
      setCellStudies([0, 1, 2, 3].map((i) => s.studies?.[i] ?? studiesFromFlags(s.indicators)));
      // Layout and per-chart timeframes (older sessions only stored one timeframe).
      const tfs = DEFAULT_CELL_TFS.map((d, i) => s.charts?.[i] ?? (i === 0 ? s.timeframe ?? d : d));
      setLayout(layoutById(s.layout));
      setCellTfs(tfs);
      setActive(0);
      charts.current.forEach((c, i) => (c.tf = tfs[i]));
      await replay.open(sym, {
        startDate: s.startDate,
        template: s.template,
        clock: s.clock,
        stepTf: s.stepTf ?? '1m',
        speed: s.speed,
        events: s.events ?? [],
        account: s.account,
        accounts: s.accounts ?? [],
      });
      if (replay.snap.message && !replay.snap.ready) throw new Error(replay.snap.message);
      store.setAll(s.drawings ?? []);
      setDrawingCount(s.drawings?.length ?? 0);
      setJournal(s.journal ?? {});
      setCurrent(s);
      lastSaved.current = '';
      setDialog(null);
      setDialogError('');
    },
    [replay, symbols, store],
  );

  const onContinue = async (id: string) => {
    try {
      if (current?.id === id) return setDialog(null);
      await flushSave();
      await openSession(await api.session(id));
    } catch (e) {
      setDialogError((e as Error).message);
    }
  };

  const onCreate = async (input: NewSessionInput) => {
    try {
      await flushSave();
      const s = await api.createSession({
        ...input,
        studies: cellStudies,
        speed: replay.snap.speed,
        layout: '1',
        charts: [input.timeframe, ...DEFAULT_CELL_TFS.slice(1)],
        stepTf: '1m',
      });
      await openSession(s);
      await refreshSessions();
    } catch (e) {
      setDialogError((e as Error).message);
    }
  };

  const onDelete = async (id: string) => {
    try {
      await api.deleteSession(id);
      if (current?.id === id) {
        replay.pause();
        setCurrent(null);
      }
      const list = await refreshSessions();
      if (!list.length) setDialog('new');
    } catch (e) {
      setDialogError((e as Error).message);
    }
  };

  // ---- autosave ------------------------------------------------------------------------
  const buildPatch = useCallback((): SessionPatch | null => {
    if (!current || !replay.snap.ready) return null;
    return {
      clock: replay.snap.clock,
      timeframe: cellTfs[0],
      speed: replay.snap.speed,
      template: replay.snap.sessionId,
      studies: cellStudies,
      drawings: store.drawings,
      events: replay.events,
      accounts: replay.savedPropAccounts(),
      layout: layout.id,
      charts: cellTfs,
      stepTf: replay.snap.stepTf,
      journal,
    };
  }, [current, replay, store, layout, cellTfs, cellStudies, journal]);

  const flushSave = useCallback(
    async (keepalive = false) => {
      const patch = buildPatch();
      if (!patch || !current) return;
      const json = JSON.stringify(patch);
      if (json === lastSaved.current) return;
      setSaveState('saving');
      try {
        await api.saveSession(current.id, patch, keepalive);
        lastSaved.current = json;
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [buildPatch, current],
  );

  useEffect(() => {
    const t = window.setInterval(() => void flushSave(), 2000);
    const onHide = () => void flushSave(true);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushSave]);

  // ---- keyboard ------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || document.querySelector('.modal')) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        // Abandon a drawing in progress, else drop the tool, else deselect.
        let had = false;
        charts.current.forEach((c) => (had = c.cancelDraftIfAny() || had));
        if (!had) {
          if (store.tool) store.setTool(null);
          else store.select(null);
        }
        setShowIndicators(false);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.deleteSelected()) e.preventDefault();
      } else if (e.altKey && TOOL_KEYS[e.key.toLowerCase()]) {
        e.preventDefault();
        store.setTool(TOOL_KEYS[e.key.toLowerCase()]);
      } else if (!snap.ready) {
        return;
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts(true);
      } else if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && TRADE_KEYS[e.code]) {
        if (!ticketRef.current.hotkeys || !tradingRef.current) return;
        e.preventDefault();
        if (e.repeat) return; // holding the key must not fire a burst of orders
        tradeKey(TRADE_KEYS[e.code]);
      } else if (e.key === '/') {
        e.preventDefault();
        setShowIndicators(true);
      } else if (e.code === 'Space') {
        e.preventDefault();
        replay.toggle();
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        void replay.nextSession();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        replay.pause();
        replay.stepInterval();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replay, dialog, snap.ready, store, tradeKey]);

  async function saveTemplates(next: Templates, done: string) {
    try {
      const saved = await api.saveTemplates(next);
      setTemplates(saved);
      store.defaultStyles = saved.drawingStyles;
      showToast(done);
    } catch (e) {
      showToast((e as Error).message);
    }
  }

  /** Apply a saved layout: grid, each chart's timeframe and indicators (fresh ids). Drawings and trades stay. */
  function applyTemplate(t: LayoutTemplate) {
    const l = layoutById(t.layout);
    setLayout(l);
    if (active >= l.cells) setActive(0);
    setCellTfs((tfs) => tfs.map((tf, i) => t.charts[i] ?? tf));
    setCellStudies((all) => all.map((list, i) => (t.studies[i] ? t.studies[i].map((c) => ({ ...newStudy(c.id, c.params), colors: { ...c.colors }, hidden: c.hidden })) : list)));
    showToast(`Template "${t.name}" applied`);
  }

  function stepBack() {
    replay.pause();
    const lost = replay.actionsLostByStepBack(true);
    if (lost && !window.confirm(`Going back deletes ${lost} trading action${lost > 1 ? 's' : ''} made after that point (like Tradezella). Continue?`)) return;
    replay.stepBackInterval();
  }

  // ---- render --------------------------------------------------------------------------
  const spec = snap.symbol;
  const tz = spec?.timezone ?? 'America/New_York';
  const exchange = spec?.symbol === 'DEMO' ? 'DEMO DATA' : 'CME';
  const fmt = (p: number) => activeChart()?.formatPrice(p) ?? p.toFixed(2);
  const selectedDrawing = store.get(selectedId);
  const selectedTool = selectedDrawing ? positionToolInfo(selectedDrawing) : null;
  const toolOrder = (() => {
    const last = replay.lastPrice;
    if (!selectedTool || last === null || !spec) return null;
    const side = selectedTool.side === 'long' ? 'buy' : 'sell';
    const near = Math.abs(selectedTool.entry - last) < spec.tickSize / 2;
    const below = selectedTool.entry < last;
    const type: 'market' | 'limit' | 'stop' = near ? 'market' : side === 'buy' ? (below ? 'limit' : 'stop') : below ? 'stop' : 'limit';
    return { side, type } as const;
  })();
  const balance = snap.trading?.state.balance ?? 0;
  const toolSize = selectedTool && spec ? sizeOrder(ticket, spec, Math.abs(selectedTool.entry - selectedTool.stop), balance) : null;
  const toolOrderLabel = toolOrder
    ? `Place ${toolOrder.side === 'buy' ? 'Buy' : 'Sell'} ${toolOrder.type === 'market' ? 'Market' : toolOrder.type === 'limit' ? 'Limit' : 'Stop'} ${toolSize && !toolSize.error ? toolSize.qty : '—'}`
    : '';
  /** Contracts the quick-trade buttons would send now (risk sizing: from the panel's stop). */
  const quickSize =
    spec && ticket.sizing !== 'contracts'
      ? sizeOrder(ticket, spec, ticket.slOn ? toPriceDistance(ticket.sl, ticket.unit, spec, 1) : null, balance)
      : null;
  /** Items for the right-click menu, depending on what was clicked. */
  function menuItems(): Array<{ label: string; onClick: () => void; tone?: 'buy' | 'sell' | 'danger'; keys?: string }> {
    if (!menu) return [];
    const t = menu.target;
    if ('line' in t) {
      const l = t.line;
      if (l.kind === 'order' && l.orderId) return [{ label: 'Cancel order', tone: 'danger', onClick: () => void act({ kind: 'cancel', id: l.orderId! }) }];
      const trailing = Boolean(snap.trading?.state.position?.trail);
      const manage = [
        { label: 'Move stop to break-even', keys: 'Shift+E', onClick: breakEven },
        { label: trailing ? 'Stop trailing' : 'Trail the stop', keys: 'Shift+T', onClick: toggleTrail },
      ];
      if (l.kind === 'sl') return [...manage, { label: 'Remove stop-loss', tone: 'danger', onClick: () => void act({ kind: 'bracket', sl: null }) }];
      if (l.kind === 'tp') return [{ label: 'Remove take-profit', tone: 'danger', onClick: () => void act({ kind: 'bracket', tp: null }) }];
      return [
        ...manage,
        { label: 'Close position', keys: 'Shift+C', tone: 'danger', onClick: () => void act({ kind: 'close' }) },
        { label: 'Flatten (close + cancel orders)', keys: 'Shift+F', onClick: () => void act({ kind: 'flatten' }) },
      ];
    }
    const items: Array<{ label: string; onClick: () => void; tone?: 'buy' | 'sell' | 'danger'; keys?: string }> = [];
    const d = store.get(t.drawingId);
    const info = d ? positionToolInfo(d) : null;
    if (info && toolOrder) items.push({ label: `${toolOrderLabel} @ ${fmt(info.entry)}`, tone: toolOrder.side === 'buy' ? 'buy' : 'sell', onClick: placeFromTool });
    if (d) items.push({ label: 'Settings…', keys: 'Double-click', onClick: () => setSettingsId(d.id) });
    items.push({ label: 'Delete', tone: 'danger', onClick: () => store.deleteSelected() });
    return items;
  }

  function placeFromTool() {
    if (!selectedTool || !toolOrder || !spec || !toolSize) return;
    if (toolSize.error) return void showToast(toolSize.error);
    const m = ticketManagement(ticket, spec, toolSize.qty);
    const base = { kind: 'order' as const, id: newOrderId(), side: toolOrder.side, qty: toolSize.qty, sl: selectedTool.stop, tp: selectedTool.target, ...(m.trail ? { trail: m.trail } : {}), ...(m.be ? { be: m.be } : {}) };
    const err = toolOrder.type === 'market' ? act({ ...base, type: 'market' }) : act({ ...base, type: toolOrder.type, price: selectedTool.entry });
    if (!err) showToast(`${toolOrderLabel} placed`);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" title="FundedGym">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="FundedGym" width={26} height={26} />
        </div>
        <button className="symbol-chip" onClick={() => setDialog(sessions.length ? 'list' : 'new')} title="Sessions">
          <span className="sym">{spec?.symbol ?? 'Select'}</span>
          {current && <span className="sess">{current.name}</span>}
        </button>
        <div className="sep" />
        <div className="tf-group" title={layout.cells > 1 ? 'Timeframe of the selected chart (click a chart to select it)' : 'Timeframe'}>
          {TIMEFRAMES.map((tf) => (
            <button key={tf} className={`tb ${tf === cellTfs[active] ? 'active' : ''}`} onClick={() => setActiveTf(tf as Timeframe)} disabled={!snap.ready}>
              {tf}
            </button>
          ))}
        </div>
        <div className="sep" />
        <LayoutPicker value={layout} onChange={chooseLayout} />
        <TemplatesMenu
          layouts={templates.layouts}
          current={`${layout.cells} chart${layout.cells > 1 ? 's' : ''} · ${cellTfs.slice(0, layout.cells).join(', ')} · ${cellStudies.slice(0, layout.cells).reduce((n, l) => n + l.length, 0)} indicators`}
          onSave={(name) => void saveTemplates({ ...templates, layouts: [...templates.layouts.filter((t) => t.name !== name), { id: `t${Date.now().toString(36)}`, name, layout: layout.id, charts: cellTfs, studies: cellStudies }] }, `Template "${name}" saved`)}
          onApply={applyTemplate}
          onDelete={(id) => void saveTemplates({ ...templates, layouts: templates.layouts.filter((t) => t.id !== id) }, 'Template deleted')}
        />
        <div className="sep" />
        <button className={`tb with-icon ${showIndicators ? 'active' : ''}`} onClick={() => setShowIndicators(true)} disabled={!snap.ready} title="Indicators (/)">
          {Icons.indicators}
          Indicators
        </button>
        <div className="grow" />
        <span className={`save ${saveState}`} title={IS_DEMO ? 'The online demo saves nothing: install FundedGym to keep your sessions' : 'Sessions save automatically'}>
          {current ? (IS_DEMO ? 'Demo: not saved' : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved' : 'Saved') : ''}
        </span>
        <span className="clock">{fmtClock(snap.clock, tz)}</span>
        <button className={`tb with-icon pill ${showResults ? 'active' : ''}`} onClick={() => setShowResults(true)} disabled={!snap.trading} title="Results: metrics, equity curve and breakdowns">
          Results
        </button>
        <button className={`tb with-icon pill trade ${showTicket ? 'active' : ''}`} onClick={() => setShowTicket((v) => !v)} title="Order panel">
          Trade
        </button>
        <button className={`tb with-icon pill ${showData ? 'active' : ''}`} onClick={() => setShowData(true)} title="Market data on this server, Databento downloads, signal files">
          Data
        </button>
        <button className="tb with-icon" onClick={() => setDialog(sessions.length ? 'list' : 'new')}>
          {Icons.sessions}
          Sessions
        </button>
      </header>

      <div className="body">
        <DrawBar
          tool={tool}
          onTool={(t) => store.setTool(t)}
          hasDrawings={drawingCount > 0}
          onRemoveAll={() => store.removeAll()}
          flags={drawFlags}
          onFlags={(f) => {
            const next = { ...drawFlags, ...f };
            setDrawFlags(next);
            store.setFlags(f);
            try {
              localStorage.setItem('fg.drawflags', JSON.stringify(next));
            } catch {
              /* private mode */
            }
          }}
        />
        <div className="center">
        {spec?.symbol === 'DEMO' && <DemoNotice onGetData={() => setShowData(true)} />}
        <main className="chart-wrap">
          <div
            className="chart-grid"
            style={{ gridTemplateColumns: layout.columns, gridTemplateRows: layout.rows, gridTemplateAreas: layout.areas }}
          >
            {CELL_NAMES.slice(0, layout.cells).map((area, i) => (
              <ChartCell
                key={i}
                index={i}
                area={area}
                tf={cellTfs[i]}
                active={i === active}
                showActive={layout.cells > 1}
                replay={replay}
                store={store}
                callbacks={callbacks}
                studies={cellStudies[i]}
                onStudy={onStudy}
                ready={snap.ready && Boolean(spec)}
                symbol={spec?.symbol ?? ''}
                exchange={exchange}
                fmt={fmt}
                onActivate={setActive}
                onChart={onChart}
              >
                {i === active && spec && (
                  <div className="quick-trade">
                    <button
                      className="qt sell"
                      title="Sell at market with the order panel's size, bracket and stop management (Shift+S)"
                      onClick={() => placeMarket('sell', false)}
                    >
                      <span>SELL</span>
                      <b>{replay.lastPrice !== null ? fmt(replay.lastPrice) : '—'}</b>
                    </button>
                    {quickSize ? (
                      <input
                        className={`qt-qty ${quickSize.error ? 'warn' : ''}`}
                        value={quickSize.error ? '—' : quickSize.qty}
                        readOnly
                        title={quickSize.error ?? `Contracts sized by risk: ${ticket.sizing === 'usd' ? `$${ticket.riskUsd}` : `${ticket.riskPct}% of balance`} to a ${ticket.sl} ${ticket.unit === 'usd' ? '$' : ticket.unit} stop`}
                      />
                    ) : (
                      <input
                        className="qt-qty"
                        value={ticket.qty}
                        title="Contracts"
                        onChange={(e) => setTicket({ ...ticket, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                      />
                    )}
                    <button
                      className="qt buy"
                      title="Buy at market with the order panel's size, bracket and stop management (Shift+B)"
                      onClick={() => placeMarket('buy', false)}
                    >
                      <span>BUY</span>
                      <b>{replay.lastPrice !== null ? fmt(replay.lastPrice) : '—'}</b>
                    </button>
                  </div>
                )}
              </ChartCell>
            ))}
          </div>
          {snap.ready && selectedDrawing && !selectedTool && (
            <div className="tool-bar style-bar">
              {['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#00bcd4', '#ffeb3b', '#d1d4dc'].map((c) => (
                <button
                  key={c}
                  className={`swatch ${(selectedDrawing.color ?? '#2962ff') === c ? 'on' : ''}`}
                  style={{ background: c }}
                  title={c}
                  onClick={() => {
                    store.styleSelected({ color: c });
                    bumpStyle((n) => n + 1);
                  }}
                />
              ))}
              <span className="rb-sep" />
              {[1, 2, 3, 4].map((w) => (
                <button
                  key={w}
                  className={`text-btn ${(selectedDrawing.width ?? 1.5) === w ? 'on' : ''}`}
                  title={`${w}px`}
                  onClick={() => {
                    store.styleSelected({ width: w });
                    bumpStyle((n) => n + 1);
                  }}
                >
                  <span className="wline" style={{ height: w }} />
                </button>
              ))}
              <span className="rb-sep" />
              {(['solid', 'dashed', 'dotted'] as const).map((st) => (
                <button
                  key={st}
                  className={`text-btn ${(selectedDrawing.dash ?? 'solid') === st ? 'on' : ''}`}
                  title={st}
                  onClick={() => {
                    store.styleSelected({ dash: st });
                    bumpStyle((n) => n + 1);
                  }}
                >
                  {st === 'solid' ? '───' : st === 'dashed' ? '- - -' : '·····'}
                </button>
              ))}
              <span className="rb-sep" />
              <button
                className="text-btn"
                title={`New ${selectedDrawing.type} drawings start with this colour, width and line style`}
                onClick={() => {
                  void saveTemplates({ ...templates, drawingStyles: { ...templates.drawingStyles, [selectedDrawing.type]: styleOf(selectedDrawing) } }, 'Saved as the default style for this tool');
                }}
              >
                Save as default
              </button>
              <button className="text-btn" title="All settings (or double-click the drawing)" onClick={() => setSettingsId(selectedDrawing.id)}>
                Settings…
              </button>
              <button className="text-btn" onClick={() => store.deleteSelected()}>
                Delete
              </button>
            </div>
          )}
          {snap.ready && spec && selectedTool && (
            <div className="tool-bar">
              <span className={selectedTool.side === 'long' ? 'up' : 'down'}>{selectedTool.side === 'long' ? 'Long' : 'Short'} position</span>
              <span>
                Entry <b>{fmt(selectedTool.entry)}</b> · Stop <b>{fmt(selectedTool.stop)}</b> · Target <b>{fmt(selectedTool.target)}</b> · R:R <b>{selectedTool.rr.toFixed(2)}</b>
              </span>
              <button className={`place ${selectedTool.side === 'long' ? 'buy' : 'sell'}`} onClick={placeFromTool}>
                {toolOrderLabel}
              </button>
              <button className="text-btn" onClick={() => store.deleteSelected()}>
                Delete
              </button>
            </div>
          )}
          {toast && <div className="toast">{toast}</div>}
          {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
          {snap.ready && (
            <div className="replay-bar">
              <button title={`Back one ${snap.stepTf} step (←)`} onClick={stepBack}>
                {Icons.stepBack}
              </button>
              <button className="play" title="Play / pause (Space)" onClick={() => replay.toggle()}>
                {snap.playing ? Icons.pause : Icons.play}
              </button>
              <button title={`Forward one ${snap.stepTf} step (→)`} onClick={() => { replay.pause(); replay.stepInterval(); }}>
                {Icons.stepForward}
              </button>
              <label className="rb-field" title="How far one step moves: to the close of the next candle of this timeframe">
                <span>Step</span>
                <select value={snap.stepTf} onChange={(e) => replay.setStepTf(e.target.value as Timeframe)}>
                  {STEP_TFS.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </label>
              <select value={snap.speed} title="Replay speed (steps per second)" onChange={(e) => replay.setSpeed(Number(e.target.value))}>
                {SPEEDS.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}/s
                  </option>
                ))}
              </select>
              <div className="rb-sep" />
              <button className="text" title="Jump to the next session open (Shift + →)" onClick={() => void replay.nextSession()}>
                {Icons.nextSession}
                <span>Next session</span>
              </button>
              <select value={snap.sessionId} title="What a session is" onChange={(e) => replay.setSession(e.target.value)}>
                {(spec?.sessions ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <div className="rb-sep" />
              <button title="Scroll every chart to the latest bar" onClick={() => charts.current.forEach((c) => c.scrollToLatest())}>
                {Icons.latest}
              </button>
            </div>
          )}
          {snap.loading && <div className="loading">Loading bars…</div>}
          {snap.message && snap.ready && !toast && <div className="toast">{snap.message}</div>}
        </main>
          {snap.trading && (
            <AccountPanel
              trading={snap.trading}
              fmt={fmt}
              tz={tz}
              onAct={(a) => void act(a)}
              collapsed={accountCollapsed}
              onToggle={() => setAccountCollapsed((v) => !v)}
              props={{ accounts: snap.accounts, types: accountTypes, clock: snap.clock, ...propHandlers }}
              tradingDayStart={spec?.tradingDayStart ?? '18:00'}
              onOpenResults={() => setShowResults(true)}
              onBreakEven={breakEven}
              onToggleTrail={toggleTrail}
              journal={journal}
              onJournal={(trade, number) => setJournalFor({ trade, number })}
              onExportTrades={() => snap.trading && downloadText(`${slug(current?.name ?? 'fundedgym')}-trades.csv`, tradesCsv(snap.trading.state.trades, tz, journal))}
            />
          )}
        </div>
        {showTicket && spec && snap.ready && (
          <OrderTicket
            ticket={ticket}
            onChange={setTicket}
            spec={spec}
            last={replay.lastPrice}
            balance={balance}
            fmt={fmt}
            onPlace={(a) => void act(a)}
            onClose={() => setShowTicket(false)}
            onShortcuts={() => setShowShortcuts(true)}
          />
        )}
      </div>

      {showIndicators && (
        <IndicatorsDialog
          chartLabel={layout.cells > 1 ? `the selected chart (${cellTfs[active]})` : 'the chart'}
          onClose={() => setShowIndicators(false)}
          onAdd={(id) => {
            const study = newStudy(id);
            updateCellStudies(active, (list) => [...list, study]);
            setShowIndicators(false);
            if (id === 'signals') setEditStudy({ cell: active, uid: study.uid });
            showToast(`${STUDY_BY_ID.get(id)?.name} added`);
          }}
        />
      )}
      {editStudy &&
        (() => {
          const cfg = cellStudies[editStudy.cell]?.find((x) => x.uid === editStudy.uid);
          return cfg ? (
            <StudySettings
              cfg={cfg}
              onClose={() => setEditStudy(null)}
              onSave={(next) => {
                updateCellStudies(editStudy.cell, (list) => list.map((x) => (x.uid === next.uid ? next : x)));
                setEditStudy(null);
              }}
            />
          ) : null;
        })()}
      {showResults && snap.trading && (
        <ResultsDialog
          sources={[
            {
              id: 'base',
              name: 'Base account',
              trades: snap.trading.state.trades,
              startingBalance: snap.trading.config.startingBalance,
              openPnl: snap.trading.unrealized,
            },
            ...snap.accounts.map(
              (a): ReportSource => ({
                id: a.id,
                name: a.name,
                trades: a.closedTrades,
                startingBalance: a.preset.accountSize,
                openPnl: a.unrealized,
                prop: { status: `${a.phase === 'eval' ? 'evaluation' : 'funded'} ${a.status}`, fees: a.fees, paid: a.payouts.reduce((s, p) => s + p.received, 0), payouts: a.payouts.length },
              }),
            ),
          ]}
          tz={tz}
          tradingDayStart={spec?.tradingDayStart ?? '18:00'}
          types={accountTypes}
          whatIf={(types, o) => replay.whatIf(types, o)}
          clock={snap.clock}
          onClose={() => setShowResults(false)}
          journal={journal}
          fileStem={current?.name ?? 'fundedgym'}
        />
      )}
      {journalFor && spec && (
        <JournalDialog
          trade={journalFor.trade}
          number={journalFor.number}
          entry={journal[journalKey(journalFor.trade)]}
          knownTags={[...new Set(Object.values(journal).flatMap((j) => j.tags))].sort()}
          tz={tz}
          fmt={fmt}
          capture={async () => (await activeChart()?.screenshot()) ?? null}
          onSave={(e) => {
            const k = journalKey(journalFor.trade);
            setJournal((all) => {
              const next = { ...all };
              if (!e.note.trim() && !e.tags.length && !e.rating && !e.shots.length) delete next[k];
              else next[k] = e;
              return next;
            });
            setJournalFor(null);
          }}
          onClose={() => setJournalFor(null)}
        />
      )}
      {settingsId &&
        (() => {
          const d = store.get(settingsId);
          if (!d) return null;
          return (
            <DrawingSettings
              key={settingsId}
              drawing={d}
              tz={tz}
              fmt={fmt}
              savedDefault={templates.drawingStyles[d.type]}
              onPreview={(next) => store.update(settingsId, next, false)}
              onCommit={(next) => {
                store.update(settingsId, next, true);
                setSettingsId(null);
                bumpStyle((n) => n + 1);
              }}
              onCancel={(orig) => {
                store.update(settingsId, orig, false);
                setSettingsId(null);
              }}
              onSaveDefault={(st) => void saveTemplates({ ...templates, drawingStyles: { ...templates.drawingStyles, [d.type]: st } }, `Saved as the default style for new ${d.type} drawings`)}
            />
          );
        })()}
      {showData && (
        <DataDialog
          symbols={symbols}
          onDataChanged={() => {
            api.symbols().then(setSymbols).catch(() => {});
            showToast('New bars imported. Start or reopen a session to use them.');
          }}
          onClose={() => setShowData(false)}
        />
      )}
      {showShortcuts && <ShortcutsDialog hotkeys={ticket.hotkeys} onClose={() => setShowShortcuts(false)} />}
      {showTypes && (
        <AccountTypesDialog
          types={accountTypes}
          onClose={() => setShowTypes(false)}
          onSave={async (custom) => {
            const saved = await api.saveAccountTypes(custom);
            replay.setCustomAccountTypes(saved);
            setAccountTypes(replay.accountTypes());
            showToast('Account types saved');
          }}
        />
      )}
      {dialog && (
        <SessionDialog
          mode={dialog}
          sessions={sessions}
          symbols={symbols}
          currentId={current?.id ?? null}
          canClose={Boolean(current)}
          error={dialogError}
          onMode={setDialog}
          onContinue={onContinue}
          onDelete={onDelete}
          onCreate={onCreate}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
