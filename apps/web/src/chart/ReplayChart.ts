/**
 * The chart adapter: the ONLY module that talks to Lightweight Charts (TradingView's
 * open-source chart, Apache 2.0).
 *
 * Responsibilities
 *  - TradingView-style look: colours, crosshair, volume overlaid at the bottom of the price pane.
 *  - Replay feed: `reset()` loads candles up to the replay clock, `push()` adds/updates the
 *    forming candle. Older history pages in when you scroll left. Nothing after the clock is
 *    ever given to the chart.
 *  - Indicators (EMA 9/21, session VWAP) computed incrementally by IndicatorBook.
 *  - Drawing tools: our own, painted by a series primitive. While a tool is selected, a
 *    press-and-drag draws instead of panning (TradingView behaviour). Click-click also works.
 *    Drawings can be selected, moved by their handles or body, and deleted.
 */
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  LineSeries,
  LineStyle,
  IPriceLine,
  Logical,
  MouseEventParams,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import { Candle, isDailyOrAbove, Line, pricePrecision, SessionBox, SignalMark, Timeframe } from '@fundedgym/engine';
import { onSignalsChange, signalsFor } from '../signals';
import type { ReplayController } from '../replay';
import type { DrawingStore } from './drawingStore';
import { applyHandle, DEFAULT_COLOR, Drawing, expandPositionTool, Geometry, geometry, hitTest, Px, TOOL_BY_TYPE, TOOL_POINTS } from './drawings';
import { IndicatorBook } from './indicatorBook';
import { StudyConfig, StudyDef, STUDY_BY_ID, studyTitle } from './studyDefs';
import { TimeMap, TF_MS, toChartTime } from './timeMap';

export const THEME = {
  bg: '#131722',
  text: '#d1d4dc',
  muted: '#787b86',
  grid: 'rgba(42, 46, 57, 0.5)',
  border: '#2a2e39',
  up: '#089981',
  down: '#f23645',
  ema9: '#f7a600',
  ema21: '#b175ff',
  vwap: '#2962ff',
  crosshair: '#9598a1',
  label: '#363a45',
};

export interface StudyLegendRow {
  uid: string;
  title: string;
  /** 0 = price pane; higher = the study's own pane. */
  pane: number;
  hidden: boolean;
  values: Array<{ color: string; text: string }>;
}

export interface LegendData {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  change: number;
  changePct: number;
  studies: StudyLegendRow[];
  /** Top of each pane in px from the top of the chart (pane 0 = 0). */
  paneTops: number[];
}

/** A study on this chart: its config, definition, series and latest computed values. */
interface StudyRuntime {
  cfg: StudyConfig;
  def: StudyDef;
  pane: number;
  series: Map<string, ISeriesApi<'Line'> | ISeriesApi<'Histogram'>>;
  levels: IPriceLine[];
  values: Record<string, Line>;
  boxes: SessionBox[];
  marks: SignalMark[];
}

/** A live trading line on the chart: position, its stop/target, or a working order. */
export interface TradeLine {
  key: string;
  kind: 'position' | 'sl' | 'tp' | 'order';
  price: number;
  color: string;
  text: string;
  draggable: boolean;
  orderId?: string;
}

/** Shared by every chart in the layout (the legend callback is per chart). */
export interface ChartCallbacks {
  /** Defaults for a freshly placed Long/Short position tool (price distance, R:R, contracts). */
  positionToolDefaults: () => { stopDistance: number; rr: number; qty: number };
  getTradeLines: () => TradeLine[];
  /** A trade line was dragged to a new price (modify stop/target/order). */
  onTradeLineMoved: (line: TradeLine, price: number) => void;
  /** Right-click on a drawing or a trade line. Coordinates are client (page) pixels. */
  onContextMenu: (target: { drawingId: string } | { line: TradeLine }, clientX: number, clientY: number) => void;
  /** Double-click on a drawing: open its Settings window. */
  onDrawingSettings: (drawingId: string) => void;
}

/**
 * A drawing being placed. `mode`: fixed point count, freehand (points added while dragging),
 * or multi (a point per click until double-click / Esc).
 */
type Draft = { drawing: Drawing; fixed: number; downAt: Px; dragged: boolean; mode: 'fixed' | 'free' | 'multi'; lastAdded?: Px };
type Drag =
  | { kind: 'handle'; id: string; index: number }
  | { kind: 'move'; id: string; start: { logical: number; price: number }; orig: Drawing }
  | { kind: 'trade'; line: TradeLine; price: number };

