/**
 * CSV import: turns a 1-minute OHLCV file into bars.
 *
 * Accepted layouts (header names are case-insensitive):
 *  - FundedGym example format:  timestamp,open,high,low,close,volume
 *  - Databento ohlcv-1m CSV:    ts_event,rtype,publisher_id,instrument_id,open,high,low,close,volume,symbol
 *  - Common exports:            Datetime/Date/Time, Open, High, Low, Close, Volume/RealVolume/TickVolume
 *
 * The timestamp is the bar OPEN time. It may be ISO 8601 with an offset or "Z", or epoch
 * seconds / milliseconds / nanoseconds. A timestamp with no offset is rejected rather than
 * guessed, because a silent timezone guess shifts every session by hours.
 */

export interface RawBar {
  /** Bar open, epoch milliseconds (UTC). */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface CsvLayout {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** Column holding an instrument symbol, or -1. Used to refuse mixed-contract files. */
  symbol: number;
  /** Multiplier for prices. Databento's raw fixed-point prices are scaled by 1e-9. */
  priceScale: number | null;
}

const TIME_NAMES = ['timestamp', 'ts_event', 'datetime', 'date_time', 'time', 'date'];
const VOLUME_NAMES = ['volume', 'realvolume', 'real_volume', 'vol', 'tickvolume', 'tick_volume'];

function clean(cell: string): string {
  return cell.trim().replace(/^"(.*)"$/, '$1').trim();
}

export function splitCsvLine(line: string): string[] {
  return line.split(',').map(clean);
}

export function detectLayout(headerLine: string): CsvLayout {
  const cols = splitCsvLine(headerLine.replace(/^﻿/, '')).map((c) => c.toLowerCase());
  const find = (names: string[]) => {
    for (const n of names) {
      const i = cols.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const layout: CsvLayout = {
    t: find(TIME_NAMES),
    o: find(['open', 'o']),
    h: find(['high', 'h']),
    l: find(['low', 'l']),
    c: find(['close', 'c']),
    v: find(VOLUME_NAMES),
    symbol: find(['symbol']),
    priceScale: null,
  };
  const missing = (['t', 'o', 'h', 'l', 'c'] as const).filter((k) => layout[k] < 0);
  if (missing.length) {
    throw new Error(
      `Unrecognised CSV header: "${headerLine.trim()}". Expected columns ` +
        `timestamp,open,high,low,close,volume (see docs/data-format.md).`,
    );
  }
  return layout;
}

/** Parses an ISO 8601 string or an epoch number into epoch milliseconds. */
export function parseTimestamp(raw: string): number {
  const s = clean(raw);
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    const digits = s.split('.')[0].length;
    if (digits >= 18) return Math.round(n / 1e6); // nanoseconds
    if (digits >= 15) return Math.round(n / 1e3); // microseconds
    if (digits >= 12) return Math.round(n); // milliseconds
    return Math.round(n * 1000); // seconds
  }
  // "2026-06-01 13:30:00-04:00" -> "2026-06-01T13:30:00-04:00"; trim sub-ms digits.
  let iso = s.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) {
    throw new Error(
      `Timestamp "${s}" has no timezone. Use UTC with a "Z" (2026-06-01T13:30:00Z) ` +
        `or an offset (2026-06-01T09:30:00-04:00).`,
    );
  }
  iso = iso.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`Cannot parse timestamp "${s}"`);
  return ms;
}

/**
 * Parses one data line. Returns null for blank lines. Throws on malformed rows so a bad file
 * fails loudly instead of importing half its bars.
 */
export function parseLine(line: string, layout: CsvLayout): RawBar | null {
  if (!line.trim()) return null;
  const cells = splitCsvLine(line);
  const num = (i: number) => Number(cells[i]);
  let o = num(layout.o);
  let h = num(layout.h);
  let l = num(layout.l);
  let c = num(layout.c);
  if (layout.priceScale === null) {
    // Databento without pretty_px sends integers scaled by 1e9.
    layout.priceScale = Number.isInteger(o) && Math.abs(o) >= 1e9 ? 1e-9 : 1;
  }
  if (layout.priceScale !== 1) {
    o *= layout.priceScale;
    h *= layout.priceScale;
    l *= layout.priceScale;
    c *= layout.priceScale;
  }
  const v = layout.v >= 0 ? num(layout.v) : 0;
  if (![o, h, l, c].every(Number.isFinite)) throw new Error(`Bad prices in row: ${line}`);
  return {
    t: parseTimestamp(cells[layout.t]),
    o,
    h: Math.max(h, o, c),
    l: Math.min(l, o, c),
    c,
    v: Number.isFinite(v) ? v : 0,
  };
}

/** Rounds a price onto the instrument's tick grid. */
export function toTicks(price: number, tickSize: number): number {
  return Math.round(price / tickSize);
}
