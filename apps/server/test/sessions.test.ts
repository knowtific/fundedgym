import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fundedgym-'));
process.env.DATA_DIR = dir;
const { createSession, deleteSession, getSession, listSessions, updateSession } = await import('../src/sessions');
const { listAccountTypes, saveAccountTypes } = await import('../src/accountTypes');

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('saved sessions', () => {
  it('create -> save progress -> list newest first -> delete', async () => {
    const a = createSession({ symbol: 'NQ', startDate: '2026-06-01' });
    expect(a.name).toBe('NQ 2026-06-01');
    expect(a.clock).toBeNull();
    await new Promise((r) => setTimeout(r, 5));
    const b = createSession({ symbol: 'NQ', startDate: '2026-07-01', name: 'July' });
    await new Promise((r) => setTimeout(r, 5)); // so a's save is strictly newer than b

    const saved = updateSession(a.id, { clock: 1780320600000, timeframe: '5m', drawings: [{ id: 'd1' }] });
    expect(saved?.clock).toBe(1780320600000);
    expect(getSession(a.id)?.drawings).toHaveLength(1);

    const list = listSessions();
    expect(list.map((s) => s.id)).toEqual([a.id, b.id]); // a was saved last
    expect(list[0].drawingCount).toBe(1);
    expect('drawings' in list[0]).toBe(false);

    expect(deleteSession(b.id)).toBe(true);
    expect(listSessions()).toHaveLength(1);
  });

  it('ignores fields that are not editable and rejects bad input', () => {
    const s = createSession({ symbol: 'NQ', startDate: '2026-06-01' });
    updateSession(s.id, { id: 'hacked', createdAt: 1 } as never);
    expect(getSession(s.id)?.id).toBe(s.id);
    expect(() => createSession({ symbol: 'NQ', startDate: 'June' })).toThrow(/startDate/);
    expect(() => getSession('../../etc/passwd')).toThrow(/bad session id/);
  });
});

describe('custom account types', () => {
  it('saves, lists and validates custom account types', () => {
    expect(listAccountTypes()).toEqual([]);
    const t = { id: 'custom-my-50k', name: 'My 50K', accountSize: 50_000, eval: {}, funded: {}, payout: {} };
    expect(saveAccountTypes([t])).toEqual([{ ...t, custom: true }]);
    expect(listAccountTypes()).toHaveLength(1);
    expect(() => saveAccountTypes([{ ...t, id: 'not-a-type' }])).toThrow(/custom-/);
    // Editing a built-in type keeps its id (the edit replaces the firm's version in the app).
    expect(saveAccountTypes([{ ...t, id: 'apex-50k-intraday' }])[0]).toMatchObject({ id: 'apex-50k-intraday', custom: true });
    expect(() => saveAccountTypes([t, t])).toThrow(/duplicate/);
    expect(() => saveAccountTypes([{ ...t, accountSize: 0 }])).toThrow(/positive/);
    expect(() => saveAccountTypes({})).toThrow(/list/);
    expect(listAccountTypes()).toHaveLength(1); // a rejected save changes nothing
  });
});
