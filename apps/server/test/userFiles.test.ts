import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fundedgym-files-'));
process.env.DATA_DIR = dir;
const files = await import('../src/userFiles');
const sessions = await import('../src/sessions');
const db = await import('../src/databento');

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const CSV = 'direction,signal_time,entry_price\nLong,2026-06-03 09:31:00-04:00,21000\nShort,2026-06-03T14:00:00Z,21010\n';

describe('signals files', () => {
  it('stores a CSV that parses, lists it, reads it back, deletes it', () => {
    expect(files.saveSignals('my trades.csv', CSV)).toMatchObject({ name: 'my trades.csv', signals: 2 });
    expect(files.listSignalFiles()).toEqual([expect.objectContaining({ name: 'my trades.csv', signals: 2 })]);
    expect(files.readSignals('my trades.csv')!.signals[1]).toMatchObject({ side: 'short', price: 21010 });
    expect(files.deleteSignals('my trades.csv')).toBe(true);
    expect(files.listSignalFiles()).toEqual([]);
  });

  it('refuses unsafe names and files without signals', () => {
    expect(() => files.saveSignals('../x.csv', CSV)).toThrow(/name/);
    expect(() => files.saveSignals('a.txt', CSV)).toThrow(/name/);
    expect(() => files.saveSignals('empty.csv', 'direction,signal_time\nLong,2026-06-03 09:31\n')).toThrow(/No signals/);
  });
});

describe('screenshots', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);

  it('stores PNGs only, and a deleted session takes its journal screenshots with it', () => {
    expect(() => files.saveShot(Buffer.from('GIF89a'))).toThrow(/PNG/);
    const id = files.saveShot(png);
    expect(files.readShot(id)?.equals(png)).toBe(true);
    const s = sessions.createSession({ symbol: 'NQ', startDate: '2026-06-01' });
    sessions.updateSession(s.id, { journal: { 'T1:1': { note: 'clean break', shots: [id, 'not-an-id'] } } });
    expect(sessions.getSession(s.id)!.journal!['T1:1'].note).toBe('clean break');
    expect(sessions.listSessions()[0]).not.toHaveProperty('journal');
    sessions.deleteSession(s.id);
    expect(files.readShot(id)).toBeNull();
    expect(() => files.readShot('../../etc')).toThrow();
  });
});

describe('templates', () => {
  it('round-trips layouts and drawing styles, and validates them', () => {
    const saved = files.saveTemplates({
      layouts: [{ name: 'NY open', layout: '2h', charts: ['1m', '5m'], studies: [[], []] }],
      drawingStyles: { trendline: { color: '#ff9800', width: 2 }, '../x': { color: 'x' } },
    });
    expect(saved.layouts[0]).toMatchObject({ name: 'NY open', layout: '2h', charts: ['1m', '5m'] });
    expect(Object.keys(saved.drawingStyles)).toEqual(['trendline']);
    expect(files.readTemplates()).toEqual(saved);
    expect(() => files.saveTemplates({ layouts: [{ layout: '1' }] })).toThrow(/name/);
  });
});

