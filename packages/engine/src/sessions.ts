/**
 * Session navigation: "start at the NY open on 2026-06-01", "jump to the next session".
 *
 * A session open is the first bar on a local date whose time is at or just after the
 * template's open time. "Just after" (OPEN_WINDOW_MIN) tolerates a missing first minute,
 * while keeping unrelated bars out. Without it, Sunday's 18:00 Globex reopen would count as
 * a "09:30 open" because it is the first bar after 09:30 on a new date.
 *
 * Weekends and holidays need no calendar: they have no bars near the open, so the scan
 * lands on the next day that traded.
 */
import { Series } from './series.js';
import { parseHhMm } from './time.js';

/** How late the first bar may be and still count as the session open. */
export const OPEN_WINDOW_MIN = 60;

function isOpenBar(s: Series, j: number, openMin: number): boolean {
  const m = s.minuteOfDay[j];
  if (m < openMin || m >= openMin + OPEN_WINDOW_MIN) return false;
  // Must be the FIRST bar of that date in the window.
  return j === 0 || s.dateKey[j - 1] !== s.dateKey[j] || s.minuteOfDay[j - 1] < openMin;
}

/** First bar index at the session open on `dateKey` or the first later date that has one. */
export function findSessionOpenOnOrAfter(s: Series, dateKey: number, open: string, from = 0): number {
  const openMin = parseHhMm(open);
  for (let j = Math.max(0, from); j < s.length; j++) {
    if (s.dateKey[j] >= dateKey && isOpenBar(s, j, openMin)) return j;
  }
  return -1;
}

/**
 * First bar of the NEXT session open after bar `from`. If `from` is before today's open, that
 * is today's open; otherwise it is the open on the next date that has one. Returns -1 when
 * the loaded series has no later session (the caller loads the next month and retries).
 */
export function findNextSessionOpen(s: Series, from: number, open: string): number {
  const openMin = parseHhMm(open);
  for (let j = from + 1; j < s.length; j++) {
    if (isOpenBar(s, j, openMin)) return j;
  }
  return -1;
}
