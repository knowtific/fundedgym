import { useEffect, useRef, useState } from 'react';
import { api, DatabentoStatus, IS_DEMO, SignalFileInfo, SymbolInfo } from '../api';
import { invalidateSignals } from '../signals';
import { Icons } from './icons';

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000);
/** Databento's symbols by market, in the server's order (Equity index, Energy, Metals…). */
function groupSymbols(list: DatabentoStatus['symbols']): Array<[string, DatabentoStatus['symbols']]> {
  const groups = new Map<string, DatabentoStatus['symbols']>();
  for (const s of list) {
    const g = s.group ?? 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(s);
  }
  return [...groups];
}
const mb = (b: number) => (b < 1e6 ? `${(b / 1e3).toFixed(0)} KB` : `${(b / 1e6).toFixed(1)} MB`);

interface Props {
  symbols: SymbolInfo[];
  /** New bars were imported: reload the symbol list. */
  onDataChanged: () => void;
  onClose: () => void;
}

/** Market data on the server, newer bars from Databento (the user's own key), and signal files. */
export function DataDialog({ symbols, onDataChanged, onClose }: Props) {
  const [db, setDb] = useState<DatabentoStatus | null>(null);
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  const [symbol, setSymbol] = useState('NQ');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState(iso(Date.now()));
  const [quote, setQuote] = useState<{ cost: number; for: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<SignalFileInfo[]>([]);
  const upload = useRef<HTMLInputElement>(null);
  const reqKey = `${symbol}|${start}|${end}`;

  const refresh = async () => {
    try {
      const s = await api.databento();
      setDb(s);
      return s;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    }
  };
  useEffect(() => {
    void refresh().then((s) => {
      const last = s?.symbols.find((x) => x.symbol === symbol)?.lastBar;
      setStart(last ? addDays(iso(last), 1) : addDays(iso(Date.now()), -91));
    });
    api.signalFiles().then(setFiles).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While a download runs, follow it.
  const running = db?.job && (db.job.state === 'downloading' || db.job.state === 'importing');
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(async () => {
      const s = await refresh();
      if (s?.job && (s.job.state === 'done' || s.job.state === 'failed')) {
        if (s.job.state === 'done') onDataChanged();
      }
    }, 1000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** One click: the last `days` days up to today, priced at once (nothing is bought until "Download"). */
  const quick = (days: number) =>
    act(async () => {
      const e = iso(Date.now());
      const s = addDays(e, -days);
      setStart(s);
      setEnd(e);
      setQuote(null);
      const q = await api.databentoEstimate({ symbol, start: s, end: e });
      setQuote({ cost: q.cost, for: `${symbol}|${s}|${e}` });
    });

  const chooseSymbol = (s: string) => {
    setSymbol(s);
    setQuote(null);
    const last = db?.symbols.find((x) => x.symbol === s)?.lastBar;
    if (last) setStart(addDays(iso(last), 1));
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal data-modal" role="dialog" aria-modal="true" aria-label="Data" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header className="modal-head plain">
          <h2>Data</h2>
          <button className="icon-btn" title="Close" onClick={onClose}>
            {Icons.close}
          </button>
        </header>
        <div className="modal-body data-body">
          <section>
            <h3>Bars on this server</h3>
            <table className="rtable">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Months</th>
                </tr>
              </thead>
              <tbody>
                {symbols.map((s) => (
                  <tr key={s.symbol}>
                    <td>
                      <b>{s.symbol}</b> <span className="muted">{s.name}</span>
                    </td>
                    <td>{s.months[0]}</td>
                    <td>{db?.symbols.find((x) => x.symbol === s.symbol)?.lastBar ? iso(db.symbols.find((x) => x.symbol === s.symbol)!.lastBar!) : s.months.at(-1)}</td>
                    <td>{s.months.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h3>Download bars from Databento</h3>
            <p className="small db-why">
              <b>Why bring your own data?</b> Exchange data licences do not allow FundedGym to ship or share real prices, so the DEMO symbol is made up. With your own{' '}
              <a href="https://databento.com" target="_blank" rel="noreferrer">
                Databento
              </a>{' '}
              key you pay once per download (no subscription), and the bars are yours: they stay on this server for good.
            </p>
            <p className="muted small">
              The key is kept on this server only (never sent back to the browser). The price is shown before anything is downloaded. Every CME Group future is offered, minis and
              micros: 1-minute bars of the continuous front-month contract (e.g. NQ.v.0), imported like a CSV.
            </p>
            {IS_DEMO ? (
              <p className="db-why small">
                Databento downloads need your own key, kept on your own FundedGym server, so they are not part of the online demo.{' '}
                <a href="https://knowtific.github.io/fundedgym/#install">Install FundedGym</a> (free) to use them.
              </p>
            ) : db?.configured ? (
              <div className="db-row">
                <span>
                  {db.fromEnv ? 'Key set by the server (DATABENTO_API_KEY)' : 'Key saved'} <span className="muted">({db.hint})</span>
                </span>
                {!db.fromEnv && (
                  <button className="text-btn danger" disabled={busy} onClick={() => act(async () => setDb(await api.databentoForget()))}>
                    Forget key
                  </button>
                )}
              </div>
            ) : (
              <form
                className="db-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(async () => {
                    setDb(await api.databentoKey(key));
                    setKey('');
                  });
                }}
              >
                <input type="password" autoComplete="off" placeholder="db-…" aria-label="Databento API key" value={key} onChange={(e) => setKey(e.target.value)} />
                <button type="submit" className="primary" disabled={busy || !key.trim()}>
                  Save key
                </button>
              </form>
            )}
            <div className="db-row db-quick">
              <span className="muted small">Quick:</span>
              {(
                [
                  ['Last 3 months', 91],
                  ['Last year', 365],
                  ['Last 3 years', 1096],
                ] as const
              ).map(([label, days]) => (
                <button key={label} disabled={!db?.configured || busy || Boolean(running)} onClick={() => quick(days)} title={`Price ${symbol} for the ${label.toLowerCase()}`}>
                  {label}
                </button>
              ))}
              {!db?.configured && <span className="muted small">Save your key first.</span>}
            </div>
            <div className="db-row">
              <label>
                <span>Symbol</span>
                <select value={symbol} onChange={(e) => chooseSymbol(e.target.value)}>
                  {groupSymbols(db?.symbols ?? [{ symbol: 'NQ', databento: 'NQ.v.0', lastBar: null }]).map(([group, list]) => (
                    <optgroup key={group} label={group}>
                      {list.map((s) => (
                        <option key={s.symbol} value={s.symbol}>
                          {s.symbol} · {s.name?.replace(/ futures$/, '') ?? s.databento}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>
                <span>From</span>
                <input type="date" value={start} onChange={(e) => (setStart(e.target.value), setQuote(null))} />
              </label>
              <label>
                <span>To (not included)</span>
                <input type="date" value={end} onChange={(e) => (setEnd(e.target.value), setQuote(null))} />
              </label>
            </div>
            <div className="db-row">
              <button
                disabled={!db?.configured || busy || Boolean(running) || !start || !end}
                onClick={() =>
                  act(async () => {
                    const q = await api.databentoEstimate({ symbol, start, end });
                    setQuote({ cost: q.cost, for: reqKey });
                  })
                }
              >
                Estimate cost
              </button>
              {quote && quote.for === reqKey && (
                <>
                  <span>
                    Databento will charge <b>${quote.cost.toFixed(2)}</b>
                  </span>
                  <button
                    className="primary"
                    disabled={busy || Boolean(running)}
                    onClick={() => {
                      if (!window.confirm(`Download ${symbol} 1-minute bars from ${start} to ${end}? Databento will charge your account $${quote.cost.toFixed(2)}.`)) return;
                      void act(async () => {
                        await api.databentoDownload({ symbol, start, end });
                        setQuote(null);
                        await refresh();
                      });
                    }}
                  >
                    Download and import
                  </button>
                </>
              )}
            </div>
            {db?.job && (
              <p className={`db-job ${db.job.state}`}>
                {db.job.symbol} {db.job.start} → {db.job.end}:{' '}
                {db.job.state === 'downloading'
                  ? `downloading… ${mb(db.job.bytes)}`
                  : db.job.state === 'importing'
                    ? `importing ${mb(db.job.bytes)}…`
                    : db.job.state === 'done'
                      ? `done: ${db.job.rows.toLocaleString()} bars in ${db.job.months} month${db.job.months === 1 ? '' : 's'}`
                      : `failed: ${db.job.error}`}
              </p>
            )}
          </section>

          <section>
            <h3>Signal files</h3>
            <p className="muted small">CSV files shown by the “Imported Signals” indicator: a time with a timezone and a side per row (a backtester’s trades file works as-is).</p>
            {files.length ? (
              <table className="rtable">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Signals</th>
                    <th>From</th>
                    <th>To</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.name}>
                      <td>{f.name}</td>
                      <td>{f.signals.toLocaleString()}</td>
                      <td>{f.from ? iso(f.from) : '—'}</td>
                      <td>{f.to ? iso(f.to) : '—'}</td>
                      <td>
                        <button
                          className="text-btn danger"
                          onClick={() => {
                            if (!window.confirm(`Delete ${f.name}?`)) return;
                            void act(async () => {
                              await api.deleteSignals(f.name);
                              invalidateSignals(f.name);
                              setFiles(await api.signalFiles());
                            });
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted small">None yet.</p>
            )}
            <button className="text-btn" onClick={() => upload.current?.click()}>
              Upload CSV…
            </button>
            <input
              ref={upload}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void act(async () => {
                  const name = file.name.replace(/[^\w .()-]/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 76).replace(/(\.csv)?$/i, '.csv');
                  const info = await api.saveSignals(name, await file.text());
                  invalidateSignals(info.name);
                  setFiles(await api.signalFiles());
                });
                e.target.value = '';
              }}
            />
          </section>
          {err && <p className="error">{err}</p>}
        </div>
      </div>
    </div>
  );
}
