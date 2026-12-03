import { useEffect, useRef, useState } from 'react';
import type { LayoutTemplate } from '../api';
import { layoutById } from './layouts';

interface Props {
  layouts: LayoutTemplate[];
  /** Describe the current layout, e.g. "2 charts · 1m, 5m · 6 indicators". */
  current: string;
  onSave: (name: string) => void;
  onApply: (t: LayoutTemplate) => void;
  onDelete: (id: string) => void;
}

/** Top-bar "Templates": save the current chart layout (grid, timeframes, indicators) and reuse it. */
export function TemplatesMenu({ layouts, current, onSave, onApply, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const save = () => {
    if (!name.trim()) return;
    onSave(name.trim());
    setName('');
  };
  return (
    <div className="pop-wrap" ref={wrap}>
      <button className={`tb with-icon ${open ? 'active' : ''}`} title="Layout templates: save the charts, timeframes and indicators and reuse them" onClick={() => setOpen((v) => !v)}>
        Templates
      </button>
      {open && (
        <div className="popover templates-pop">
          <div className="tp-title">Save the current layout</div>
          <div className="muted small">{current}</div>
          <form
            className="tp-save"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input value={name} placeholder="Template name, e.g. NY open" aria-label="Template name" maxLength={60} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="primary" disabled={!name.trim()}>
              Save
            </button>
          </form>
          <div className="tp-title">Saved templates</div>
          {layouts.length ? (
            <ul className="tp-list">
              {layouts.map((t) => (
                <li key={t.id}>
                  <button
                    className="tp-apply"
                    title="Apply: replaces the charts' layout, timeframes and indicators (drawings and trades stay)"
                    onClick={() => {
                      onApply(t);
                      setOpen(false);
                    }}
                  >
                    <b>{t.name}</b>
                    <span className="muted small">
                      {layoutById(t.layout).cells} chart{layoutById(t.layout).cells > 1 ? 's' : ''} · {t.charts.slice(0, layoutById(t.layout).cells).join(', ')}
                    </span>
                  </button>
                  <button className="icon-btn" title={`Delete "${t.name}"`} onClick={() => onDelete(t.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">None yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
