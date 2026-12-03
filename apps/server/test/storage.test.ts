import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fundedgym-storage-'));
process.env.DATA_DIR = dir;
const storage = await import('../src/storage');

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('bars paths stay inside the data directory', () => {
  const barsRoot = path.join(dir, 'bars');

  it('builds a path under bars/ for a real symbol', () => {
    const p = storage.monthPath('NQ', '2026-03');
    expect(p).toBe(path.join(barsRoot, 'NQ', '2026-03.json.gz'));
  });

  it('rejects a symbol that would escape bars/ (path traversal)', () => {
    for (const bad of ['../../etc', '..%2f..', 'a/b', 'NQ/..', '..', '.', 'with space', 'toolongsymbolname1234', '']) {
      expect(() => storage.barsDir(bad), bad).toThrow(/Bad symbol/);
      expect(() => storage.monthPath(bad, '2026-03'), bad).toThrow(/Bad symbol/);
    }
    // readMonth goes through the same validation, so it never reads outside bars/.
    expect(() => storage.readMonth('../../../../etc/passwd', '2026-03')).toThrow(/Bad symbol/);
  });

  it('still rejects a bad month', () => {
    expect(() => storage.monthPath('NQ', '2026-3')).toThrow(/Bad month/);
    expect(() => storage.monthPath('NQ', '../x')).toThrow(/Bad month/);
  });
});
