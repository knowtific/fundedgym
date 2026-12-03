import type { MonthChunk, PropPreset, Signal, SymbolSpec, Timeframe, TradeEvent } from '@fundedgym/engine';
import type { Drawing, DrawingStyle } from './chart/drawings';
import type { PropAccountSaved } from './replay';
import type { StudyConfig } from './chart/studyDefs';
import { demoApi } from './demoApi';

/** The online demo build (VITE_DEMO=1): no server, nothing saved. See demoApi.ts. */
export const IS_DEMO = import.meta.env.VITE_DEMO === '1';

export interface SymbolInfo extends SymbolSpec {
  months: string[];
}

export interface SavedSession {
  id: string;
  name: string;
  symbol: string;
  template: string;
  startDate: string;
  clock: number | null;
  timeframe: Timeframe;
  speed: number;
  /** Legacy (before the indicator library): EMA / VWAP / VOL on or off. */
  indicators?: { EMA?: boolean; VWAP?: boolean; VOL?: boolean };
  /** Indicators of each chart in the layout, by cell index. */
  studies?: StudyConfig[][];
  drawings: Drawing[];
  /** Every trading action, stamped with the replay clock. */
  events: TradeEvent[];
  account: AccountSettings;
  /** Multi-chart layout id (see ui/layouts.ts) and each cell's timeframe. */
  layout?: string;
  charts?: Timeframe[];
  /** Replay step size. */
  stepTf?: Timeframe;
  /** Prop accounts fed by the trade copier. */
  accounts?: PropAccountSaved[];
  /** Trade journal by trade key (see ui/Journal.tsx). */
  journal?: Record<string, JournalEntry>;
  createdAt: number;
  updatedAt: number;
}

export interface AccountSettings {
  startingBalance: number;
  commissionPerSide: number;
  slippageTicks: number;
}

export interface JournalEntry {
  note: string;
  tags: string[];
  /** 1–5, or 0 for unrated. */
  rating: number;
  /** Screenshot ids (GET /api/shots/:id). */
  shots: string[];
  updatedAt: number;
}

export interface SignalFileInfo {
  name: string;
  signals: number;
  from: number | null;
  to: number | null;
  bytes: number;
}

export interface LayoutTemplate {
  id: string;
  name: string;
  layout: string;
  charts: Timeframe[];
  studies: StudyConfig[][];
}

export interface Templates {
  layouts: LayoutTemplate[];
  drawingStyles: Record<string, DrawingStyle>;
}

export interface DatabentoJob {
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

export interface DatabentoStatus {
  configured: boolean;
  /** The key's last 4 characters; the key itself never leaves the server. */
  hint: string | null;
  /** Set in the server's environment (DATABENTO_API_KEY): not changeable from the app. */
  fromEnv?: boolean;
  symbols: Array<{ symbol: string; name?: string; group?: string | null; databento: string; lastBar: number | null }>;
  job: DatabentoJob | null;
}

export type SessionSummary = Omit<SavedSession, 'drawings' | 'events' | 'accounts' | 'journal'> & { drawingCount: number; tradeCount: number; accountCount?: number };

export type SessionPatch = Partial<
  Pick<SavedSession, 'name' | 'template' | 'clock' | 'timeframe' | 'speed' | 'indicators' | 'drawings' | 'events' | 'layout' | 'charts' | 'stepTf' | 'studies' | 'accounts' | 'journal'>
>;

async function req<T>(url: string, init?: RequestInit, contentType = 'application/json'): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': contentType } : undefined,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new Error(`${url}: ${msg}`);
  }
  return (await res.json()) as T;
}

const serverApi = {
  symbols: () => req<SymbolInfo[]>('/api/symbols'),
  month: (symbol: string, month: string) => req<MonthChunk>(`/api/bars/${symbol}/${month}`),
  sessions: () => req<SessionSummary[]>('/api/sessions'),
  session: (id: string) => req<SavedSession>(`/api/sessions/${id}`),
  createSession: (s: Partial<SavedSession>) => req<SavedSession>('/api/sessions', { method: 'POST', body: JSON.stringify(s) }),
  saveSession: (id: string, patch: SessionPatch, keepalive = false) =>
    req<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'PUT', body: JSON.stringify(patch), keepalive }),
  deleteSession: (id: string) => req<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),
  accountTypes: () => req<PropPreset[]>('/api/account-types'),
  saveAccountTypes: (list: PropPreset[]) => req<PropPreset[]>('/api/account-types', { method: 'PUT', body: JSON.stringify(list) }),
  signalFiles: () => req<SignalFileInfo[]>('/api/signals'),
  signals: (name: string) => req<{ signals: Signal[]; skippedRows: number }>(`/api/signals/${encodeURIComponent(name)}`),
  saveSignals: (name: string, csv: string) => req<SignalFileInfo>(`/api/signals/${encodeURIComponent(name)}`, { method: 'PUT', body: csv }, 'text/csv'),
  deleteSignals: (name: string) => req<{ ok: boolean }>(`/api/signals/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  saveShot: (png: Blob) => req<{ id: string }>('/api/shots', { method: 'POST', body: png }, 'image/png'),
  deleteShot: (id: string) => req<{ ok: boolean }>(`/api/shots/${id}`, { method: 'DELETE' }),
  shotUrl: (id: string) => `/api/shots/${id}`,
  templates: () => req<Templates>('/api/templates'),
  saveTemplates: (t: Templates) => req<Templates>('/api/templates', { method: 'PUT', body: JSON.stringify(t) }),
  databento: () => req<DatabentoStatus>('/api/databento'),
  databentoKey: (key: string) => req<DatabentoStatus>('/api/databento/key', { method: 'PUT', body: JSON.stringify({ key }) }),
  databentoForget: () => req<DatabentoStatus>('/api/databento/key', { method: 'DELETE' }),
  databentoEstimate: (r: { symbol: string; start: string; end: string }) =>
    req<{ cost: number; symbol: string; start: string; end: string }>('/api/databento/estimate', { method: 'POST', body: JSON.stringify(r) }),
  databentoDownload: (r: { symbol: string; start: string; end: string }) => req<DatabentoJob>('/api/databento/download', { method: 'POST', body: JSON.stringify(r) }),
};

export const api: typeof serverApi = IS_DEMO ? demoApi : serverApi;
