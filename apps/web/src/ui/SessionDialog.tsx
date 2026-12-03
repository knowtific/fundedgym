import { useMemo, useState } from 'react';
import { TIMEFRAMES, Timeframe } from '@fundedgym/engine';
import { IS_DEMO, type SessionSummary, type SymbolInfo } from '../api';
import { Icons } from './icons';

export interface NewSessionInput {
  name: string;
  symbol: string;
  startDate: string;
  template: string;
  timeframe: Timeframe;
  account: { startingBalance: number; commissionPerSide: number; slippageTicks: number };
}

interface Props {
  mode: 'list' | 'new';
  sessions: SessionSummary[];
  symbols: SymbolInfo[];
  currentId: string | null;
  canClose: boolean;
  error: string;
  onMode: (m: 'list' | 'new') => void;
  onContinue: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: (input: NewSessionInput) => void;
  onClose: () => void;
}

function fmtClock(ms: number | null, tz = 'America/New_York') {
  if (ms === null) return 'not started';
  const d = new Date(ms);
  return (
    d.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' +
    d.toLocaleTimeString('en-US', { timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit' })
  );
}

function ago(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** Shown on open: continue a saved session, or start a new one. */
export function SessionDialog(p: Props) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && p.canClose && p.onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        <header className="modal-head">
          <div className="tabs">
            <button className={p.mode === 'list' ? 'active' : ''} onClick={() => p.onMode('list')} disabled={!p.sessions.length}>
              Sessions{p.sessions.length ? ` (${p.sessions.length})` : ''}
            </button>
            <button className={p.mode === 'new' ? 'active' : ''} onClick={() => p.onMode('new')}>
              New session
            </button>
          </div>
          {p.canClose && (
            <button className="icon-btn" title="Close" onClick={p.onClose}>
              {Icons.close}
            </button>
          )}
        </header>
        {p.error && <div className="modal-error">{p.error}</div>}
        {p.mode === 'list' ? <SessionList {...p} /> : <NewSession {...p} />}
      </div>
    </div>
  );
}

function SessionList({ sessions, symbols, currentId, onContinue, onDelete, onMode }: Props) {
  return (
    <div className="modal-body">
      <ul className="session-list">
        {sessions.map((s) => {
          const tz = symbols.find((x) => x.symbol === s.symbol)?.timezone;
          return (
            <li key={s.id} className={s.id === currentId ? 'current' : ''}>
              <button className="session-main" onClick={() => onContinue(s.id)} title="Continue this session">
                <span className="session-name">{s.name}</span>
                <span className="session-meta">
                  {s.symbol} · {s.timeframe} · at {fmtClock(s.clock, tz)} NY
                  {s.drawingCount ? ` · ${s.drawingCount} drawing${s.drawingCount > 1 ? 's' : ''}` : ''}
                  {s.tradeCount ? ` · ${s.tradeCount} order${s.tradeCount > 1 ? 's' : ''}` : ''}
                </span>
                <span className="session-when">saved {ago(s.updatedAt)}</span>
              </button>
              <button className="primary small" onClick={() => onContinue(s.id)}>
                {s.id === currentId ? 'Return' : 'Continue'}
              </button>
              <button
                className="icon-btn danger"
                title="Delete session"
                onClick={() => {
                  if (window.confirm(`Delete "${s.name}"? This cannot be undone.`)) onDelete(s.id);
                }}
              >
                {Icons.trash}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="modal-foot">
        <button className="primary" onClick={() => onMode('new')}>
          + New session
        </button>
      </div>
    </div>
  );
}

function NewSession({ symbols, onCreate }: Props) {
  const real = symbols.filter((s) => s.symbol !== 'DEMO');
  const first = real[0] ?? symbols[0];
  const [symbol, setSymbol] = useState(first?.symbol ?? '');
  const spec = symbols.find((s) => s.symbol === symbol);
  const defaultDate = useMemo(() => {
    const m = spec?.months[Math.max(0, (spec?.months.length ?? 1) - 2)];
    return m ? `${m}-01` : '';
  }, [spec]);
  const [date, setDate] = useState('');
  const [template, setTemplate] = useState(spec?.sessions[0]?.id ?? 'rth');
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('50000');
  const [commission, setCommission] = useState('2');
  const [slippage, setSlippage] = useState('1');
  const startDate = date || defaultDate;

  if (!symbols.length) {
    return (
      <div className="modal-body">
        <p>No market data yet. Import a CSV (see docs/data-format.md) and reload.</p>
      </div>
    );
  }

  return (
    <form
      className="modal-body form"
      onSubmit={(e) => {
        e.preventDefault();
        onCreate({
          name: name.trim() || `${symbol} from ${startDate}`,
          symbol,
          startDate,
          template,
          timeframe,
          account: {
            startingBalance: Number(balance) || 50_000,
            commissionPerSide: Number(commission) || 0,
            slippageTicks: Math.max(0, Math.round(Number(slippage) || 0)),
          },
        });
      }}
    >
      <label>
        Name
        <input value={name} placeholder={`${symbol} from ${startDate}`} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="row">
        <label>
          Symbol
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
            {symbols.map((s) => (
              <option key={s.symbol} value={s.symbol}>
                {s.symbol} · {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Start date
          <input
            type="date"
            value={startDate}
            min={spec ? `${spec.months[0]}-01` : undefined}
            max={spec ? `${spec.months.at(-1)}-28` : undefined}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      </div>
      <div className="row">
        <label>
          Start at
          <select value={template} onChange={(e) => setTemplate(e.target.value)}>
            {(spec?.sessions ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Timeframe
          <select value={timeframe} onChange={(e) => setTimeframe(e.target.value as Timeframe)}>
            {TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label>
          Starting balance ($)
          <input value={balance} onChange={(e) => setBalance(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Commission per side ($/contract)
          <input value={commission} onChange={(e) => setCommission(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Slippage (ticks, market/stop fills)
          <input value={slippage} onChange={(e) => setSlippage(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      {spec && (
        <p className="hint">
          Data available {spec.months[0]} → {spec.months.at(-1)}. Weekends and holidays move to the next trading day.
        </p>
      )}
      {symbol === 'DEMO' && (
        <p className="hint warn">
          {IS_DEMO
            ? 'DEMO uses made-up prices. This online demo saves nothing: install FundedGym to keep your sessions and use real prices.'
            : 'DEMO uses made-up prices. For real ones, open Data and download NQ with your Databento key.'}
        </p>
      )}
      <div className="modal-foot">
        <button type="submit" className="primary">
          Start replay
        </button>
      </div>
    </form>
  );
}
