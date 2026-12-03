import { ReactNode, useEffect, useRef, useState } from 'react';

/** Width of an element, kept current with a ResizeObserver (charts draw at real pixels). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Round numbers for an axis: about `count` ticks covering [lo, hi]. */
function ticks(lo: number, hi: number, count = 4): number[] {
  if (hi === lo) return [lo];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const short$ = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : a.toFixed(0);
  return `${v < 0 ? '−' : ''}$${s}`;
};

/** Axis dollars: compact when the tick step allows it, exact otherwise ($49,990, not "$50k" four times). */
function axis$(v: number, step: number) {
  if (Math.abs(step) >= 1000 || v === 0) return short$(v);
  return `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
}

export interface CurvePoint {
  /** X label (date) and tooltip lines. */
  label: string;
  equity: number;
  drawdown: number;
  tip: ReactNode;
}

const PAD_L = 62;
const PAD_R = 12;

/**
 * Closed-equity curve over trade number, with the drawdown below it on its own axis (two
 * charts sharing x, never two y-scales on one chart). Hover shows the trade.
 */
export function EquityChart({ points, start }: { points: CurvePoint[]; start: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H1 = 210;
  const H2 = 70;
  const GAP = 18;
  const all = [{ label: '', equity: start, drawdown: 0, tip: null }, ...points];
  const n = all.length;
  const plotW = Math.max(10, width - PAD_L - PAD_R);
  const x = (i: number) => PAD_L + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  let lo = Math.min(...all.map((p) => p.equity));
  let hi = Math.max(...all.map((p) => p.equity));
  if (hi - lo < 1) {
    lo -= 100;
    hi += 100;
  }
  const padY = (hi - lo) * 0.08;
  lo -= padY;
  hi += padY;
  const y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (H1 - 16);
  const ddMax = Math.max(1, ...all.map((p) => p.drawdown));
  const top2 = H1 + GAP;
  const y2 = (v: number) => top2 + (v / ddMax) * (H2 - 6);
  const line = all.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.equity).toFixed(1)}`).join('');
  const ddArea = `M${x(0)},${top2}` + all.map((p, i) => `L${x(i).toFixed(1)},${y2(p.drawdown).toFixed(1)}`).join('') + `L${x(n - 1)},${top2}Z`;
  const yTicks = ticks(lo, hi);
  const yStep = yTicks.length > 1 ? yTicks[1] - yTicks[0] : hi - lo;
  const xLabels = n > 1 ? [1, Math.round((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i && v > 0) : [];
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - PAD_L) / plotW) * (n - 1));
    setHover(i >= 1 && i < n ? i : null);
  };
  const h = hover !== null ? all[hover] : null;
  return (
    <div className="rchart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={H1 + GAP + H2 + 20} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Equity curve and drawdown">
          {yTicks.map((v) => (
            <g key={v}>
              <line className="grid" x1={PAD_L} x2={width - PAD_R} y1={y(v)} y2={y(v)} />
              <text className="axis" x={PAD_L - 6} y={y(v) + 4} textAnchor="end">
                {axis$(v, yStep)}
              </text>
            </g>
          ))}
          <line className="baseline" x1={PAD_L} x2={width - PAD_R} y1={y(start)} y2={y(start)} />
          <path className="eq-line" d={line} />
          <text className="axis" x={PAD_L - 6} y={top2 + 10} textAnchor="end">
            $0
          </text>
          <text className="axis" x={PAD_L - 6} y={top2 + H2 - 4} textAnchor="end">
            {short$(-ddMax)}
          </text>
          <line className="grid" x1={PAD_L} x2={width - PAD_R} y1={top2} y2={top2} />
          <path className="dd-area" d={ddArea} />
          <text className="axis label" x={PAD_L + 4} y={top2 + 12}>
            Drawdown
          </text>
          {xLabels.map((i) => (
            <text key={i} className="axis" x={x(i)} y={H1 + GAP + H2 + 14} textAnchor={i === n - 1 ? 'end' : i === 1 ? 'start' : 'middle'}>
              #{i} · {all[i].label}
            </text>
          ))}
          {h && hover !== null && (
            <g>
              <line className="cross" x1={x(hover)} x2={x(hover)} y1={4} y2={H1 + GAP + H2} />
              <circle className="eq-dot" cx={x(hover)} cy={y(h.equity)} r={4} />
            </g>
          )}
        </svg>
      )}
      {h && hover !== null && (
        <div className="rtip" style={{ left: Math.min(width - 190, Math.max(0, x(hover) + 10)), top: 10 }}>
          {h.tip}
        </div>
      )}
    </div>
  );
}

