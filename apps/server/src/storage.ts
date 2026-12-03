/**
 * Bar storage on disk:
 *
 *   <DATA_DIR>/bars/<SYMBOL>/symbol.json     the SymbolSpec
 *   <DATA_DIR>/bars/<SYMBOL>/<YYYY-MM>.json.gz  one month of 1-minute bars (see engine/chunk.ts)
 *
 * Files are gzipped once at import and served as-is with Content-Encoding: gzip.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  decodeToRaw,
  encodeMonth,
  mergeBars,
  MonthChunk,
  RawBar,
  SymbolSpec,
  validateSpec,
} from '@fundedgym/engine';
import { config } from './config.js';

const MONTH_FILE = /^(\d{4}-\d{2})\.json\.gz$/;

/** A symbol is one directory name under bars/. Same shape validateSpec enforces on import. */
const SYMBOL = /^[A-Za-z0-9._-]{1,20}$/;

export function barsDir(symbol?: string): string {
  const base = path.join(config.dataDir, 'bars');
  if (symbol === undefined) return base;
  // Validate before it becomes a path: a symbol like "../../etc" must never escape bars/.
  // "." is allowed in a symbol (e.g. NQ.v.0), so reject the "." and ".." segments explicitly.
  if (!SYMBOL.test(symbol) || symbol === '.' || symbol === '..') throw new Error(`Bad symbol "${symbol}"`);
  return path.join(base, symbol.toUpperCase());
}

export function monthPath(symbol: string, month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(`Bad month "${month}"`);
  return path.join(barsDir(symbol), `${month}.json.gz`);
}

export interface SymbolInfo extends SymbolSpec {
  months: string[];
}

export function listSymbols(): SymbolInfo[] {
  const base = barsDir();
  if (!fs.existsSync(base)) return [];
  const out: SymbolInfo[] = [];
  for (const name of fs.readdirSync(base)) {
    const specFile = path.join(base, name, 'symbol.json');
    if (!fs.existsSync(specFile)) continue;
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8')) as SymbolSpec;
    const months = fs
      .readdirSync(path.join(base, name))
      .map((f) => MONTH_FILE.exec(f)?.[1])
      .filter((m): m is string => Boolean(m))
      .sort();
    if (months.length) out.push({ ...spec, months });
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function writeSpec(spec: SymbolSpec): void {
  validateSpec(spec);
  fs.mkdirSync(barsDir(spec.symbol), { recursive: true });
  fs.writeFileSync(path.join(barsDir(spec.symbol), 'symbol.json'), JSON.stringify(spec, null, 2));
}

export function readSpec(symbol: string): SymbolSpec | null {
  const f = path.join(barsDir(symbol), 'symbol.json');
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as SymbolSpec) : null;
}

export function readMonth(symbol: string, month: string): MonthChunk | null {
  const f = monthPath(symbol, month);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')) as MonthChunk;
}

/** Merges `bars` into the stored month (incoming bars win on equal timestamps). */
export function writeMonth(spec: SymbolSpec, month: string, bars: RawBar[]): number {
  const existing = readMonth(spec.symbol, month);
  const merged = existing ? mergeBars(decodeToRaw(existing), bars) : mergeBars([], bars);
  const chunk = encodeMonth(spec.symbol, month, spec.tickSize, merged);
  const gz = zlib.gzipSync(JSON.stringify(chunk), { level: 9 });
  const f = monthPath(spec.symbol, month);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, gz);
  fs.renameSync(tmp, f);
  return merged.length;
}
