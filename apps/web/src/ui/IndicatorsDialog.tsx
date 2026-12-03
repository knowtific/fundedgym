import { useEffect, useMemo, useRef, useState } from 'react';
import { StudyConfig, StudyDef, STUDIES, STUDY_BY_ID, ParamValue } from '../chart/studyDefs';
import { Icons } from './icons';
import { api, SignalFileInfo } from '../api';
import { invalidateSignals } from '../signals';

/** TradingView-style "Indicators" picker: search box and a categorised list. Click to add. */
export function IndicatorsDialog({ onAdd, onClose, chartLabel }: { onAdd: (id: string) => void; onClose: () => void; chartLabel: string }) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hit = (s: StudyDef) => !needle || `${s.name} ${s.short} ${s.description} ${s.category}`.toLowerCase().includes(needle);
    const map = new Map<string, StudyDef[]>();
    for (const s of STUDIES.filter(hit)) {
      if (!map.has(s.category)) map.set(s.category, []);
      map.get(s.category)!.push(s);
    }
    return [...map.entries()];
  }, [q]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal indicators-modal" role="dialog" aria-modal="true" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header className="modal-head plain">
          <h2>Indicators</h2>
          <button className="icon-btn" title="Close" onClick={onClose}>
            {Icons.close}
          </button>
        </header>
        <div className="search">
          <input ref={input} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="muted">Adds to {chartLabel}</span>
        </div>
        <div className="modal-body indicator-list">
          {groups.map(([cat, list]) => (
            <section key={cat}>
              <h3>{cat}</h3>
              {list.map((s) => (
                <button key={s.id} className="indicator-item" onClick={() => onAdd(s.id)} title={s.description}>
                  <span className="name">{s.name}</span>
                  <span className="desc">{s.description}</span>
                </button>
              ))}
            </section>
          ))}
          {!groups.length && <p className="empty">No indicator matches "{q}".</p>}
        </div>
      </div>
    </div>
  );
}

/** Inputs and colours of one indicator, like TradingView's settings dialog. */
export function StudySettings({ cfg, onSave, onClose }: { cfg: StudyConfig; onSave: (c: StudyConfig) => void; onClose: () => void }) {
  const def = STUDY_BY_ID.get(cfg.id)!;
  const [params, setParams] = useState<Record<string, ParamValue>>({ ...cfg.params });
  const [colors, setColors] = useState<Record<string, string>>({ ...cfg.colors });
  const save = () => onSave({ ...cfg, params, colors });
  const reset = () => {
    setParams(Object.fromEntries(def.params.map((p) => [p.key, p.default])));
    setColors(Object.fromEntries(def.outputs.map((o) => [o.key, o.color])));
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal settings-modal"
        role="dialog"
        aria-modal="true"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <header className="modal-head plain">
          <h2>{def.name}</h2>
          <button type="button" className="icon-btn" title="Close" onClick={onClose}>
            {Icons.close}
          </button>
        </header>
        <div className="modal-body form">
          {def.params.length > 0 && <h3>Inputs</h3>}
          {def.params.map((p) => (
            <label key={p.key} className="inline">
              <span>{p.label}</span>
              {p.kind === 'source' ? (
                <select value={String(params[p.key])} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })}>
                  {['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              ) : p.kind === 'color' ? (
                <input type="color" value={String(params[p.key])} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })} />
              ) : p.kind === 'time' ? (
                <input type="time" value={String(params[p.key])} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })} />
              ) : p.kind === 'signals' ? (
                <SignalsPicker value={String(params[p.key] ?? '')} onChange={(v) => setParams({ ...params, [p.key]: v })} />
              ) : p.kind === 'text' ? (
                <input value={String(params[p.key])} onChange={(e) => setParams({ ...params, [p.key]: e.target.value })} />
              ) : (
                <input
                  type="number"
                  value={String(params[p.key])}
                  min={p.min}
                  max={p.max}
                  step={p.step ?? (p.kind === 'int' ? 1 : 0.01)}
                  onChange={(e) => setParams({ ...params, [p.key]: p.kind === 'int' ? Math.round(Number(e.target.value)) : Number(e.target.value) })}
                />
              )}
            </label>
          ))}
          {def.outputs.length > 0 && <h3>Style</h3>}
          {def.outputs.map((o) => (
            <label key={o.key} className="inline">
              <span>{o.label}</span>
              <input type="color" value={colors[o.key] ?? o.color} onChange={(e) => setColors({ ...colors, [o.key]: e.target.value })} />
            </label>
          ))}
          <div className="modal-foot between">
            <button type="button" className="text-btn" onClick={reset}>
              Defaults
            </button>
            <span>
              <button type="button" className="text-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary">
                Ok
              </button>
            </span>
          </div>
        </div>
      </form>
    </div>
  );
}

/** Choose an imported signals file on the server, or upload a CSV as a new one. */
function SignalsPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [files, setFiles] = useState<SignalFileInfo[] | null>(null);
  const [msg, setMsg] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = () =>
    api
      .signalFiles()
      .then(setFiles)
      .catch((e: Error) => setMsg(e.message));
  useEffect(() => void load(), []);
  const upload = async (file: File) => {
    const name = file.name.replace(/[^w .()-]/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 76).replace(/(.csv)?$/i, '.csv');
    setMsg('Uploading…');
    try {
      const info = await api.saveSignals(name, await file.text());
      invalidateSignals(info.name);
      await load();
      onChange(info.name);
      setMsg(`${info.signals.toLocaleString()} signals`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <span className="signals-picker">
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Signals file">
        <option value="">{files === null ? 'Loading…' : files.length ? 'Choose a file' : 'No files yet: upload one'}</option>
        {files?.map((f) => (
          <option key={f.name} value={f.name}>
            {f.name} ({f.signals.toLocaleString()})
          </option>
        ))}
      </select>
      <button type="button" className="text-btn" onClick={() => input.current?.click()}>
        Upload CSV…
      </button>
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      {msg && <span className="muted small">{msg}</span>}
    </span>
  );
}
