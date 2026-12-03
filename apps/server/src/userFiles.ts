/**
 * Small per-user stores next to the sessions, all under DATA_DIR:
 *
 *   signals/<name>.csv    imported signal files (chart markers), parsed on read
 *   shots/<uuid>.png      journal screenshots
 *   templates.json        saved chart layouts and default drawing styles
 *
 * Every name and size is validated: this server may be reachable on a LAN.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseSignalsCsv, Signal } from '@fundedgym/engine';
import { config } from './config.js';

function atomicWrite(file: string, data: string | Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

// ---- signals -----------------------------------------------------------------------------------

const SIGNAL_NAME = /^[A-Za-z0-9][\w .()-]{0,79}\.csv$/;
export const MAX_SIGNALS_BYTES = 20_000_000;

const signalsDir = () => path.join(config.dataDir, 'signals');

function signalFile(name: string) {
  if (!SIGNAL_NAME.test(name)) throw new Error('A signals file name is letters, digits, spaces, . _ - ( ) and ends in .csv');
  return path.join(signalsDir(), name);
}

export interface SignalFileInfo {
  name: string;
  signals: number;
  from: number | null;
  to: number | null;
  bytes: number;
}

export function listSignalFiles(): SignalFileInfo[] {
  if (!fs.existsSync(signalsDir())) return [];
  return fs
    .readdirSync(signalsDir())
    .filter((f) => SIGNAL_NAME.test(f))
    .map((name) => {
      const text = fs.readFileSync(path.join(signalsDir(), name), 'utf8');
      let list: Signal[] = [];
      try {
        list = parseSignalsCsv(text).signals;
      } catch {
        /* listed, with 0 signals */
      }
      return { name, signals: list.length, from: list[0]?.t ?? null, to: list.at(-1)?.t ?? null, bytes: Buffer.byteLength(text) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function readSignals(name: string): { signals: Signal[]; skippedRows: number } | null {
  const f = signalFile(name);
  if (!fs.existsSync(f)) return null;
  return parseSignalsCsv(fs.readFileSync(f, 'utf8'));
}

/** Stores a CSV after checking that it parses into at least one signal. */
export function saveSignals(name: string, text: string): SignalFileInfo {
  const f = signalFile(name);
  if (Buffer.byteLength(text) > MAX_SIGNALS_BYTES) throw new Error('Signals file is larger than 20 MB');
  const { signals, skippedRows } = parseSignalsCsv(text);
  if (!signals.length) throw new Error(`No signals found${skippedRows ? ` (${skippedRows} rows without a time with a timezone, or a side)` : ''}`);
  atomicWrite(f, text);
  return { name, signals: signals.length, from: signals[0].t, to: signals.at(-1)!.t, bytes: Buffer.byteLength(text) };
}

export function deleteSignals(name: string): boolean {
  const f = signalFile(name);
  if (!fs.existsSync(f)) return false;
  fs.unlinkSync(f);
  return true;
}

// ---- screenshots -------------------------------------------------------------------------------

const SHOT_ID = /^[0-9a-f-]{36}$/;
export const MAX_SHOT_BYTES = 8_000_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const shotFile = (id: string) => {
  if (!SHOT_ID.test(id)) throw new Error('bad screenshot id');
  return path.join(config.dataDir, 'shots', `${id}.png`);
};

export function saveShot(png: Buffer): string {
  if (png.length > MAX_SHOT_BYTES) throw new Error('Screenshot is larger than 8 MB');
  if (png.length < PNG.length || !png.subarray(0, PNG.length).equals(PNG)) throw new Error('Not a PNG image');
  const id = crypto.randomUUID();
  atomicWrite(shotFile(id), png);
  return id;
}

export function readShot(id: string): Buffer | null {
  const f = shotFile(id);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

export function deleteShot(id: string): boolean {
  const f = shotFile(id);
  if (!fs.existsSync(f)) return false;
  fs.unlinkSync(f);
  return true;
}

// ---- templates ---------------------------------------------------------------------------------

export interface Templates {
  /** Named chart layouts: layout id, each chart's timeframe and indicators. */
  layouts: Array<{ id: string; name: string; layout: string; charts: string[]; studies: unknown[][] }>;
  /** Default style per drawing tool type. */
  drawingStyles: Record<string, Record<string, unknown>>;
}

const EMPTY: Templates = { layouts: [], drawingStyles: {} };
const templatesFile = () => path.join(config.dataDir, 'templates.json');

export function readTemplates(): Templates {
  try {
    const t = JSON.parse(fs.readFileSync(templatesFile(), 'utf8')) as Partial<Templates>;
    return { layouts: Array.isArray(t.layouts) ? t.layouts : [], drawingStyles: t.drawingStyles && typeof t.drawingStyles === 'object' ? t.drawingStyles : {} };
  } catch {
    return { ...EMPTY };
  }
}

export function saveTemplates(input: unknown): Templates {
  if (!input || typeof input !== 'object') throw new Error('expected an object');
  const o = input as Partial<Templates>;
  if (!Array.isArray(o.layouts) || o.layouts.length > 100) throw new Error('layouts: a list of at most 100');
  const layouts = o.layouts.map((l) => {
    if (!l || typeof l !== 'object' || typeof l.name !== 'string' || !l.name.trim()) throw new Error('every layout needs a name');
    if (typeof l.layout !== 'string' || !Array.isArray(l.charts) || !Array.isArray(l.studies)) throw new Error(`${l.name}: layout, charts and studies are required`);
    return { id: typeof l.id === 'string' && /^[\w-]{1,40}$/.test(l.id) ? l.id : crypto.randomUUID(), name: l.name.slice(0, 60), layout: l.layout, charts: l.charts.map(String).slice(0, 4), studies: l.studies.slice(0, 4) };
  });
  const styles = o.drawingStyles && typeof o.drawingStyles === 'object' ? o.drawingStyles : {};
  const drawingStyles: Templates['drawingStyles'] = {};
  for (const [k, v] of Object.entries(styles)) {
    if (/^[a-z][\w-]{0,40}$/i.test(k) && v && typeof v === 'object') drawingStyles[k] = v as Record<string, unknown>;
  }
  const out = { layouts, drawingStyles };
  const json = JSON.stringify(out);
  if (json.length > 1_000_000) throw new Error('templates are larger than 1 MB');
  atomicWrite(templatesFile(), json);
  return out;
}
