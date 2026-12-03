/**
 * Saved replay sessions: one JSON file per session in <DATA_DIR>/sessions/.
 *
 * The browser saves as you go (replay clock, timeframe, indicators, drawings), so closing the
 * tab and coming back resumes at the same bar. Orders, accounts and the event log will join
 * this record in Phase 1, at which point it moves to SQLite (see the design notes, plan §5).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { deleteShot } from './userFiles.js';

export interface SavedSession {
  id: string;
  name: string;
  symbol: string;
  /** Session template id, e.g. "rth" (09:30) or "globex" (18:00). */
  template: string;
  /** "YYYY-MM-DD" chosen when the session was created. */
  startDate: string;
  /** Replay clock (UTC ms of the current 1-minute bar). Null until the first save. */
  clock: number | null;
  timeframe: string;
  speed: number;
  indicators: Record<string, boolean>;
  drawings: unknown[];
  /** Trading actions (orders, cancels, brackets, closes), stamped with the replay clock. */
  events: Array<{ t: number }>;
  account: { startingBalance: number; commissionPerSide: number; slippageTicks: number };
  /** Multi-chart layout id, each chart's timeframe, and the replay step size. */
  layout?: string;
  charts?: string[];
  stepTf?: string;
  /** Indicators of each chart, by cell index. */
  studies?: unknown[][];
  /** Prop accounts fed by the trade copier, each with its own stamped actions. */
  accounts?: unknown[];
  /** Trade journal: notes, tags and screenshot ids by trade key. */
  journal?: Record<string, { shots?: string[] } & Record<string, unknown>>;
  createdAt: number;
  updatedAt: number;
}

export type SessionSummary = Omit<SavedSession, 'drawings' | 'events' | 'accounts'> & { drawingCount: number; tradeCount: number; accountCount: number };

const ID = /^[0-9a-f-]{36}$/;
const EDITABLE = ['name', 'template', 'clock', 'timeframe', 'speed', 'indicators', 'drawings', 'events', 'layout', 'charts', 'stepTf', 'studies', 'accounts', 'journal'] as const;

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function dir() {
  return path.join(config.dataDir, 'sessions');
}

function file(id: string) {
  if (!ID.test(id)) throw new Error('bad session id');
  return path.join(dir(), `${id}.json`);
}

function write(s: SavedSession) {
  fs.mkdirSync(dir(), { recursive: true });
  const f = file(s.id);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(s));
  fs.renameSync(`${f}.tmp`, f);
}

export function listSessions(): SessionSummary[] {
  if (!fs.existsSync(dir())) return [];
  return fs
    .readdirSync(dir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const { drawings, events, accounts, journal: _journal, ...rest } = JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')) as SavedSession;
      return {
        ...rest,
        drawingCount: drawings?.length ?? 0,
        tradeCount: (events ?? []).filter((e) => (e as { kind?: string }).kind === 'order').length,
        accountCount: accounts?.length ?? 0,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getSession(id: string): SavedSession | null {
  const f = file(id);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as SavedSession) : null;
}

export function createSession(input: Partial<SavedSession>): SavedSession {
  if (!input.symbol || !input.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
    throw new Error('symbol and startDate (YYYY-MM-DD) are required');
  }
  const now = Date.now();
  const s: SavedSession = {
    id: crypto.randomUUID(),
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
  write(s);
  return s;
}

export function updateSession(id: string, patch: Partial<SavedSession>): SavedSession | null {
  const s = getSession(id);
  if (!s) return null;
  for (const k of EDITABLE) {
    if (patch[k] !== undefined) (s as unknown as Record<string, unknown>)[k] = patch[k];
  }
  s.name = String(s.name).slice(0, 80);
  s.updatedAt = Date.now();
  write(s);
  return s;
}

export function deleteSession(id: string): boolean {
  const f = file(id);
  if (!fs.existsSync(f)) return false;
  // Its journal screenshots go with it.
  const s = getSession(id);
  for (const entry of Object.values(s?.journal ?? {})) {
    for (const shot of entry?.shots ?? []) {
      try {
        deleteShot(String(shot));
      } catch {
        /* not a valid id: nothing to delete */
      }
    }
  }
  fs.unlinkSync(f);
  return true;
}
