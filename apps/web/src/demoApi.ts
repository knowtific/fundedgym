/**
 * The online demo's "server": the same API as api.ts, answered in this tab's memory.
 *
 * Built with VITE_DEMO=1 (scripts/site/build.mjs) and published at /fundedgym/app/. The DEMO bars
 * are generated here with the same generator and seed as a real install, so the demo is the real
 * app on the real DEMO year. Nothing is saved: sessions, prop accounts, journal, templates and
 * screenshots live until the tab is closed or reloaded. Databento is not available (it needs the
 * user's own key, kept on their own server).
 */
import {
  DEMO_RANGE,
  DEMO_SPEC,
  encodeMonth,
  generateSynthetic,
  monthKey,
  MonthChunk,
  parseSignalsCsv,
  PRESETS,
  PropPreset,
  RawBar,
  Signal,
} from '@fundedgym/engine';
import type { DatabentoJob, DatabentoStatus, SavedSession, SessionPatch, SessionSummary, SignalFileInfo, SymbolInfo, Templates } from './api';

export const NOT_IN_DEMO = 'Not available in the online demo: install FundedGym (free) to download real market data with your own Databento key.';

// ---- bars ---------------------------------------------------------------------------------------
let byMonth: Map<string, RawBar[]> | null = null;
const chunks = new Map<string, MonthChunk>();

/** The DEMO year, generated once (about a second), exactly as a fresh install does. */
function demoBars(): Map<string, RawBar[]> {
  if (byMonth) return byMonth;
  byMonth = new Map();
  for (const b of generateSynthetic({ ...DEMO_RANGE, tickSize: DEMO_SPEC.tickSize, timezone: DEMO_SPEC.timezone })) {
    const m = monthKey(b.t);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(b);
  }
  return byMonth;
}

// ---- sessions (the same defaults and editable fields as apps/server/src/sessions.ts) -----------
const EDITABLE = ['name', 'template', 'clock', 'timeframe', 'speed', 'indicators', 'drawings', 'events', 'layout', 'charts', 'stepTf', 'studies', 'accounts', 'journal'] as const;
const sessions = new Map<string, SavedSession>();
const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const clone = <T,>(v: T): T => structuredClone(v);
/** A random id. Not crypto.randomUUID(): browsers offer it only on HTTPS or localhost. */
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

function summary(s: SavedSession): SessionSummary {
  const { drawings, events, accounts, journal: _journal, ...rest } = s;
  return {
    ...rest,
    drawingCount: drawings?.length ?? 0,
    tradeCount: (events ?? []).filter((e) => (e as { kind?: string }).kind === 'order').length,
    accountCount: accounts?.length ?? 0,
  };
}

// ---- the rest of the user's files ---------------------------------------------------------------
let accountTypes: PropPreset[] = [];
let templates: Templates = { layouts: [], drawingStyles: {} };
const signalFiles = new Map<string, string>();
const shots = new Map<string, string>();

const ok = { ok: true };

