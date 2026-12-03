/**
 * Imported signal files, fetched once and kept in memory. Charts read them synchronously while
 * computing studies (null until loaded) and recompute when a file arrives or changes.
 */
import type { Signal } from '@fundedgym/engine';
import { api } from './api';

const cache = new Map<string, Signal[] | 'loading' | 'missing'>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export function signalsFor(name: string): Signal[] | null {
  const v = cache.get(name);
  if (v === undefined) {
    cache.set(name, 'loading');
    api
      .signals(name)
      .then((r) => cache.set(name, r.signals))
      .catch(() => cache.set(name, 'missing'))
      .finally(emit);
    return null;
  }
  return Array.isArray(v) ? v : null;
}

/** A file was uploaded or deleted: fetch it again on next use. */
export function invalidateSignals(name: string) {
  cache.delete(name);
  emit();
}

export function onSignalsChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
