import { useEffect, useRef, useState } from 'react';
import { localTime, localToUtcMs } from '@fundedgym/engine';
import { defaultLevels, Drawing, DrawingStyle, FibLevel, levelsOf, settingsFor, STYLE_KEYS, styleOf, TOOL_BY_TYPE } from '../chart/drawings';
import { Icons } from './icons';

type Tab = 'style' | 'text' | 'coords';

interface Props {
  drawing: Drawing;
  tz: string;
  fmt: (p: number) => string;
  /** Live preview while editing (not saved yet). */
  onPreview: (d: Drawing) => void;
  /** Ok: keep and save. */
  onCommit: (d: Drawing) => void;
  /** Cancel: put the original back. */
  onCancel: (original: Drawing) => void;
  /** The saved default style for this tool, if any. */
  savedDefault: DrawingStyle | undefined;
  onSaveDefault: (style: DrawingStyle) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** "2026-07-03T09:31" in the exchange timezone. */
function toLocalInput(ms: number, tz: string) {
  const lt = localTime(ms, tz);
  const k = lt.dateKey;
  return `${Math.floor(k / 10_000)}-${pad(Math.floor(k / 100) % 100)}-${pad(k % 100)}T${pad(Math.floor(lt.minuteOfDay / 60))}:${pad(lt.minuteOfDay % 60)}`;
}
function fromLocalInput(v: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  return localToUtcMs(Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]), Number(m[4]) * 60 + Number(m[5]), tz);
}

const POINT_NAMES: Partial<Record<string, string[]>> = { long: ['Entry', 'Stop', 'Target'], short: ['Entry', 'Stop', 'Target'], fib: ['Start (level 1)', 'End (level 0)'] };

