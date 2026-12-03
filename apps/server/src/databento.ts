/**
 * Fetch newer 1-minute bars from Databento with the user's own API key.
 *
 * Databento bills per request, so the flow is: save the key (kept in DATA_DIR/databento.json on
 * this server, never sent back to the browser), ask for the COST of a date range, and only
 * then download it. The download is a continuous front-month series (e.g. NQ.v.0, rolled by
 * volume) as CSV, streamed to a temporary file and imported like any other CSV.
 *
 * Every CME Group future in PRESETS (equity index, energy, metals, currencies, rates, grains,
 * livestock and crypto, minis and micros) is offered: they are all in Databento's GLBX.MDP3.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { decodeToRaw, PRESETS } from '@fundedgym/engine';
import { config, secret } from './config.js';
import { importCsv } from './importer.js';
import { listSymbols, readMonth } from './storage.js';

const BASE = 'https://hist.databento.com/v0';
const DATASET = 'GLBX.MDP3';
const KEY = /^db-[A-Za-z0-9]{20,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Fetch = typeof fetch;
let fetchImpl: Fetch = (...a) => fetch(...a);
/** Tests replace the network. */
export function setFetch(f: Fetch) {
  fetchImpl = f;
}

const keyFile = () => path.join(config.dataDir, 'databento.json');

/** A key set by whoever runs the server (DATABENTO_API_KEY or DATABENTO_API_KEY_FILE) wins over one saved in the app. */
function envKey(): string | null {
  const k = secret('DATABENTO_API_KEY');
  return k && KEY.test(k) ? k : null;
}

function readKey(): string | null {
  const fromEnv = envKey();
  if (fromEnv) return fromEnv;
  try {
    const k = (JSON.parse(fs.readFileSync(keyFile(), 'utf8')) as { key?: string }).key;
    return typeof k === 'string' && KEY.test(k) ? k : null;
  } catch {
    return null;
  }
}

export function saveKey(key: string) {
  if (envKey()) throw new Error('The key is set by the server (DATABENTO_API_KEY); change it there');
  const k = key.trim();
  if (!KEY.test(k)) throw new Error('That does not look like a Databento API key (db-…)');
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(`${keyFile()}.tmp`, JSON.stringify({ key: k }), { mode: 0o600 });
  fs.renameSync(`${keyFile()}.tmp`, keyFile());
}

export function removeKey(): boolean {
  if (!fs.existsSync(keyFile())) return false;
  fs.unlinkSync(keyFile());
  return true;
}

/** Databento's continuous front-month symbol for one of our symbols. */
export function continuousSymbol(symbol: string): string {
  const s = symbol.toUpperCase();
  if (!PRESETS[s]) throw new Error(`Databento download supports ${Object.keys(PRESETS).join(', ')}`);
  return `${s}.v.0`;
}

/** UTC ms of the last stored bar of a symbol, or null. */
export function lastStoredBar(symbol: string, stored = listSymbols()): number | null {
  const info = stored.find((s) => s.symbol === symbol.toUpperCase());
  const month = info?.months.at(-1);
  if (!month) return null;
  const chunk = readMonth(symbol, month);
  return chunk ? (decodeToRaw(chunk).at(-1)?.t ?? null) : null;
}

export function status() {
  const key = readKey();
  return {
    configured: Boolean(key),
    hint: key ? `…${key.slice(-4)}` : null,
    /** Set in the server's environment: it cannot be changed or forgotten from the app. */
    fromEnv: Boolean(envKey()),
    symbols: (() => {
      const stored = listSymbols();
      return Object.values(PRESETS).map((p) => ({
        symbol: p.symbol,
        name: p.name,
        group: p.group ?? null,
        databento: `${p.symbol}.v.0`,
        lastBar: lastStoredBar(p.symbol, stored),
      }));
    })(),
    job: job ? { ...job } : null,
  };
}

async function call(endpoint: string, params: Record<string, string>, method: 'GET' | 'POST' = 'GET'): Promise<Response> {
  const key = readKey();
  if (!key) throw new Error('Add your Databento API key first');
  const qs = new URLSearchParams(params).toString();
  const auth = 'Basic ' + Buffer.from(`${key}:`).toString('base64');
  const res =
    method === 'GET'
      ? await fetchImpl(`${BASE}/${endpoint}?${qs}`, { headers: { authorization: auth } })
      : await fetchImpl(`${BASE}/${endpoint}`, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/x-www-form-urlencoded' }, body: qs });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { detail?: unknown };
      if (j.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* not JSON */
    }
    throw new Error(`Databento: ${msg}`);
  }
  return res;
}

export interface RangeRequest {
  symbol: string;
  /** YYYY-MM-DD, inclusive. */
  start: string;
  /** YYYY-MM-DD, exclusive (Databento's end is exclusive). */
  end: string;
}

function params(r: RangeRequest) {
  if (!DATE.test(r.start) || !DATE.test(r.end) || r.start >= r.end) throw new Error('Pick a start date before the end date (YYYY-MM-DD)');
  return { dataset: DATASET, symbols: continuousSymbol(r.symbol), stype_in: 'continuous', schema: 'ohlcv-1m', start: r.start, end: r.end };
}

/** What Databento will charge for the range, in US dollars (no download, no charge). */
export async function estimate(r: RangeRequest): Promise<{ cost: number; symbol: string; start: string; end: string }> {
  const p = params(r);
  const res = await call('metadata.get_cost', p);
  const cost = Number(await res.json());
  if (!Number.isFinite(cost)) throw new Error('Databento returned no cost');
  return { cost, symbol: p.symbols, start: p.start, end: p.end };
}

export interface Job {
  symbol: string;
  start: string;
  end: string;
  state: 'downloading' | 'importing' | 'done' | 'failed';
  bytes: number;
  rows: number;
  months: number;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
  log: string[];
}

let job: Job | null = null;

/** Starts a download + import in the background. One at a time. */
export function startDownload(r: RangeRequest): Job {
  if (job && (job.state === 'downloading' || job.state === 'importing')) throw new Error('A download is already running');
  const p = params(r);
  const spec = PRESETS[r.symbol.toUpperCase()];
  job = { symbol: spec.symbol, start: p.start, end: p.end, state: 'downloading', bytes: 0, rows: 0, months: 0, error: null, startedAt: Date.now(), finishedAt: null, log: [] };
  const j = job;
  void (async () => {
    const tmp = path.join(config.dataDir, 'import-tmp', `databento-${j.startedAt}.csv`);
    try {
      fs.mkdirSync(path.dirname(tmp), { recursive: true });
      const res = await call('timeseries.get_range', { ...p, encoding: 'csv', compression: 'none', pretty_px: 'true', pretty_ts: 'false' }, 'POST');
      if (!res.body) throw new Error('Databento returned no data');
      const counter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          j.bytes += chunk.length;
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), counter, fs.createWriteStream(tmp));
      j.state = 'importing';
      const rep = await importCsv(tmp, spec, (line) => j.log.push(line.trim()));
      j.rows = rep.rows;
      j.months = rep.months;
      j.state = 'done';
    } catch (e) {
      j.state = 'failed';
      j.error = (e as Error).message;
    } finally {
      j.finishedAt = Date.now();
      fs.rmSync(tmp, { force: true });
    }
  })();
  return { ...j };
}