let idCounter = 0;
const newId = () => `d${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export class ReplayChart {
  private chart: IChartApi;
  private candles: ISeriesApi<'Candlestick'>;
  private book: IndicatorBook;
  private studies: StudyRuntime[] = [];
  private studyConfigs: StudyConfig[] = [];
  /** Index of the first candle whose study values have not been pushed to the series yet. */
  private studyDirtyFrom: number | null = null;
  private studyFrame = 0;
  private timeMap = new TimeMap();
  private indexByChartTime = new Map<number, number>();
  private moreOlder = false;
  private loadingOlder = false;
  private destroyed = false;
  private tz = 'America/New_York';
  private fmt = (p: number) => p.toFixed(2);
  private drawingsPrim: DrawingsPrimitive;
  private unsubscribe: () => void;
  private unsubscribeSignals: () => void;
  /** Open time of the newest 1-minute bar this chart has, and of the oldest. */
  private lastTime = 0;
  private fromTime = 0;

  private hoverId: string | null = null;
  private draft: Draft | null = null;
  private drag: Drag | null = null;
  private suppressClick = false;

  constructor(
    private el: HTMLElement,
    private replay: ReplayController,
    private store: DrawingStore,
    private cb: ChartCallbacks,
    public tf: Timeframe,
    private onLegend: (l: LegendData | null) => void,
  ) {
    this.chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: THEME.bg },
        textColor: THEME.text,
        fontSize: 12,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
        attributionLogo: true,
      },
      grid: { vertLines: { color: THEME.grid }, horzLines: { color: THEME.grid } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: THEME.crosshair, style: LineStyle.Dashed, width: 1, labelBackgroundColor: THEME.label },
        horzLine: { color: THEME.crosshair, style: LineStyle.Dashed, width: 1, labelBackgroundColor: THEME.label },
      },
      rightPriceScale: { borderColor: THEME.border, scaleMargins: { top: 0.08, bottom: 0.2 } },
      timeScale: { borderColor: THEME.border, timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 7 },
      localization: { timeFormatter: (t: Time) => fmtCrosshairTime(t as number, isDailyOrAbove(this.tf)) },
    });

    this.candles = this.chart.addSeries(CandlestickSeries, {
      upColor: THEME.up,
      downColor: THEME.down,
      borderVisible: false,
      wickUpColor: THEME.up,
      wickDownColor: THEME.down,
    });

    this.book = new IndicatorBook((ts) => (isDailyOrAbove(this.tf) ? ts : replay.tradeDayAt(ts)));
    this.drawingsPrim = new DrawingsPrimitive(this);
    this.candles.attachPrimitive(this.drawingsPrim);
    this.unsubscribe = store.subscribe(() => {
      // Another chart may have finished or cancelled the drawing this one was previewing.
      if (this.draft && !store.tool) this.draft = null;
      this.el.classList.toggle('drawing-armed', store.tool !== null);
      this.drawingsPrim.requestUpdate();
    });

    // An imported signals file finished loading (or changed): redraw its markers.
    this.unsubscribeSignals = onSignalsChange(() => {
      if (this.studies.some((s) => s.def.marks)) this.computeStudies(true);
    });

    this.chart.subscribeCrosshairMove(this.onCrosshair);
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(this.onRangeChange);
    el.addEventListener('mousedown', this.onMouseDown, true);
    el.addEventListener('mousemove', this.onHoverMove, true);
    el.addEventListener('click', this.onClickCapture, true);
    el.addEventListener('contextmenu', this.onContextMenu, true);
    el.addEventListener('dblclick', this.onDoubleClick, true);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.rangeFrame);
    this.unsubscribe();
    this.unsubscribeSignals();
    cancelAnimationFrame(this.studyFrame);
    this.el.removeEventListener('mousedown', this.onMouseDown, true);
    this.el.removeEventListener('mousemove', this.onHoverMove, true);
    this.el.removeEventListener('click', this.onClickCapture, true);
    this.el.removeEventListener('contextmenu', this.onContextMenu, true);
    this.el.removeEventListener('dblclick', this.onDoubleClick, true);
    window.removeEventListener('mousemove', this.onDragMove, true);
    window.removeEventListener('mouseup', this.onDragUp, true);
    this.chart.remove();
  }

  // ---- replay feed ---------------------------------------------------------------------

  /** Show a different timeframe. */
  setTimeframe(tf: Timeframe) {
    if (tf === this.tf) return;
    this.tf = tf;
    this.reset();
  }

  /** The replay clock moved forward: add/update the candles this chart is missing. */
  advance() {
    if (!this.book.candles.length) return this.reset();
    for (const c of this.replay.candlesSince(this.tf, this.lastTime)) this.push(c);
    this.lastTime = this.replay.snap.clock ?? this.lastTime;
  }

  /** Replace everything: new session, jump, step back or timeframe change. */
  reset() {
    const spec = this.replay.spec;
    if (!spec) return;
    this.tz = spec.timezone;
    const prec = pricePrecision(spec.tickSize);
    this.fmt = (p: number) => p.toLocaleString('en-US', { minimumFractionDigits: prec, maximumFractionDigits: prec });
    this.candles.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: spec.tickSize } });
    const page = this.replay.candlesEnding(this.tf, 1500);
    this.moreOlder = page.more;
    this.fromTime = page.fromTime;
    this.lastTime = this.replay.snap.clock ?? 0;
    this.setAll(page.candles);
    this.chart.timeScale().scrollToRealTime();
    this.emitLegend(null);
    // Daily and weekly charts need months behind the clock: fetch them, then draw again.
    const tf = this.tf;
    void this.replay.ensureHistory(tf).then((added) => {
      if (added && !this.destroyed && this.tf === tf) this.reset();
    });
  }

  push(candle: Candle) {
    const kind = this.book.upsert(candle);
    const i = this.book.candles.length - 1;
    const t = toChartTime(candle.timestamp, this.tz) as UTCTimestamp;
    if (kind === 'append') {
      this.timeMap.times.push(candle.timestamp);
      this.indexByChartTime.set(t, i);
    }
    this.candles.update({ time: t, open: candle.open, high: candle.high, low: candle.low, close: candle.close });
    this.markStudiesDirty(i);
  }

  private setAll(candles: Candle[]) {
    this.book.reset(candles);
    this.timeMap.set(
      candles.map((c) => c.timestamp),
      TF_MS[this.tf],
    );
    this.indexByChartTime.clear();
    const times = candles.map((c, i) => {
      const t = toChartTime(c.timestamp, this.tz) as UTCTimestamp;
      this.indexByChartTime.set(t, i);
      return t;
    });
    this.candles.setData(candles.map((c, i) => ({ time: times[i], open: c.open, high: c.high, low: c.low, close: c.close })));
    this.computeStudies(true);
  }

  // ---- studies (indicators) ------------------------------------------------------------

  /** Replace this chart's indicators. Rebuilds their series; cheap enough to do on any edit. */
  setStudies(configs: StudyConfig[]) {
    this.studyConfigs = configs;
    for (const s of this.studies) for (const se of s.series.values()) this.chart.removeSeries(se);
    this.studies = [];
    let nextPane = 1;
    for (const cfg of configs) {
      const def = STUDY_BY_ID.get(cfg.id);
      if (!def) continue;
      const pane = def.pane === 'own' ? nextPane++ : 0;
      const rt: StudyRuntime = { cfg, def, pane, series: new Map(), levels: [], values: {}, boxes: [], marks: [] };
      for (const out of def.outputs) {
        const color = cfg.colors[out.key] ?? out.color;
        const common = { priceLineVisible: false, lastValueVisible: def.pane === 'own', visible: !cfg.hidden, title: '' };
        let se: ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
        if (out.style === 'histogram') {
          se = this.chart.addSeries(
            HistogramSeries,
            def.pane === 'volume'
              ? { ...common, color, priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false }
              : { ...common, color },
            pane,
          );
        } else {
          se = this.chart.addSeries(
            LineSeries,
            {
              ...common,
              color,
              lineWidth: (out.width ?? 1) as 1 | 2 | 3 | 4,
              crosshairMarkerVisible: false,
              lineVisible: out.style !== 'dots',
              pointMarkersVisible: out.style === 'dots',
              pointMarkersRadius: 1.5,
              ...(def.pane === 'volume' ? { priceScaleId: 'vol', lastValueVisible: false } : {}),
            },
            pane,
          );
        }
        rt.series.set(out.key, se);
      }
      const first = rt.series.values().next().value;
      if (first && def.levels) {
        rt.levels = def.levels.map((price) =>
          first.createPriceLine({ price, color: '#787b86', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }),
        );
      }
      if (def.pane === 'volume') this.chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      this.studies.push(rt);
    }
    // Own-pane studies get a compact height, like TradingView's default.
    const panes = this.chart.panes();
    for (let i = 1; i < panes.length; i++) panes[i].setHeight(110);
    this.computeStudies(true);
  }

  private studyContext() {
    const spec = this.replay.spec;
    return {
      dayOf: (ts: number) => (isDailyOrAbove(this.tf) ? ts : this.replay.tradeDayAt(ts)),
      timeZone: spec?.timezone ?? 'America/New_York',
      tfMs: TF_MS[this.tf],
      clock: this.replay.snap.clock,
      signals: signalsFor,
      equityRolls: !spec?.group || spec.group === 'Equity index',
    };
  }

  /**
   * Recompute every study over the chart's candles. `full` re-sends all points (new data);
   * otherwise only points from `studyDirtyFrom` on are updated (replay steps).
   */
  private computeStudies(full: boolean) {
    const candles = this.book.candles;
    const from = full ? 0 : (this.studyDirtyFrom ?? candles.length);
    this.studyDirtyFrom = null;
    if (!candles.length) {
      for (const s of this.studies) for (const se of s.series.values()) se.setData([]);
      this.emitLegend(null);
      return;
    }
    const ctx = this.studyContext();
    const times = candles.map((c) => toChartTime(c.timestamp, this.tz) as UTCTimestamp);
    for (const s of this.studies) {
      s.values = s.def.compute(candles, s.cfg.params, ctx);
      s.boxes = s.def.boxes ? s.def.boxes(candles, s.cfg.params, ctx) : [];
      s.marks = s.def.marks ? s.def.marks(candles, s.cfg.params, ctx) : [];
      for (const [key, se] of s.series) {
        const vals = s.values[key] ?? [];
        const point = (i: number) => {
          const v = vals[i];
          if (v === null || v === undefined || !Number.isFinite(v)) return { time: times[i] };
          if (key === 'hist') return { time: times[i], value: v, color: v >= 0 ? 'rgba(38,166,154,0.7)' : 'rgba(239,83,80,0.7)' };
          if (s.def.pane === 'volume' && key === 'v') {
            const c = candles[i];
            return { time: times[i], value: v, color: c.close >= c.open ? 'rgba(8,153,129,0.45)' : 'rgba(242,54,69,0.45)' };
          }
          return { time: times[i], value: v };
        };
        if (full || from === 0) (se as ISeriesApi<'Line'>).setData(candles.map((_, i) => point(i)) as never);
        else for (let i = from; i < candles.length; i++) (se as ISeriesApi<'Line'>).update(point(i) as never);
      }
    }
    this.drawingsPrim.requestUpdate();
    if (!this.crosshairActive) this.emitLegend(null);
  }

  /** Replay steps can come 60× a second: batch study updates into one per animation frame. */
  private markStudiesDirty(fromIndex: number) {
    this.studyDirtyFrom = this.studyDirtyFrom === null ? fromIndex : Math.min(this.studyDirtyFrom, fromIndex);
    if (this.studyFrame) return;
    this.studyFrame = requestAnimationFrame(() => {
      this.studyFrame = 0;
      this.computeStudies(false);
    });
  }

  get sessionBoxes(): SessionBox[] {
    return this.studies.filter((s) => !s.cfg.hidden).flatMap((s) => s.boxes);
  }

  get signalMarks(): SignalMark[] {
    return this.studies.filter((s) => !s.cfg.hidden).flatMap((s) => s.marks);
  }

  /** Bar index (logical) of a candle time, for drawing boxes. */
  logicalOf(t: number) {
    return this.timeMap.toLogical(t);
  }

  /**
   * X pixel of a (possibly fractional) bar index. Lightweight Charts only maps whole bar
   * indexes (it returns 0 for fractions), so interpolate between the two neighbouring bars.
   */
  xOfLogical(l: number): number | null {
    const ts = this.chart.timeScale();
    const i = Math.floor(l);
    const x0 = ts.logicalToCoordinate(i as Logical);
    if (x0 === null) return null;
    if (l === i) return x0;
    const x1 = ts.logicalToCoordinate((i + 1) as Logical);
    return x1 === null ? x0 : x0 + (l - i) * (x1 - x0);
  }

  /** Page in older candles when the user scrolls near the left edge. */
  /**
   * Visible range changed. Paging happens on the next frame, never inside the chart's own
   * callback: replacing a series' data while Lightweight Charts is mid-update leaves its views
   * pointing at bars that no longer exist ("Value is null").
   */
  private rangeFrame = 0;
  private onRangeChange = () => {
    if (this.rangeFrame || this.destroyed) return;
    this.rangeFrame = requestAnimationFrame(() => {
      this.rangeFrame = 0;
      if (!this.destroyed) this.onRange(this.chart.timeScale().getVisibleLogicalRange());
    });
  };

  private onRange = (range: { from: number; to: number } | null) => {
    if (!range || this.loadingOlder || range.from > 30) return;
    if (!this.moreOlder) {
      // At the start of what is loaded: fetch the month before, if the data has one.
      if (!this.replay.hasOlderMonths()) return;
      this.loadingOlder = true;
      void this.replay.loadOlderMonth().then((added) => {
        this.loadingOlder = false;
        if (!added || this.destroyed) return;
        this.moreOlder = true;
        this.onRangeChange();
      });
      return;
    }
    this.loadingOlder = true;
    const page = this.replay.candlesBefore(this.tf, this.fromTime, 1500);
    const older = page.candles;
    this.moreOlder = page.more;
    this.fromTime = page.fromTime;
    if (older.length) {
      this.setAll([...older, ...this.book.candles]);
      this.chart.timeScale().setVisibleLogicalRange({ from: range.from + older.length, to: range.to + older.length });
    }
    this.loadingOlder = false;
  };

  scrollToLatest() {
    this.chart.timeScale().scrollToRealTime();
  }



  // ---- legend (TradingView's top-left OHLC line) ---------------------------------------

  private crosshairActive = false;

  private onCrosshair = (p: MouseEventParams) => {
    this.crosshairActive = p.time !== undefined;
    const i = p.time !== undefined ? this.indexByChartTime.get(p.time as number) : undefined;
    this.emitLegend(i ?? null);
  };

  private emitLegend(index: number | null) {
    const n = this.book.candles.length;
    if (!n) return this.onLegend(null);
    const i = index ?? n - 1;
    const c = this.book.candles[i];
    const prevClose = i > 0 ? this.book.candles[i - 1].close : c.open;
    const studies: StudyLegendRow[] = this.studies.map((s) => ({
      uid: s.cfg.uid,
      title: studyTitle(s.cfg),
      pane: s.pane,
      hidden: Boolean(s.cfg.hidden),
      values: s.def.outputs
        .map((o) => {
          const v = s.values[o.key]?.[i];
          if (v === null || v === undefined || !Number.isFinite(v)) return null;
          const text = s.def.pane === 'volume' || s.def.id === 'obv' ? fmtBig(v) : s.def.pane === 'own' ? v.toFixed(2) : this.fmt(v);
          return { color: s.cfg.colors[o.key] ?? o.color, text };
        })
        .filter((x): x is { color: string; text: string } => x !== null),
    }));
    const root = this.chart.chartElement().getBoundingClientRect().top;
    const paneTops = this.chart.panes().map((p) => {
      const el = p.getHTMLElement();
      return el ? el.getBoundingClientRect().top - root : 0;
    });
    this.onLegend({
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      change: c.close - prevClose,
      changePct: prevClose ? ((c.close - prevClose) / prevClose) * 100 : 0,
      studies,
      paneTops,
    });
  }

  formatPrice(p: number) {
    return this.fmt(p);
  }

  priceY(price: number): number | null {
    return this.candles.priceToCoordinate(price);
  }

  // ---- coordinates ---------------------------------------------------------------------

  /** Data point -> pixel inside the price pane (CSS px), or null if not placeable yet. */
  toPx(time: number, price: number): Px | null {
    const x = this.xOfLogical(this.timeMap.toLogical(time));
    const y = this.candles.priceToCoordinate(price);
    return x === null || y === null ? null : { x, y };
  }

  private fromPx(p: Px, snapToBar = true): { time: number; price: number; logical: number } | null {
    const logical = this.chart.timeScale().coordinateToLogical(p.x);
    const price = this.candles.coordinateToPrice(p.y);
    if (logical === null || price === null) return null;
    const l = snapToBar ? Math.round(logical) : logical;
    // Prices snap to the instrument's tick, so a position tool's entry equals its order price.
    const tick = this.replay.spec?.tickSize;
    let snapped = tick && snapToBar ? Math.round(price / tick) * tick : price;
    // Magnet: snap to the nearest open/high/low/close of the bar under the cursor (within 30px).
    if (snapToBar && this.store.magnet) {
      const c = this.book.candles[Math.round(l)];
      if (c) {
        let best = snapped;
        let bestPx = 30;
        for (const v of [c.open, c.high, c.low, c.close]) {
          const y = this.candles.priceToCoordinate(v);
          if (y !== null && Math.abs(y - p.y) < bestPx) {
            bestPx = Math.abs(y - p.y);
            best = v;
          }
        }
        snapped = best;
      }
    }
    return { time: this.timeMap.toTime(l), price: snapped, logical: l };
  }

  paneSize() {
    return this.chart.paneSize(0);
  }

  /** PNG of the chart as shown (candles, indicators, drawings, trade lines), for the journal. */
  screenshot(): Promise<Blob | null> {
    const canvas = this.chart.takeScreenshot();
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  }

  private localPx(e: MouseEvent): Px {
    const r = this.chart.chartElement().getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private inPane(p: Px) {
    const s = this.paneSize();
    return p.x >= 0 && p.y >= 0 && p.x <= s.width && p.y <= s.height;
  }

  geometryOf(d: Drawing): Geometry | null {
    const px: Px[] = [];
    for (const pt of d.points) {
      const q = this.toPx(pt.time, pt.price);
      if (!q) return null;
      px.push(q);
    }
    const s = this.paneSize();
    return geometry(d, px, s.width, s.height, this.fmt, {
      qty: this.cb.positionToolDefaults().qty,
      pointValue: this.replay.spec?.pointValue ?? 1,
      tickSize: this.replay.spec?.tickSize,
      candles: (t0, t1) => this.candlesBetween(t0, t1),
      toPx: (t, p) => this.toPx(t, p),
      bars: (t0, t1) => this.timeMap.toLogical(t1) - this.timeMap.toLogical(t0),
      tfLabel: this.tf,
      tfMs: TF_MS[this.tf],
    });
  }

  /** The chart's candles with t0 <= timestamp <= t1 (data-driven tools). */
  private candlesBetween(t0: number, t1: number) {
    const c = this.book.candles;
    let lo = 0;
    let hi = c.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (c[mid].timestamp < t0) lo = mid + 1;
      else hi = mid;
    }
    const out = [];
    for (let i = lo; i < c.length && c[i].timestamp <= t1; i++) out.push(c[i]);
    return out;
  }

  /** Trade lines with any line being dragged shown at its drag price. */
  tradeLines(): TradeLine[] {
    const lines = this.cb.getTradeLines();
    const d = this.drag;
    if (d?.kind !== 'trade') return lines;
    return lines.map((l) => (l.key === d.line.key ? { ...l, price: d.price } : l));
  }

  /** Redraw after the account changed (fills, new orders). */
  refreshTrading() {
    this.drawingsPrim.requestUpdate();
  }

  private hitTradeLine(p: Px, includeFixed = false): TradeLine | null {
    if (p.x > this.paneSize().width) return null;
    for (const l of this.cb.getTradeLines()) {
      if (!l.draggable && !includeFixed) continue;
      const y = this.candles.priceToCoordinate(l.price);
      if (y !== null && Math.abs(y - p.y) <= 5) return l;
    }
    return null;
  }

  // ---- drawing tools -------------------------------------------------------------------

  get drawings() {
    return this.store.drawings;
  }

  get drawingsHidden() {
    return this.store.hidden;
  }

  get selectedId() {
    return this.store.selectedId;
  }

  /** Abandon a drawing in progress in this chart. Returns true if there was one. */
  cancelDraftIfAny(): boolean {
    if (!this.draft) return false;
    if (this.draft.mode === 'multi' && this.draft.fixed >= 2) {
      // Esc ends a path/polyline: keep the placed points, drop the rubber-band point.
      this.draft.drawing.points = this.draft.drawing.points.slice(0, this.draft.fixed);
      this.finishDraft();
      return true;
    }
    this.cancelDraft();
    return true;
  }

  get draftDrawing() {
    return this.draft?.drawing ?? null;
  }

  get hovered() {
    return this.hoverId;
  }

  private select(id: string | null) {
    this.store.select(id);
  }

  private cancelDraft() {
    if (!this.draft) return;
    this.draft = null;
    this.stopWindowDrag();
    this.drawingsPrim.requestUpdate();
  }

  private hitDrawing(p: Px): { d: Drawing; hit: NonNullable<ReturnType<typeof hitTest>> } | null {
    if (this.store.locked || this.store.hidden) return null;
    // Topmost first; the selected drawing wins ties so its handles stay grabbable.
    const order = [...this.drawings].reverse().sort((a, b) => Number(b.id === this.selectedId) - Number(a.id === this.selectedId));
    for (const d of order) {
      const g = this.geometryOf(d);
      if (!g) continue;
      const hit = hitTest(g, p);
      if (hit) return { d, hit };
    }
    return null;
  }

  /**
   * Mouse cursor for a point on a drawing, TradingView-style: move cursor on a body, resize
   * cursors on a position tool's stop/target (up-down) and right edge (left-right), a hand on
   * an ordinary point handle.
   */
  private cursorFor(d: Drawing, hit: NonNullable<ReturnType<typeof hitTest>>): string {
    if (hit.kind === 'body') return 'move';
    if (d.type === 'long' || d.type === 'short') {
      if (hit.index === 1 || hit.index === 2) return 'ns-resize';
      if (hit.index === 3) return 'ew-resize';
      return 'move'; // entry handle moves the entry in time and price
    }
    return 'pointer';
  }

  /** Cursor over the chart (null = the chart's own crosshair). */
  private setCursor(c: string | null) {
    this.el.style.setProperty('--draw-cursor', c ?? 'crosshair');
    this.el.classList.toggle('drawing-hover', c !== null);
  }

  /** While dragging, keep the cursor even if the mouse leaves the chart. */
  private setDragCursor(c: string | null) {
    document.documentElement.style.cursor = c ?? '';
    if (c) this.setCursor(c);
  }

  private block(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  private onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const p = this.localPx(e);
    if (!this.inPane(p)) return;

    const tool = this.store.tool;
    if (tool) {
      this.block(e); // the chart must not pan while a tool is selected
      const pt = this.fromPx(p);
      if (!pt) return;
      const mode = TOOL_BY_TYPE.get(tool)?.points;
      if (!this.draft) {
        const n = typeof mode === 'number' ? TOOL_POINTS[tool] : mode === 'multi' ? 2 : 1;
        const drawing: Drawing = {
          id: newId(),
          type: tool,
          points: Array.from({ length: n }, () => ({ time: pt.time, price: pt.price })),
          color: DEFAULT_COLOR,
          // The user's saved default style for this tool, if any.
          ...this.store.defaultStyles[tool],
        };
        this.draft = { drawing, fixed: 1, downAt: p, dragged: false, mode: mode === 'free' ? 'free' : mode === 'multi' ? 'multi' : 'fixed', lastAdded: p };
      } else if (this.draft.mode === 'multi') {
        const d = this.draft;
        const last = d.drawing.points[d.fixed - 1];
        const lastPx = this.toPx(last.time, last.price);
        // Double-click (or clicking the last point again) ends the path.
        if (e.detail >= 2 || (lastPx && Math.hypot(lastPx.x - p.x, lastPx.y - p.y) < 6)) {
          d.drawing.points = d.drawing.points.slice(0, d.fixed);
          if (d.drawing.points.length >= 2) this.finishDraft();
          else this.cancelDraft();
          return;
        }
        d.drawing.points[d.fixed] = { time: pt.time, price: pt.price };
        d.fixed++;
        d.drawing.points.push({ time: pt.time, price: pt.price });
        d.downAt = p;
        d.dragged = false;
      } else {
        // Click-click mode: this press places the next point.
        this.draft.drawing.points[this.draft.fixed] = { time: pt.time, price: pt.price };
        this.draft.fixed++;
        this.draft.downAt = p;
        this.draft.dragged = false;
      }
      this.startWindowDrag();
      this.drawingsPrim.requestUpdate();
      return;
    }

    // Priority: a drawing's handle (small, precise) > a trade line > a drawing's body.
    const found = this.hitDrawing(p);
    const line = found?.hit.kind === 'handle' ? null : this.hitTradeLine(p);
    if (line) {
      this.block(e);
      this.drag = { kind: 'trade', line, price: line.price };
      this.setDragCursor('ns-resize');
      this.startWindowDrag();
      return;
    }

    if (!found) {
      this.select(null);
      return; // let the chart pan
    }
    this.block(e);
    this.select(found.d.id);
    this.setDragCursor(this.cursorFor(found.d, found.hit));
    if (found.hit.kind === 'handle') {
      this.drag = { kind: 'handle', id: found.d.id, index: found.hit.index };
    } else {
      const at = this.fromPx(p, false);
      if (!at) return;
      this.drag = {
        kind: 'move',
        id: found.d.id,
        start: { logical: at.logical, price: at.price },
        orig: { ...found.d, points: found.d.points.map((q) => ({ ...q })) },
      };
    }
    this.startWindowDrag();
  };

  private startWindowDrag() {
    window.addEventListener('mousemove', this.onDragMove, true);
    window.addEventListener('mouseup', this.onDragUp, true);
  }

  private stopWindowDrag() {
    window.removeEventListener('mousemove', this.onDragMove, true);
    window.removeEventListener('mouseup', this.onDragUp, true);
  }

  /** Rubber-banding while placing points (works without a held button too, see onHoverMove). */
  private updateDraftTo(p: Px) {
    if (!this.draft) return;
    const pt = this.fromPx(p, this.draft.mode !== 'free');
    if (!pt) return;
    const pts = this.draft.drawing.points;
    if (this.draft.mode === 'free') {
      // Freehand: add a point every few pixels while the button is down.
      const la = this.draft.lastAdded;
      if (!la || Math.hypot(la.x - p.x, la.y - p.y) >= 3) {
        pts.push({ time: pt.time, price: pt.price });
        this.draft.lastAdded = p;
      }
      this.drawingsPrim.requestUpdate();
      return;
    }
    for (let i = this.draft.fixed; i < pts.length; i++) pts[i] = { time: pt.time, price: pt.price };
    if (pts.length === 1) pts[0] = { time: pt.time, price: pt.price }; // one-point tools follow a drag
    this.drawingsPrim.requestUpdate();
  }

  private onDragMove = (e: MouseEvent) => {
    const p = this.localPx(e);
    if (this.draft) {
      if (Math.hypot(p.x - this.draft.downAt.x, p.y - this.draft.downAt.y) > 3) this.draft.dragged = true;
      this.updateDraftTo(p);
      return;
    }
    if (!this.drag) return;
    if (this.drag.kind === 'trade') {
      const price = this.candles.coordinateToPrice(p.y);
      const tick = this.replay.spec?.tickSize ?? 0.25;
      if (price !== null) this.drag.price = Math.round(price / tick) * tick;
      this.drawingsPrim.requestUpdate();
      return;
    }
    const dragId = this.drag.id;
    const d = this.drawings.find((x) => x.id === dragId);
    if (!d) return;
    if (this.drag.kind === 'handle') {
      const pt = this.fromPx(p);
      if (pt) applyHandle(d, this.drag.index, pt);
      this.store.redraw();
    } else {
      const at = this.fromPx(p, false);
      if (!at) return;
      const dl = Math.round(at.logical - this.drag.start.logical);
      const tick = this.replay.spec?.tickSize ?? 0;
      const rawDp = at.price - this.drag.start.price;
      const dp = tick ? Math.round(rawDp / tick) * tick : rawDp; // moves keep prices on the tick grid
      d.points = this.drag.orig.points.map((q) => ({
        time: this.timeMap.toTime(this.timeMap.toLogical(q.time) + dl),
        price: q.price + dp,
      }));
      this.store.redraw();
    }
  };

  private onDragUp = (e: MouseEvent) => {
    const p = this.localPx(e);
    if (this.draft) {
      const draft = this.draft;
      const n = draft.drawing.points.length;
      if (draft.mode === 'free') {
        if (n >= 2) this.finishDraft();
        else this.cancelDraft();
        this.suppressClick = true;
        return;
      }
      if (draft.mode === 'multi') {
        // A drag while placing a path places the point where the button was released.
        if (draft.dragged) {
          this.updateDraftTo(p);
          draft.drawing.points[draft.fixed] = { ...draft.drawing.points[draft.fixed] };
        }
        this.suppressClick = true;
        return;
      }
      if (n === 1) {
        this.finishDraft();
      } else if (draft.dragged) {
        // Press-and-drag placed the next point where the button was released.
        this.updateDraftTo(p);
        draft.fixed++;
        if (draft.fixed >= n) this.finishDraft();
      } else if (draft.fixed >= n) {
        this.finishDraft();
      }
      // else: a plain click placed a point; keep rubber-banding until the next click.
      this.suppressClick = true;
      if (!this.draft) this.stopWindowDrag();
      return;
    }
    if (this.drag) {
      const drag = this.drag;
      this.drag = null;
      this.stopWindowDrag();
      this.setDragCursor(null);
      this.onHoverMove(e);
      this.suppressClick = true;
      if (drag.kind === 'trade') {
        if (drag.price !== drag.line.price) this.cb.onTradeLineMoved(drag.line, drag.price);
        this.drawingsPrim.requestUpdate();
      } else this.store.changed();
    }
  };

  private finishDraft() {
    this.finishedAt = performance.now();
    let d = this.draft!.drawing;
    this.draft = null;
    if (d.type === 'long' || d.type === 'short') {
      const def = this.cb.positionToolDefaults();
      const end = this.timeMap.toTime(this.timeMap.toLogical(d.points[0].time) + 30);
      d = expandPositionTool(d, def.stopDistance, def.rr, end);
    }
    this.stopWindowDrag();
    if (TOOL_BY_TYPE.get(d.type)?.text) {
      const text = window.prompt('Text', TOOL_BY_TYPE.get(d.type)?.label ?? 'Text');
      if (!text) {
        this.drawingsPrim.requestUpdate();
        if (!this.store.stay) this.store.setTool(null);
        return;
      }
      d.text = text;
    }
    // Like TradingView: back to the cursor after one drawing, unless "stay in drawing mode".
    if (!this.store.stay) this.store.setTool(null);
    this.store.add(d);
    if (!this.store.stay) this.store.select(d.id);
  }

  private onHoverMove = (e: MouseEvent) => {
    const p = this.localPx(e);
    if (this.draft && !this.drag) {
      this.updateDraftTo(p);
      return;
    }
    if (this.store.tool || this.drag) return;
    const found = this.inPane(p) ? this.hitDrawing(p) : null;
    if (found?.hit.kind !== 'handle' && this.inPane(p) && this.hitTradeLine(p)) {
      this.setCursor('ns-resize');
      return;
    }
    const id = found?.d.id ?? null;
    this.setCursor(found ? this.cursorFor(found.d, found.hit) : null);
    if (id !== this.hoverId) {
      this.hoverId = id;
      this.drawingsPrim.requestUpdate();
    }
  };

  /** When the last drawing was finished (a double-click that ends a path must not open its settings). */
  private finishedAt = 0;

  /** Double-click a drawing: its Settings window, as on TradingView. */
  private onDoubleClick = (e: MouseEvent) => {
    if (this.draft || this.store.tool || performance.now() - this.finishedAt < 600) return;
    const p = this.localPx(e);
    if (!this.inPane(p)) return;
    const found = this.hitDrawing(p);
    if (!found) return;
    e.preventDefault();
    e.stopPropagation();
    this.select(found.d.id);
    this.cb.onDrawingSettings(found.d.id);
  };

  /** Right-click: a menu for the drawing or trade line under the mouse (handled by the app). */
  private onContextMenu = (e: MouseEvent) => {
    const p = this.localPx(e);
    if (!this.inPane(p)) return;
    e.preventDefault();
    if (this.draft || this.store.tool) {
      this.cancelDraft();
      this.store.setTool(null);
      return;
    }
    const found = this.hitDrawing(p);
    const line = found?.hit.kind === 'handle' ? null : this.hitTradeLine(p, true);
    if (line) {
      this.cb.onContextMenu({ line }, e.clientX, e.clientY);
    } else if (found) {
      this.select(found.d.id);
      this.cb.onContextMenu({ drawingId: found.d.id }, e.clientX, e.clientY);
    }
  };

  /** Swallow the click that ends a drawing gesture so the chart does not treat it as its own. */
  private onClickCapture = (e: MouseEvent) => {
    if (this.suppressClick) {
      this.suppressClick = false;
      e.stopPropagation();
    }
  };
}

// ---- the drawing primitive (paints drawings on the price pane) ---------------------------

class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private requestUpdateFn: (() => void) | null = null;
  private view: IPrimitivePaneView;
  private axisViews: ISeriesPrimitiveAxisView[] = [];

  constructor(private owner: ReplayChart) {
    const renderer: IPrimitivePaneRenderer = { draw: (target) => this.draw(target) };
    this.view = { renderer: () => renderer, zOrder: () => 'top' };
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.requestUpdateFn = param.requestUpdate;
  }

  detached() {
    this.requestUpdateFn = null;
  }

  requestUpdate() {
    this.requestUpdateFn?.();
  }

  paneViews() {
    return [this.view];
  }

  updateAllViews() {
    // Price-axis labels for horizontal lines, and for the points of the selected drawing.
    const views: ISeriesPrimitiveAxisView[] = [];
    const o = this.owner;
    const all = o.drawingsHidden ? [] : o.draftDrawing ? [...o.drawings, o.draftDrawing] : o.drawings;
    for (const d of all) {
      const pts = d.type === 'hline' || d.type === 'hray' || d.id === o.selectedId ? d.points : [];
      for (const pt of pts) {
        const px = o.toPx(pt.time, pt.price);
        if (!px) continue;
        views.push({
          coordinate: () => px.y,
          text: () => o.formatPrice(pt.price),
          textColor: () => '#ffffff',
          backColor: () => d.color ?? DEFAULT_COLOR,
        });
      }
    }
    for (const l of o.tradeLines()) {
      const y = o.priceY(l.price);
      if (y === null) continue;
      views.push({ coordinate: () => y, text: () => o.formatPrice(l.price), textColor: () => '#ffffff', backColor: () => l.color });
    }
    this.axisViews = views;
  }

  priceAxisViews() {
    return this.axisViews;
  }

  private draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const o = this.owner;
      // Session boxes (Trading Sessions indicator) sit underneath everything else.
      ctx.font = "11px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif";
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      const paneW = o.paneSize().width;
      const paneH = o.paneSize().height;
      for (const b of o.sessionBoxes) {
        if (b.vline) {
          // A day marker (contract roll): a dashed line across the pane with its label.
          const x = o.xOfLogical(o.logicalOf(b.t0) - 0.5);
          if (x === null || x < 0 || x > paneW) continue;
          ctx.save();
          ctx.strokeStyle = hexAlpha(b.color, 0.8);
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, paneH);
          ctx.stroke();
          ctx.restore();
          ctx.fillStyle = hexAlpha(b.color, 0.95);
          ctx.fillText(b.label, x + 4, 16);
          continue;
        }
        const xa = o.xOfLogical(o.logicalOf(b.t0) - 0.5);
        const xb = o.xOfLogical(o.logicalOf(b.t1) + 0.5);
        const ya = o.priceY(b.high);
        const yb = o.priceY(b.low);
        if (xa === null || xb === null || ya === null || yb === null) continue;
        if (xb < 0 || xa > paneW) continue; // off screen
        ctx.fillStyle = hexAlpha(b.color, b.alpha ?? 0.12);
        ctx.fillRect(xa, ya, xb - xa, yb - ya);
        ctx.strokeStyle = hexAlpha(b.color, b.alpha !== undefined ? Math.min(0.6, b.alpha * 3) : 0.6);
        ctx.lineWidth = 1;
        ctx.strokeRect(xa, ya, xb - xa, yb - ya);
        // Label only when the box's start is visible, so labels never pile up at the edge.
        if (xa >= 0 && xb - xa > 18) {
          ctx.fillStyle = hexAlpha(b.color, 0.95);
          ctx.fillText(b.label, xa + 3, ya - 2);
        }
      }
      // Imported signals: an arrow at the signal price (hollow = skipped by the strategy).
      for (const m of o.signalMarks) {
        const x = o.xOfLogical(o.logicalOf(m.t));
        const y = o.priceY(m.price);
        if (x === null || y === null || x < -10 || x > paneW + 10) continue;
        const up = m.side === 'long';
        const color = up ? '#2962ff' : '#f23645';
        const tip = up ? y + 2 : y - 2;
        const base = up ? tip + 9 : tip - 9;
        ctx.beginPath();
        ctx.moveTo(x, tip);
        ctx.lineTo(x - 6, base);
        ctx.lineTo(x + 6, base);
        ctx.closePath();
        if (m.hollow) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.fill();
        }
        if (m.text) {
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.textBaseline = up ? 'top' : 'bottom';
          ctx.fillText(m.text, x, up ? base + 2 : base - 2);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
        }
      }
      const list = o.drawingsHidden ? (o.draftDrawing ? [o.draftDrawing] : []) : o.draftDrawing ? [...o.drawings, o.draftDrawing] : o.drawings;
      for (const d of list) {
        const g = o.geometryOf(d);
        if (!g) continue;
        const emphasised = d.id === o.selectedId || d.id === o.hovered || d === o.draftDrawing;
        for (const f of g.fills) {
          ctx.beginPath();
          f.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          ctx.closePath();
          ctx.fillStyle = f.color;
          ctx.fill();
        }
        for (const s of g.segs) {
          ctx.beginPath();
          ctx.setLineDash(s.dash ?? []);
          ctx.strokeStyle = s.color;
          ctx.lineWidth = emphasised ? s.width + 0.5 : s.width;
          ctx.moveTo(s.a.x, s.a.y);
          ctx.lineTo(s.b.x, s.b.y);
          ctx.stroke();
          if (s.arrow) {
            const ang = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
            const len = 8 + s.width * 2;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(s.b.x, s.b.y);
            ctx.lineTo(s.b.x - len * Math.cos(ang - 0.45), s.b.y - len * Math.sin(ang - 0.45));
            ctx.lineTo(s.b.x - len * Math.cos(ang + 0.45), s.b.y - len * Math.sin(ang + 0.45));
            ctx.closePath();
            ctx.fillStyle = s.color;
            ctx.fill();
          }
        }
        ctx.setLineDash([]);
        ctx.font = "12px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif";
        ctx.textBaseline = 'middle';
        for (const l of g.labels) {
          ctx.textAlign = l.align;
          const size = l.size ?? 12;
          ctx.font = `${l.italic ? 'italic ' : ''}${l.bold ? 'bold ' : ''}${size}px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif`;
          if (l.boxed) {
            const w = ctx.measureText(l.text).width + 12;
            const h = size + 10;
            const left = l.align === 'center' ? l.x - w / 2 : l.align === 'right' ? l.x - w : l.x;
            ctx.fillStyle = l.color;
            ctx.beginPath();
            ctx.roundRect(left, l.y - h / 2, w, h, 4);
            ctx.fill();
            ctx.fillStyle = l.textColor ?? '#ffffff';
            ctx.textAlign = 'left';
            ctx.fillText(l.text, left + 6, l.y);
          } else {
            ctx.fillStyle = l.color;
            ctx.fillText(l.text, l.x, l.y);
          }
        }
        if (emphasised) {
          for (const h of g.handles) {
            ctx.beginPath();
            ctx.arc(h.x, h.y, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#131722';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = d.color ?? DEFAULT_COLOR;
            ctx.stroke();
          }
        }
      }
      // Trading lines: position, stop-loss, take-profit, working orders.
      const width = o.paneSize().width;
      ctx.font = "12px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif";
      ctx.textBaseline = 'middle';
      for (const l of o.tradeLines()) {
        const y = o.priceY(l.price);
        if (y === null) continue;
        ctx.beginPath();
        ctx.setLineDash(l.kind === 'position' ? [] : [6, 4]);
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 1;
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.setLineDash([]);
        const w = ctx.measureText(l.text).width + 14;
        const x = width - w - 70;
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.roundRect(x, y - 10, w, 20, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.fillText(l.text, x + 7, y);
      }
    });
  }
}

function hexAlpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function fmtBig(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return String(Math.round(v));
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Wed 01 Jul '26  09:30", reading the exchange-local wall time out of a shifted timestamp. */
/** Crosshair label on the time axis. Daily and weekly candles are dates, so they get no time. */
function fmtCrosshairTime(sec: number, dateOnly = false): string {
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${WEEKDAYS[d.getUTCDay()]} ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(2)}`;
  return dateOnly ? date : `${date}  ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