/** A drawing's Settings window (double-click a drawing), as on TradingView: Style, Text, Coordinates. */
export function DrawingSettings({ drawing, tz, fmt, onPreview, onCommit, onCancel, savedDefault, onSaveDefault }: Props) {
  const original = useRef(structuredClone(drawing));
  const [d, setD] = useState<Drawing>(() => structuredClone(drawing));
  const has = settingsFor(drawing.type);
  const [tab, setTab] = useState<Tab>(has.text && !has.line ? 'text' : 'style');
  const [menu, setMenu] = useState(false);
  const label = TOOL_BY_TYPE.get(drawing.type)?.label ?? drawing.type;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => body.current?.querySelector<HTMLElement>('input, textarea, select')?.focus(), [tab]);

  const set = (patch: Partial<Drawing>) => {
    const next = { ...d, ...patch };
    setD(next);
    onPreview(next);
  };
  const levels = levelsOf(d);
  const setLevel = (i: number, patch: Partial<FibLevel>) => set({ levels: levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const cancel = () => onCancel(original.current);
  const toolDefaults = () => {
    const cleared: Partial<Drawing> = {};
    for (const k of STYLE_KEYS) (cleared as Record<string, unknown>)[k] = undefined;
    return cleared;
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        className="modal drawing-settings"
        role="dialog"
        aria-modal="true"
        aria-label={`${label} settings`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') cancel();
          const el = e.target as HTMLInputElement;
          if (e.key === 'Enter' && el.tagName === 'INPUT' && el.type !== 'checkbox') onCommit(d);
        }}
      >
        <header className="modal-head plain">
          <h2>{label}</h2>
          <button className="icon-btn" title="Close (keeps the changes)" onClick={() => onCommit(d)}>
            {Icons.close}
          </button>
        </header>
        <nav className="ds-tabs">
          {(
            [
              ['style', 'Style', has.line || has.levels || has.fill],
              ['text', 'Text', has.text],
              ['coords', 'Coordinates', true],
            ] as const
          )
            .filter(([, , show]) => show)
            .map(([t, name]) => (
              <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                {name}
              </button>
            ))}
        </nav>
        <div className="ds-body" ref={body}>
          {tab === 'style' && (
            <>
              {has.line && (
                <div className="ds-row">
                  <span>{has.levels ? 'Levels line' : 'Line'}</span>
                  {!has.levels && <input type="color" aria-label="Line colour" value={d.color ?? '#2962ff'} onChange={(e) => set({ color: e.target.value })} />}
                  <select aria-label="Line width" value={d.width ?? (has.levels ? 1 : 1.5)} onChange={(e) => set({ width: Number(e.target.value) })}>
                    {[1, 1.5, 2, 3, 4].map((w) => (
                      <option key={w} value={w}>
                        {w}px
                      </option>
                    ))}
                  </select>
                  <select aria-label="Line style" value={d.dash ?? 'solid'} onChange={(e) => set({ dash: e.target.value as Drawing['dash'] })}>
                    <option value="solid">───── solid</option>
                    <option value="dashed">- - - - dashed</option>
                    <option value="dotted">······ dotted</option>
                  </select>
                </div>
              )}
              {(has.extend || has.reverse || has.trend) && (
                <div className="ds-checks">
                  {has.trend && <Check label="Trend line" on={d.showTrend !== false} set={(v) => set({ showTrend: v })} />}
                  {has.extend && <Check label="Extend left" on={Boolean(d.extendLeft)} set={(v) => set({ extendLeft: v })} />}
                  {has.extend && <Check label="Extend right" on={Boolean(d.extendRight)} set={(v) => set({ extendRight: v })} />}
                  {has.reverse && <Check label="Reverse" on={Boolean(d.reverse)} set={(v) => set({ reverse: v })} />}
                </div>
              )}
              {has.levels && (
                <>
                  <div className="ds-sub">
                    <span>Levels</span>
                    <span>
                      <button
                        className="text-btn"
                        onClick={() => {
                          const top = Math.max(...levels.map((l) => l.value));
                          set({ levels: [...levels, { value: Math.round((top + 0.5) * 1000) / 1000, color: '#787b86', on: true }] });
                        }}
                      >
                        + Add level
                      </button>
                      <button className="text-btn" onClick={() => set({ levels: defaultLevels(d.type) })}>
                        Reset levels
                      </button>
                    </span>
                  </div>
                  <div className="ds-levels">
                    {levels.map((l, i) => (
                      <div key={i} className={`ds-level ${l.on ? '' : 'off'}`}>
                        <input type="checkbox" aria-label={`Show level ${l.value}`} checked={l.on} onChange={(e) => setLevel(i, { on: e.target.checked })} />
                        <input
                          className="num"
                          type="number"
                          step="0.001"
                          aria-label="Level value"
                          value={l.value}
                          onChange={(e) => Number.isFinite(e.target.valueAsNumber) && setLevel(i, { value: e.target.valueAsNumber })}
                        />
                        <input type="color" aria-label={`Colour of level ${l.value}`} value={l.color} onChange={(e) => setLevel(i, { color: e.target.value })} />
                        <button className="icon-btn" title="Remove level" onClick={() => set({ levels: levels.filter((_, j) => j !== i) })}>
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {has.labels && (
                <div className="ds-checks">
                  <Check label="Levels" on={d.showLabels !== false} set={(v) => set({ showLabels: v })} />
                  <Check label="Prices" on={d.showPrices !== false} set={(v) => set({ showPrices: v })} />
                  <label className="ds-inline">
                    Labels
                    <select value={d.labelsLeft === false ? 'right' : 'left'} onChange={(e) => set({ labelsLeft: e.target.value === 'left' })}>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>
              )}
              {has.fill && (
                <div className="ds-row">
                  <Check label="Background" on={d.fill !== false} set={(v) => set({ fill: v })} />
                  {!has.levels && <input type="color" aria-label="Background colour" value={d.fillColor ?? d.color ?? '#2962ff'} disabled={d.fill === false} onChange={(e) => set({ fillColor: e.target.value })} />}
                  <label className="ds-inline">
                    Opacity
                    <input
                      type="range"
                      min={0}
                      max={60}
                      aria-label="Background opacity"
                      disabled={d.fill === false}
                      value={Math.round((d.fillOpacity ?? (has.levels ? 0.08 : 0.15)) * 100)}
                      onChange={(e) => set({ fillOpacity: Number(e.target.value) / 100 })}
                    />
                    <span className="muted small">{Math.round((d.fillOpacity ?? (has.levels ? 0.08 : 0.15)) * 100)}%</span>
                  </label>
                </div>
              )}
            </>
          )}

          {tab === 'text' && (
            <>
              <textarea className="ds-text" rows={4} aria-label="Text" value={d.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
              <div className="ds-row">
                <span>Font</span>
                <input type="color" aria-label="Text colour" value={d.textColor ?? '#ffffff'} onChange={(e) => set({ textColor: e.target.value })} />
                <select aria-label="Font size" value={d.fontSize ?? 12} onChange={(e) => set({ fontSize: Number(e.target.value) })}>
                  {[10, 11, 12, 14, 16, 20, 24, 28, 32, 40].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button className={`ds-toggle ${d.bold ? 'on' : ''}`} title="Bold" aria-pressed={Boolean(d.bold)} onClick={() => set({ bold: !d.bold })}>
                  <b>B</b>
                </button>
                <button className={`ds-toggle ${d.italic ? 'on' : ''}`} title="Italic" aria-pressed={Boolean(d.italic)} onClick={() => set({ italic: !d.italic })}>
                  <i>I</i>
                </button>
                {has.line && <input type="color" aria-label="Box colour" title="Box colour" value={d.color ?? '#2962ff'} onChange={(e) => set({ color: e.target.value })} />}
              </div>
            </>
          )}

          {tab === 'coords' && (
            <div className="ds-coords">
              {d.points.map((p, i) => (
                <div key={i} className="ds-point">
                  <span>{POINT_NAMES[d.type]?.[i] ?? `Point ${i + 1}`}</span>
                  <label>
                    Price
                    <input
                      className="num"
                      type="number"
                      step="any"
                      aria-label={`Point ${i + 1} price`}
                      value={p.price}
                      onChange={(e) => Number.isFinite(e.target.valueAsNumber) && set({ points: d.points.map((q, j) => (j === i ? { ...q, price: e.target.valueAsNumber } : q)) })}
                    />
                    <span className="muted small">{fmt(p.price)}</span>
                  </label>
                  <label>
                    Time ({tz.split('/').pop()?.replace('_', ' ')})
                    <input
                      type="datetime-local"
                      aria-label={`Point ${i + 1} time`}
                      value={toLocalInput(p.time, tz)}
                      onChange={(e) => {
                        const t = fromLocalInput(e.target.value, tz);
                        if (t !== null) set({ points: d.points.map((q, j) => (j === i ? { ...q, time: t } : q)) });
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          )}
        </div>
        <footer className="ds-foot">
          <div className="pop-wrap">
            <button className="text-btn" onClick={() => setMenu((v) => !v)} aria-haspopup="menu">
              Template ▾
            </button>
            {menu && (
              <div className="popover ds-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                <button
                  role="menuitem"
                  onClick={() => {
                    onSaveDefault(styleOf(d));
                    setMenu(false);
                  }}
                >
                  Save as default for {label}
                </button>
                {savedDefault && (
                  <button role="menuitem" onClick={() => (set({ ...toolDefaults(), ...structuredClone(savedDefault) }), setMenu(false))}>
                    Apply my default
                  </button>
                )}
                <button role="menuitem" onClick={() => (set(toolDefaults()), setMenu(false))}>
                  Reset to the built-in style
                </button>
              </div>
            )}
          </div>
          <span className="grow" />
          <button className="text-btn" onClick={cancel}>
            Cancel
          </button>
          <button className="primary" onClick={() => onCommit(d)}>
            Ok
          </button>
        </footer>
      </div>
    </div>
  );
}

function Check({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="ds-check">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );
}
