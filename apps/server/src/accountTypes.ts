/**
 * The user's own prop-account types (rules), in <DATA_DIR>/account-types.json.
 *
 * Built-in types (Apex, Topstep) live in the engine; these are the user's additions and edited
 * copies. Each session also stores a snapshot of the type with every account it opens, so
 * editing a type later never changes a saved session's results.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PROP_BY_ID } from '@fundedgym/engine';
import { config } from './config.js';

const ID = /^custom-[a-z0-9-]{1,60}$/;
const MAX_TYPES = 200;

function file() {
  return path.join(config.dataDir, 'account-types.json');
}

export function listAccountTypes(): unknown[] {
  try {
    const list = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Replace the whole list. Throws on anything that is not a list of typed objects. */
export function saveAccountTypes(list: unknown): unknown[] {
  if (!Array.isArray(list)) throw new Error('expected a list');
  if (list.length > MAX_TYPES) throw new Error(`at most ${MAX_TYPES} account types`);
  const out = list.map((t) => {
    if (!t || typeof t !== 'object') throw new Error('bad account type');
    const o = t as Record<string, unknown>;
    // custom-… for the user's own types; a built-in id for the user's edit of a firm's type.
    if (typeof o.id !== 'string' || !(ID.test(o.id) || PROP_BY_ID.has(o.id))) throw new Error('account type ids must look like custom-… (or be a built-in type being edited)');
    if (typeof o.name !== 'string' || !o.name.trim()) throw new Error('every account type needs a name');
    if (!Number.isFinite(o.accountSize) || (o.accountSize as number) <= 0) throw new Error(`${o.name}: account size must be positive`);
    for (const k of ['eval', 'funded', 'payout']) if (!o[k] || typeof o[k] !== 'object') throw new Error(`${o.name}: missing ${k} rules`);
    return { ...o, name: o.name.slice(0, 80), custom: true };
  });
  const ids = new Set(out.map((t) => (t as Record<string, unknown>).id));
  if (ids.size !== out.length) throw new Error('duplicate account type id');
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(`${file()}.tmp`, JSON.stringify(out, null, 1));
  fs.renameSync(`${file()}.tmp`, file());
  return out;
}