describe('Databento', () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  db.setFetch((async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('metadata.get_cost')) return new Response('12.5', { status: 200 });
    if (String(url).includes('timeseries.get_range') && String(init?.body).includes('start=2026-08-04')) {
      // Two 1-minute bars as Databento sends them (pretty_px, epoch-nanosecond ts_event).
      const ns = (iso: string) => `${Date.parse(iso)}000000`;
      return new Response(
        'ts_event,rtype,publisher_id,instrument_id,open,high,low,close,volume\n' +
          `${ns('2026-08-04T13:30:00Z')},33,1,42,23000.25,23004.00,22999.50,23003.75,812\n` +
          `${ns('2026-08-04T13:31:00Z')},33,1,42,23003.75,23006.00,23001.00,23002.50,640\n`,
        { status: 200 },
      );
    }
    return new Response('{"detail":"nope"}', { status: 400 });
  }) as typeof fetch);

  it('needs a key, never returns it, and asks for the cost of exactly the requested range', async () => {
    await expect(db.estimate({ symbol: 'NQ', start: '2026-08-04', end: '2026-09-01' })).rejects.toThrow(/key/);
    expect(() => db.saveKey('hello')).toThrow(/Databento API key/);
    db.saveKey('db-ABCDEFGHIJKLMNOPQRSTUVWXYZ12');
    expect(db.status()).toMatchObject({ configured: true, hint: '…YZ12' });
    expect(JSON.stringify(db.status())).not.toContain('ABCDEFGH');
    const est = await db.estimate({ symbol: 'NQ', start: '2026-08-04', end: '2026-09-01' });
    expect(est).toEqual({ cost: 12.5, symbol: 'NQ.v.0', start: '2026-08-04', end: '2026-09-01' });
    const u = new URL(calls[0].url);
    expect(u.origin + u.pathname).toBe('https://hist.databento.com/v0/metadata.get_cost');
    expect(Object.fromEntries(u.searchParams)).toEqual({ dataset: 'GLBX.MDP3', symbols: 'NQ.v.0', stype_in: 'continuous', schema: 'ohlcv-1m', start: '2026-08-04', end: '2026-09-01' });
    expect((calls[0].init!.headers as Record<string, string>).authorization).toBe('Basic ' + Buffer.from('db-ABCDEFGHIJKLMNOPQRSTUVWXYZ12:').toString('base64'));
  });

  it('refuses symbols it cannot map and bad ranges; reports Databento errors', async () => {
    await expect(db.estimate({ symbol: 'DEMO', start: '2026-08-04', end: '2026-09-01' })).rejects.toThrow(/supports/);
    await expect(db.estimate({ symbol: 'NQ', start: '2026-09-01', end: '2026-08-04' })).rejects.toThrow(/start date/);
    db.startDownload({ symbol: 'NQ', start: '2026-08-05', end: '2026-08-06' });
    await new Promise((r) => setTimeout(r, 50));
    expect(db.status().job).toMatchObject({ state: 'failed', error: 'Databento: nope' });

    const job = db.startDownload({ symbol: 'NQ', start: '2026-08-04', end: '2026-08-05' });
    expect(job.state).toBe('downloading');
    expect(() => db.startDownload({ symbol: 'NQ', start: '2026-08-04', end: '2026-08-05' })).toThrow(/already running/);
    for (let i = 0; i < 50 && db.status().job!.state !== 'done' && db.status().job!.state !== 'failed'; i++) await new Promise((r) => setTimeout(r, 20));
    expect(db.status().job).toMatchObject({ state: 'done', rows: 2, months: 1, error: null });
    expect(db.lastStoredBar('NQ')).toBe(Date.parse('2026-08-04T13:31:00Z'));
    expect(fs.readdirSync(path.join(dir, 'import-tmp'))).toEqual([]); // temporary file removed
    expect(db.removeKey()).toBe(true);
    expect(db.status().configured).toBe(false);
  });
});

describe('secrets from the environment', () => {
  it('reads NAME or the file named by NAME_FILE (Docker secrets)', async () => {
    const { secret } = await import('../src/config');
    process.env.FG_TEST_SECRET = ' plain ';
    expect(secret('FG_TEST_SECRET')).toBe('plain');
    const f = path.join(dir, 'secret.txt');
    fs.writeFileSync(f, 'from-file\n');
    process.env.FG_TEST_SECRET_FILE = f;
    expect(secret('FG_TEST_SECRET')).toBe('from-file');
    process.env.FG_TEST_SECRET_FILE = path.join(dir, 'missing');
    expect(() => secret('FG_TEST_SECRET')).toThrow(/cannot be read/);
    delete process.env.FG_TEST_SECRET;
    delete process.env.FG_TEST_SECRET_FILE;
  });

  it('a Databento key in the environment wins and cannot be changed from the app', () => {
    process.env.DATABENTO_API_KEY = 'db-ENVKEYENVKEYENVKEYENVKEY99';
    expect(db.status()).toMatchObject({ configured: true, fromEnv: true, hint: '…EY99' });
    expect(() => db.saveKey('db-ABCDEFGHIJKLMNOPQRSTUVWXYZ12')).toThrow(/set by the server/);
    delete process.env.DATABENTO_API_KEY;
    expect(db.status().fromEnv).toBe(false);
  });
});