export interface BarItem {
  label: string;
  value: number;
  tip: ReactNode;
  /** Bars with no data are drawn as a faint stub (e.g. an R bucket with no trades). */
  empty?: boolean;
}

/** Vertical bars around a zero line: green above, red below. Hover shows the bucket. */
export function BarChart({ items, height = 160, format, labelEvery }: { items: BarItem[]; height?: number; format?: (v: number) => string; labelEvery?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = items.length;
  const plotW = Math.max(10, width - PAD_L - PAD_R);
  const slot = plotW / Math.max(1, n);
  const barW = Math.max(1, Math.min(36, slot - 2));
  let lo = Math.min(0, ...items.map((b) => b.value));
  let hi = Math.max(0, ...items.map((b) => b.value));
  if (hi === lo) hi = lo + 1;
  const pad = (hi - lo) * 0.06;
  if (lo < 0) lo -= pad;
  if (hi > 0) hi += pad;
  const top = 6;
  const plotH = height - top - 22;
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * plotH;
  const every = labelEvery ?? Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 46))));
  const hv = hover !== null ? items[hover] : null;
  const yt = ticks(lo, hi, 3);
  const fmt = format ?? ((v: number) => axis$(v, yt.length > 1 ? yt[1] - yt[0] : hi - lo));
  return (
    <div className="rchart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} onMouseLeave={() => setHover(null)} role="img">
          {yt.map((v) => (
            <g key={v}>
              <line className={v === 0 ? 'zero' : 'grid'} x1={PAD_L} x2={width - PAD_R} y1={y(v)} y2={y(v)} />
              <text className="axis" x={PAD_L - 6} y={y(v) + 4} textAnchor="end">
                {fmt(v)}
              </text>
            </g>
          ))}
          {items.map((b, i) => {
            const cx = PAD_L + slot * i + slot / 2;
            const y0 = y(0);
            const y1 = y(b.value);
            const h = Math.max(b.empty ? 0 : 1, Math.abs(y1 - y0));
            const up = b.value >= 0;
            const r = Math.min(4, barW / 2, h);
            // Rounded at the data end, square on the zero line.
            const d = up
              ? `M${cx - barW / 2},${y0}V${y0 - h + r}Q${cx - barW / 2},${y0 - h} ${cx - barW / 2 + r},${y0 - h}H${cx + barW / 2 - r}Q${cx + barW / 2},${y0 - h} ${cx + barW / 2},${y0 - h + r}V${y0}Z`
              : `M${cx - barW / 2},${y0}V${y0 + h - r}Q${cx - barW / 2},${y0 + h} ${cx - barW / 2 + r},${y0 + h}H${cx + barW / 2 - r}Q${cx + barW / 2},${y0 + h} ${cx + barW / 2},${y0 + h - r}V${y0}Z`;
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect className="hit" x={PAD_L + slot * i} y={0} width={slot} height={height - 18} />
                {!b.empty && <path className={`bar ${up ? 'up' : 'down'} ${hover === i ? 'on' : ''}`} d={d} />}
                {i % every === 0 && (
                  <text className="axis" x={cx} y={height - 6} textAnchor="middle">
                    {b.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hv && hover !== null && (
        <div className="rtip" style={{ left: Math.min(width - 190, Math.max(0, PAD_L + slot * hover + slot / 2 + 8)), top: 4 }}>
          {hv.tip}
        </div>
      )}
    </div>
  );
}