export const demoApi = {
  symbols: async (): Promise<SymbolInfo[]> => [{ ...DEMO_SPEC, months: [...demoBars().keys()].sort() }],
  month: async (symbol: string, month: string): Promise<MonthChunk> => {
    if (symbol !== DEMO_SPEC.symbol) throw new Error(`${symbol}: not in the online demo`);
    if (!chunks.has(month)) {
      const bars = demoBars().get(month);
      if (!bars) throw new Error(`${month}: no DEMO data`);
      chunks.set(month, encodeMonth(symbol, month, DEMO_SPEC.tickSize, bars));
    }
    return chunks.get(month)!;
  },

  sessions: async (): Promise<SessionSummary[]> => [...sessions.values()].map(summary).sort((a, b) => b.updatedAt - a.updatedAt),
  session: async (id: string): Promise<SavedSession> => {
    const s = sessions.get(id);
    if (!s) throw new Error('Session not found');
    return clone(s);
  },
  createSession: async (input: Partial<SavedSession>): Promise<SavedSession> => {
    if (!input.symbol || !input.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new Error('symbol and startDate (YYYY-MM-DD) are required');
    const now = Date.now();
    const s: SavedSession = {
      id: uid(),
      name: String(input.name || `${input.symbol} ${input.startDate}`).slice(0, 80),
      symbol: input.symbol,
      template: input.template ?? 'rth',
      startDate: input.startDate,
      clock: null,
      timeframe: input.timeframe ?? '1m',
      speed: input.speed ?? 5,
      indicators: input.indicators ?? { EMA: true, VWAP: true, VOL: true },
      drawings: [],
      events: [],
      layout: input.layout ?? '1',
      charts: input.charts ?? [input.timeframe ?? '1m', '5m', '1h', 'D'],
      stepTf: input.stepTf ?? '1m',
      account: {
        startingBalance: num(input.account?.startingBalance, 50_000, 100, 100_000_000),
        commissionPerSide: num(input.account?.commissionPerSide, 2, 0, 1000),
        slippageTicks: num(input.account?.slippageTicks, 1, 0, 100),
      },
      createdAt: now,
      updatedAt: now,
    };
    sessions.set(s.id, s);
    return clone(s);
  },
  saveSession: async (id: string, patch: SessionPatch, _keepalive = false) => {
    const s = sessions.get(id);
    if (!s) throw new Error('Session not found');
    for (const k of EDITABLE) {
      if (patch[k] !== undefined) (s as unknown as Record<string, unknown>)[k] = clone(patch[k]);
    }
    s.name = String(s.name).slice(0, 80);
    s.updatedAt = Date.now();
    return ok;
  },
  deleteSession: async (id: string) => {
    sessions.delete(id);
    return ok;
  },

  accountTypes: async () => clone(accountTypes),
  saveAccountTypes: async (list: PropPreset[]) => (accountTypes = clone(list)),

  signalFiles: async (): Promise<SignalFileInfo[]> =>
    [...signalFiles].map(([name, text]) => {
      const list = parseSignalsCsv(text).signals;
      return { name, signals: list.length, from: list[0]?.t ?? null, to: list.at(-1)?.t ?? null, bytes: text.length };
    }),
  signals: async (name: string): Promise<{ signals: Signal[]; skippedRows: number }> => {
    const text = signalFiles.get(name);
    if (text === undefined) throw new Error(`${name}: not found`);
    return parseSignalsCsv(text);
  },
  saveSignals: async (name: string, csv: string): Promise<SignalFileInfo> => {
    const { signals, skippedRows } = parseSignalsCsv(csv);
    if (!signals.length) throw new Error(`No signals found${skippedRows ? ` (${skippedRows} rows without a time with a timezone, or a side)` : ''}`);
    signalFiles.set(name, csv);
    return { name, signals: signals.length, from: signals[0].t, to: signals.at(-1)!.t, bytes: csv.length };
  },
  deleteSignals: async (name: string) => {
    signalFiles.delete(name);
    return ok;
  },

  saveShot: async (png: Blob) => {
    const id = uid();
    shots.set(id, URL.createObjectURL(png));
    return { id };
  },
  deleteShot: async (id: string) => {
    const url = shots.get(id);
    if (url) URL.revokeObjectURL(url);
    shots.delete(id);
    return ok;
  },
  shotUrl: (id: string) => shots.get(id) ?? '',

  templates: async () => clone(templates),
  saveTemplates: async (t: Templates) => (templates = clone(t)),

  databento: async (): Promise<DatabentoStatus> => ({
    configured: false,
    hint: null,
    symbols: Object.values(PRESETS).map((p) => ({ symbol: p.symbol, name: p.name, group: p.group ?? null, databento: `${p.symbol}.v.0`, lastBar: null })),
    job: null,
  }),
  databentoKey: async (_key: string): Promise<DatabentoStatus> => {
    throw new Error(NOT_IN_DEMO);
  },
  databentoForget: async (): Promise<DatabentoStatus> => {
    throw new Error(NOT_IN_DEMO);
  },
  databentoEstimate: async (_r: { symbol: string; start: string; end: string }): Promise<{ cost: number; symbol: string; start: string; end: string }> => {
    throw new Error(NOT_IN_DEMO);
  },
  databentoDownload: async (_r: { symbol: string; start: string; end: string }): Promise<DatabentoJob> => {
    throw new Error(NOT_IN_DEMO);
  },
};
