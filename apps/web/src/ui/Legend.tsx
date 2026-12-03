import type { ReactNode } from 'react';
import type { LegendData, StudyLegendRow } from '../chart/ReplayChart';
import { THEME } from '../chart/ReplayChart';

export type StudyAction = 'toggle' | 'settings' | 'remove';

interface Props {
  symbol: string;
  exchange: string;
  timeframe: string;
  data: LegendData | null;
  fmt: (p: number) => string;
  onStudy: (action: StudyAction, uid: string) => void;
  /** Rendered under the symbol line (the quick Buy/Sell buttons). */
  children?: ReactNode;
}

const fmtVol = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : String(Math.round(v)));

function StudyRow({ row, onStudy }: { row: StudyLegendRow; onStudy: Props['onStudy'] }) {
  return (
    <div className={`legend-row study ${row.hidden ? 'hidden' : ''}`}>
      <span className="study-name">{row.title}</span>
      {!row.hidden &&
        row.values.map((v, i) => (
          <span key={i} style={{ color: v.color }}>
            {v.text}
          </span>
        ))}
      <span className="study-actions">
        <button title={row.hidden ? 'Show' : 'Hide'} onClick={() => onStudy('toggle', row.uid)}>
          {row.hidden ? '◌' : '◉'}
        </button>
        <button title="Settings" onClick={() => onStudy('settings', row.uid)}>
          ⚙
        </button>
        <button title="Remove" onClick={() => onStudy('remove', row.uid)}>
          ×
        </button>
      </span>
    </div>
  );
}

/**
 * TradingView's legends: the symbol line with O H L C and change at the top-left, price-pane
 * studies under it, and each own-pane study's line at the top of its pane. Hovering a study
 * line shows hide / settings / remove.
 */
export function Legend({ symbol, exchange, timeframe, data, fmt, onStudy, children }: Props) {
  const up = data ? data.close >= data.open : true;
  const color = up ? THEME.up : THEME.down;
  const sign = data && data.change >= 0 ? '+' : '';
  const priceRows = data?.studies.filter((s) => s.pane === 0) ?? [];
  const paneRows = data?.studies.filter((s) => s.pane > 0) ?? [];
  return (
    <>
      <div className="legend">
        <div className="legend-row">
          <span className="legend-symbol">{symbol}</span>
          <span className="legend-sep">·</span>
          <span className="legend-tf">{timeframe}</span>
          <span className="legend-sep">·</span>
          <span className="legend-ex">{exchange}</span>
          {data && (
            <span className="legend-ohlc" style={{ color }}>
              <span className="k">O</span>
              {fmt(data.open)}
              <span className="k">H</span>
              {fmt(data.high)}
              <span className="k">L</span>
              {fmt(data.low)}
              <span className="k">C</span>
              {fmt(data.close)}
              <span className="chg">
                {sign}
                {fmt(data.change)} ({sign}
                {data.changePct.toFixed(2)}%)
              </span>
              <span className="k">Vol</span>
              {fmtVol(data.volume)}
            </span>
          )}
        </div>
        {children}
        {priceRows.map((r) => (
          <StudyRow key={r.uid} row={r} onStudy={onStudy} />
        ))}
      </div>
      {paneRows.map((r) => (
        <div key={r.uid} className="legend pane-legend" style={{ top: (data?.paneTops[r.pane] ?? 0) + 4 }}>
          <StudyRow row={r} onStudy={onStudy} />
        </div>
      ))}
    </>
  );
}
