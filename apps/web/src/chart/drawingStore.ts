/**
 * Drawings, the selected tool and the selected drawing, shared by every chart in a layout.
 *
 * Drawings live in time + price, so the same trend line is valid on the 1m and the 1h chart
 * (TradingView's "sync drawings to all charts"). Each chart subscribes and repaints when
 * anything here changes; a drag in one chart moves the drawing in all of them live.
 */
import type { Drawing, DrawingStyle, DrawingType } from './drawings';

export interface DrawingStoreCallbacks {
  onToolChange: (tool: DrawingType | null) => void;
  onSelectionChange: (id: string | null) => void;
  /** A finished change worth saving (not fired on every mouse move of a drag). */
  onDrawingsChange: () => void;
}

export class DrawingStore {
  drawings: Drawing[] = [];
  tool: DrawingType | null = null;
  selectedId: string | null = null;
  /** Snap points to the nearest open/high/low/close. */
  magnet = false;
  /** Keep the tool selected after a drawing is finished. */
  stay = false;
  /** Drawings cannot be selected or moved. */
  locked = false;
  /** Drawings are not shown. */
  hidden = false;
  /** Saved default style per tool type (Templates → "Save as default"). */
  defaultStyles: Record<string, DrawingStyle> = {};
  private subs = new Set<() => void>();

  constructor(private cb: DrawingStoreCallbacks) {}

  subscribe(fn: () => void) {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }

  /** Repaint every chart (e.g. live while dragging). */
  redraw() {
    this.subs.forEach((f) => f());
  }

  setTool(tool: DrawingType | null) {
    this.tool = tool;
    if (tool) this.selectedId = null;
    this.cb.onToolChange(tool);
    if (tool) this.cb.onSelectionChange(null);
    this.redraw();
  }

  select(id: string | null) {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.cb.onSelectionChange(id);
    this.redraw();
  }

  get(id: string | null) {
    return id ? this.drawings.find((d) => d.id === id) : undefined;
  }

  setAll(list: Drawing[]) {
    this.drawings = list.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) }));
    this.selectedId = null;
    this.cb.onSelectionChange(null);
    this.cb.onDrawingsChange();
    this.redraw();
  }

  add(d: Drawing) {
    this.drawings.push(d);
    this.cb.onDrawingsChange();
    this.redraw();
  }

  deleteSelected(): boolean {
    if (!this.selectedId) return false;
    this.drawings = this.drawings.filter((d) => d.id !== this.selectedId);
    this.select(null);
    this.cb.onDrawingsChange();
    this.redraw();
    return true;
  }

  removeAll() {
    this.drawings = [];
    this.select(null);
    this.cb.onDrawingsChange();
    this.redraw();
  }

  setFlags(f: Partial<Pick<DrawingStore, 'magnet' | 'stay' | 'locked' | 'hidden'>>) {
    Object.assign(this, f);
    if (f.locked || f.hidden) this.select(null);
    this.redraw();
  }

  /** Change the style of the selected drawing. */
  styleSelected(patch: Partial<Pick<Drawing, 'color' | 'width' | 'dash'>>) {
    const d = this.get(this.selectedId);
    if (!d) return;
    Object.assign(d, patch);
    this.changed();
  }

  /**
   * Replace a drawing's fields (the Settings window: live preview while editing, and the
   * snapshot back on Cancel). `save` = a finished change worth autosaving.
   */
  update(id: string, next: Drawing, save: boolean) {
    const i = this.drawings.findIndex((d) => d.id === id);
    if (i < 0) return;
    this.drawings[i] = { ...next, id };
    if (save) this.cb.onDrawingsChange();
    this.redraw();
  }

  /** A drag finished: save-worthy change. */
  changed() {
    this.cb.onDrawingsChange();
    this.redraw();
  }
}
