/**
 * Exchange-local time helpers.
 *
 * Bars are stored as UTC epoch milliseconds. Everything a trader sees (session opens,
 * trading days, the clock) is in the symbol's exchange timezone, e.g. America/New_York.
 *
 * `Intl.DateTimeFormat.formatToParts` is far too slow to call once per bar on millions of
 * bars, so we resolve the UTC offset once per UTC hour and cache it. DST transitions
 * happen on hour boundaries, so a per-hour cache is exact.
 */

const HOUR_MS = 3_600_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
const offsetCache = new Map<string, Map<number, number>>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Offset of `timeZone` from UTC at instant `ms`, in milliseconds (New York in winter = -5h). */
export function tzOffsetMs(ms: number, timeZone: string): number {
  let cache = offsetCache.get(timeZone);
  if (!cache) {
    cache = new Map();
    offsetCache.set(timeZone, cache);
  }
  const hour = Math.floor(ms / HOUR_MS);
  const hit = cache.get(hour);
  if (hit !== undefined) return hit;

  const probe = hour * HOUR_MS;
  const p: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(probe)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offset = localAsUtc - probe;
  cache.set(hour, offset);
  return offset;
}

export interface LocalTime {
  /** Local calendar date as yyyymmdd, e.g. 20260601. */
  dateKey: number;
  /** Minutes since local midnight, 0..1439. */
  minuteOfDay: number;
  /** 0 = Sunday … 6 = Saturday (local). */
  weekday: number;
}

export function localTime(ms: number, timeZone: string): LocalTime {
  const d = new Date(ms + tzOffsetMs(ms, timeZone));
  return {
    dateKey: d.getUTCFullYear() * 10_000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(),
    minuteOfDay: d.getUTCHours() * 60 + d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

/** "09:30" -> 570 */
export function parseHhMm(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) throw new Error(`Expected HH:MM, got "${hhmm}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** yyyymmdd + n calendar days. */
export function addDays(dateKey: number, n: number): number {
  const y = Math.floor(dateKey / 10_000);
  const m = Math.floor((dateKey % 10_000) / 100);
  const d = dateKey % 100;
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() * 10_000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
}

/** "2026-06-01" -> 20260601 */
export function isoDateToKey(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) throw new Error(`Expected YYYY-MM-DD, got "${iso}"`);
  return Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]);
}

/** Epoch ms of local wall-clock time `minuteOfDay` on local date `dateKey`. */
export function localToUtcMs(dateKey: number, minuteOfDay: number, timeZone: string): number {
  const y = Math.floor(dateKey / 10_000);
  const m = Math.floor((dateKey % 10_000) / 100);
  const d = dateKey % 100;
  const naive = Date.UTC(y, m - 1, d, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
  // Two passes settle the offset even right next to a DST switch.
  let utc = naive - tzOffsetMs(naive, timeZone);
  utc = naive - tzOffsetMs(utc, timeZone);
  return utc;
}
