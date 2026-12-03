import { ReactNode, useEffect, useRef, useState } from 'react';
import type { Timeframe } from '@fundedgym/engine';
import type { ReplayController } from '../replay';
import type { DrawingStore } from '../chart/drawingStore';
import { ChartCallbacks, LegendData, ReplayChart } from '../chart/ReplayChart';
import type { StudyConfig } from '../chart/studyDefs';
import { Legend, StudyAction } from './Legend';

interface Props {
  index: number;
  area: string;
  tf: Timeframe;
  active: boolean;
  showActive: boolean;
  replay: ReplayController;
  store: DrawingStore;
  callbacks: ChartCallbacks;
  studies: StudyConfig[];
  onStudy: (cell: number, action: StudyAction, uid: string) => void;
  ready: boolean;
  symbol: string;
  exchange: string;
  fmt: (p: number) => string;
  onActivate: (index: number) => void;
  onChart: (index: number, chart: ReplayChart | null) => void;
  /** Extra legend content (the quick Buy/Sell row), only given to the active chart. */
  children?: ReactNode;
}

/** One chart of the layout: its own timeframe and legend, fed by the shared replay clock. */
export function ChartCell(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReplayChart | null>(null);
  const [legend, setLegend] = useState<LegendData | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const chart = new ReplayChart(el.current, p.replay, p.store, p.callbacks, p.tf, setLegend);
    chartRef.current = chart;
    chart.setStudies(p.studies);
    const off = p.replay.addFeed({ reset: () => chart.reset(), advance: () => chart.advance() });
    // A cell added mid-session (layout change) loads straight away.
    if (p.replay.snap.ready) chart.reset();
    p.onChart(p.index, chart);
    return () => {
      off();
      p.onChart(p.index, null);
      chart.destroy();
      chartRef.current = null;
    };
    // The chart lives as long as the cell; timeframe/indicator changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.replay, p.store]);

  useEffect(() => {
    if (p.replay.snap.ready) chartRef.current?.setTimeframe(p.tf);
    else if (chartRef.current) chartRef.current.tf = p.tf;
  }, [p.tf, p.replay]);

  useEffect(() => {
    chartRef.current?.setStudies(p.studies);
  }, [p.studies]);

  return (
    <div
      className={`chart-cell ${p.active && p.showActive ? 'active' : ''}`}
      style={{ gridArea: p.area }}
      onMouseDownCapture={() => p.onActivate(p.index)}
    >
      <div ref={el} className="chart" />
      {p.ready && (
        <Legend symbol={p.symbol} exchange={p.exchange} timeframe={p.tf} data={legend} fmt={p.fmt} onStudy={(a, uid) => p.onStudy(p.index, a, uid)}>
          {p.children}
        </Legend>
      )}
    </div>
  );
}
