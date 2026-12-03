import { useEffect, useRef, useState } from 'react';
import type { ClosedTrade } from '@fundedgym/engine';
import { api, JournalEntry } from '../api';
import { Icons } from './icons';

export const EMPTY_ENTRY: JournalEntry = { note: '', tags: [], rating: 0, shots: [], updatedAt: 0 };

const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Any image the browser can decode, re-encoded as PNG (the server stores PNG only). */
async function toPng(file: Blob): Promise<Blob> {
  if (file.type === 'image/png') return file;
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the image'))), 'image/png'));
}

interface Props {
  trade: ClosedTrade;
  /** "Trade 3 of 12". */
  number: number;
  entry: JournalEntry | undefined;
  /** Tags used anywhere in this session's journal, for suggestions. */
  knownTags: string[];
  tz: string;
  fmt: (p: number) => string;
  /** PNG of the chart as it is on screen now. */
  capture: () => Promise<Blob | null>;
  onSave: (e: JournalEntry) => void;
  onClose: () => void;
}

/** Notes, tags, a rating and screenshots for one closed trade. Saved with the session. */
export function JournalDialog({ trade: t, number, entry, knownTags, tz, fmt, capture, onSave, onClose }: Props) {
  const [e, setE] = useState<JournalEntry>(entry ?? EMPTY_ENTRY);
  const [tagText, setTagText] = useState('');
  const [busy, setBusy] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  useEffect(() => note.current?.focus(), []);
  const when = (ms: number) => new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

  const addTag = (raw: string) => {
    const tags = raw
      .split(/[,\s]+/)
      .map((x) => x.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);
    if (tags.length) setE((x) => ({ ...x, tags: [...new Set([...x.tags, ...tags])].slice(0, 20) }));
    setTagText('');
  };

  const addShot = async (blob: Blob | null) => {
    if (!blob) return setBusy('Nothing to capture');
    setBusy('Saving screenshot…');
    try {
      const { id } = await api.saveShot(await toPng(blob));
      setE((x) => ({ ...x, shots: [...x.shots, id] }));
      setBusy('');
    } catch (err) {
      setBusy((err as Error).message);
    }
  };

  const removeShot = (id: string) => {
    setE((x) => ({ ...x, shots: x.shots.filter((s) => s !== id) }));
    void api.deleteShot(id).catch(() => {});
  };

  const save = () => {
    const pending = tagText.trim();
    const tags = pending ? [...new Set([...e.tags, ...pending.split(/[,\s]+/).map((x) => x.replace(/^#/, '').toLowerCase()).filter(Boolean)])] : e.tags;
    onSave({ ...e, tags, updatedAt: Date.now() });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(ev) => ev.target === ev.currentTarget && save()}>
      <div className="modal journal-modal" role="dialog" aria-modal="true" aria-label="Trade journal" onKeyDown={(ev) => ev.key === 'Escape' && save()}>
        <header className="modal-head plain">
          <h2>
            Trade {number} · <span className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</span> {t.qty} ·{' '}
            <span className={t.pnl > 0 ? 'up' : t.pnl < 0 ? 'down' : ''}>{money(t.pnl)}</span>
            {t.r !== null && <span className="muted"> · {t.r.toFixed(2)}R</span>}
          </h2>
          <button className="icon-btn" title="Save and close" onClick={save}>
            {Icons.close}
          </button>
        </header>
        <div className="modal-body journal-body">
          <p className="muted">
            {when(t.entryTime)} at {fmt(t.entry)} → {when(t.exitTime)} at {fmt(t.exit)} · exit: {t.exitReason}
          </p>
          <label className="jfield">
            <span>Notes</span>
            <textarea ref={note} rows={5} value={e.note} placeholder="Why you took it, what you saw, what you would do differently" onChange={(ev) => setE({ ...e, note: ev.target.value })} />
          </label>
          <div className="jfield">
            <span>Rating</span>
            <span className="stars" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={e.rating === n} className={n <= e.rating ? 'on' : ''} title={`${n} of 5`} onClick={() => setE({ ...e, rating: e.rating === n ? 0 : n })}>
                  ★
                </button>
              ))}
            </span>
          </div>
          <div className="jfield">
            <span>Tags</span>
            <div className="tags">
              {e.tags.map((tag) => (
                <span key={tag} className="tag">
                  #{tag}
                  <button type="button" title="Remove tag" onClick={() => setE({ ...e, tags: e.tags.filter((x) => x !== tag) })}>
                    ×
                  </button>
                </span>
              ))}
              <input
                value={tagText}
                list="journal-tags"
                placeholder="a+ setup, fomo, early exit…"
                aria-label="Add tags"
                onChange={(ev) => setTagText(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ',') {
                    ev.preventDefault();
                    addTag(tagText);
                  }
                }}
                onBlur={() => tagText && addTag(tagText)}
              />
              <datalist id="journal-tags">
                {knownTags.filter((k) => !e.tags.includes(k)).map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="jfield">
            <span>Screenshots</span>
            <div className="shots">
              {e.shots.map((id) => (
                <figure key={id} className="shot">
                  <a href={api.shotUrl(id)} target="_blank" rel="noreferrer" title="Open full size">
                    <img src={api.shotUrl(id)} alt="Chart screenshot" />
                  </a>
                  <button type="button" className="shot-del" title="Delete screenshot" onClick={() => removeShot(id)}>
                    ×
                  </button>
                </figure>
              ))}
              <div className="shot-add">
                <button type="button" onClick={async () => addShot(await capture())}>
                  Add chart screenshot
                </button>
                <button type="button" className="text-btn" onClick={() => fileInput.current?.click()}>
                  Upload image…
                </button>
                <input ref={fileInput} type="file" accept="image/*" hidden onChange={(ev) => ev.target.files?.[0] && void addShot(ev.target.files[0])} />
                {busy && <span className="muted small">{busy}</span>}
              </div>
            </div>
          </div>
          <div className="modal-foot between">
            <button
              type="button"
              className="text-btn danger"
              disabled={!entry}
              onClick={() => {
                for (const id of e.shots) void api.deleteShot(id).catch(() => {});
                onSave({ ...EMPTY_ENTRY, updatedAt: Date.now() });
              }}
            >
              Clear entry
            </button>
            <button type="button" className="primary" onClick={save}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
