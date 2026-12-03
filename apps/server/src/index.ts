import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { DEMO_RANGE, DEMO_SPEC, generateSynthetic, monthKey, RawBar } from '@fundedgym/engine';
import { config, isLoopback } from './config.js';
import { csrfGuard, hostGuard, passwordAuth, securityHeaders, weakPassword } from './security.js';
import { listSymbols, monthPath, writeMonth, writeSpec } from './storage.js';
import { createSession, deleteSession, getSession, listSessions, updateSession } from './sessions.js';
import { listAccountTypes, saveAccountTypes } from './accountTypes.js';
import {
  deleteShot,
  deleteSignals,
  listSignalFiles,
  MAX_SHOT_BYTES,
  MAX_SIGNALS_BYTES,
  readShot,
  readSignals,
  readTemplates,
  saveShot,
  saveSignals,
  saveTemplates,
} from './userFiles.js';
import * as databento from './databento.js';

/**
 * A fresh install gets a year of synthetic DEMO bars (made-up prices shaped like NQ) so the app
 * works immediately, including daily and weekly charts.
 */
function ensureDemoData() {
  if (listSymbols().length > 0) return;
  console.log('No data yet: generating synthetic DEMO bars (made-up prices).');
  writeSpec(DEMO_SPEC);
  const bars = generateSynthetic({
    ...DEMO_RANGE,
    tickSize: DEMO_SPEC.tickSize,
    timezone: DEMO_SPEC.timezone,
  });
  const byMonth = new Map<string, RawBar[]>();
  for (const b of bars) {
    const m = monthKey(b.t);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(b);
  }
  for (const [m, list] of byMonth) writeMonth(DEMO_SPEC, m, list);
}

const app = new Hono();

// Every response, including errors and the web app itself.
app.use('*', securityHeaders);

// Registered before the other checks so Docker's health check works. It reveals nothing.
app.get('/api/health', (c) => c.json({ ok: true }));

// Without a password, only localhost may talk to the server (stops DNS rebinding).
app.use('*', hostGuard(!config.password));
// A browser page on another site may not change anything here (CSRF).
app.use('*', csrfGuard);
if (config.password) app.use('*', passwordAuth(config.password));

// Upload size limits, enforced while the body streams in, so a huge or chunked upload is cut off
// at the limit instead of being read into memory first.
const MAX_BODY = 2_000_000;
const tooLarge = (what: string) => (c: Context) => c.json({ error: `${what} is too large` }, 413);
const limits = {
  signals: bodyLimit({ maxSize: MAX_SIGNALS_BYTES, onError: tooLarge('Signals file (max 20 MB)') }),
  shots: bodyLimit({ maxSize: MAX_SHOT_BYTES, onError: tooLarge('Screenshot (max 8 MB)') }),
  json: bodyLimit({ maxSize: MAX_BODY, onError: tooLarge('Request') }),
};
app.use('/api/*', (c, next) => {
  if (c.req.path.startsWith('/api/signals/')) return limits.signals(c, next);
  if (c.req.path === '/api/shots') return limits.shots(c, next);
  return limits.json(c, next);
});

app.get('/api/symbols', (c) => c.json(listSymbols()));

app.get('/api/bars/:symbol/:month', (c) => {
  const { symbol, month } = c.req.param();
  let file: string;
  try {
    file = monthPath(symbol, month);
  } catch {
    return c.json({ error: 'bad request' }, 400);
  }
  if (!fs.existsSync(file)) return c.json({ error: 'not found' }, 404);
  return c.body(fs.readFileSync(file), 200, {
    'Content-Type': 'application/json',
    'Content-Encoding': 'gzip',
    'Cache-Control': 'private, max-age=60',
  });
});

// ---- saved sessions ----------------------------------------------------------------------
async function readBody(c: { req: { text: () => Promise<string> } }) {
  const text = await c.req.text();
  return JSON.parse(text || '{}');
}

app.get('/api/sessions', (c) => c.json(listSessions()));

app.post('/api/sessions', async (c) => {
  try {
    return c.json(createSession(await readBody(c)), 201);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

app.get('/api/sessions/:id', (c) => {
  try {
    const s = getSession(c.req.param('id'));
    return s ? c.json(s) : c.json({ error: 'not found' }, 404);
  } catch {
    return c.json({ error: 'bad request' }, 400);
  }
});

app.put('/api/sessions/:id', async (c) => {
  try {
    const s = updateSession(c.req.param('id'), await readBody(c));
    return s ? c.json({ ok: true, updatedAt: s.updatedAt }) : c.json({ error: 'not found' }, 404);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

app.delete('/api/sessions/:id', (c) => {
  try {
    return deleteSession(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404);
  } catch {
    return c.json({ error: 'bad request' }, 400);
  }
});

// ---- the user's own prop-account types ------------------------------------------------------
app.get('/api/account-types', (c) => c.json(listAccountTypes()));

app.put('/api/account-types', async (c) => {
  try {
    return c.json(saveAccountTypes(await readBody(c)));
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

// ---- imported signals (chart markers) -------------------------------------------------------
const bad = (c: { json: (b: unknown, s: 400) => Response }, e: unknown) => c.json({ error: (e as Error).message }, 400);

app.get('/api/signals', (c) => c.json(listSignalFiles()));

app.get('/api/signals/:name', (c) => {
  try {
    const s = readSignals(c.req.param('name'));
    return s ? c.json(s) : c.json({ error: 'not found' }, 404);
  } catch (e) {
    return bad(c, e);
  }
});

app.put('/api/signals/:name', async (c) => {
  try {
    return c.json(saveSignals(c.req.param('name'), await c.req.text()));
  } catch (e) {
    return bad(c, e);
  }
});

app.delete('/api/signals/:name', (c) => {
  try {
    return deleteSignals(c.req.param('name')) ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404);
  } catch (e) {
    return bad(c, e);
  }
});

// ---- journal screenshots -------------------------------------------------------------------
app.post('/api/shots', async (c) => {
  try {
    return c.json({ id: saveShot(Buffer.from(await c.req.arrayBuffer())) }, 201);
  } catch (e) {
    return bad(c, e);
  }
});

app.get('/api/shots/:id', (c) => {
  try {
    const png = readShot(c.req.param('id').replace(/.png$/, ''));
    return png ? c.body(new Uint8Array(png), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000, immutable' }) : c.json({ error: 'not found' }, 404);
  } catch (e) {
    return bad(c, e);
  }
});

app.delete('/api/shots/:id', (c) => {
  try {
    return deleteShot(c.req.param('id')) ? c.json({ ok: true }) : c.json({ error: 'not found' }, 404);
  } catch (e) {
    return bad(c, e);
  }
});

// ---- layout and drawing-style templates ---------------------------------------------------------
app.get('/api/templates', (c) => c.json(readTemplates()));

app.put('/api/templates', async (c) => {
  try {
    return c.json(saveTemplates(await readBody(c)));
  } catch (e) {
    return bad(c, e);
  }
});

// ---- Databento (the user's own key; costs money, so estimate first) ----------------------------
app.get('/api/databento', (c) => c.json(databento.status()));

app.put('/api/databento/key', async (c) => {
  try {
    databento.saveKey(String((await readBody(c)).key ?? ''));
    return c.json(databento.status());
  } catch (e) {
    return bad(c, e);
  }
});

app.delete('/api/databento/key', (c) => {
  databento.removeKey();
  return c.json(databento.status());
});

app.post('/api/databento/estimate', async (c) => {
  try {
    return c.json(await databento.estimate(await readBody(c)));
  } catch (e) {
    return bad(c, e);
  }
});

app.post('/api/databento/download', async (c) => {
  try {
    return c.json(databento.startDownload(await readBody(c)), 202);
  } catch (e) {
    return bad(c, e);
  }
});

// The built web app, with index.html as the fallback for client-side routes.
const webRoot = path.relative(process.cwd(), config.webDist) || '.';
app.use('/*', serveStatic({ root: webRoot }));
app.get('*', serveStatic({ path: path.join(webRoot, 'index.html') }));

function main() {
  if (!isLoopback(config.host) && !config.password && !config.localOnly) {
    console.error(
      `Refusing to listen on ${config.host} without APP_PASSWORD. Anyone on the network could ` +
        `see your market data, and sharing licensed data is redistribution. Set APP_PASSWORD.`,
    );
    process.exit(1);
  }
  // The password is the only gate when the port is open to the network, so it must be a real one.
  const weak = config.password && !isLoopback(config.host) && !config.localOnly ? weakPassword(config.password) : null;
  if (weak) {
    console.error(`Refusing to start: ${weak}. Set a password of at least 8 characters in .env.`);
    process.exit(1);
  }
  if (!fs.existsSync(path.join(config.webDist, 'index.html'))) {
    console.warn(`Web build not found at ${config.webDist}. Run "npm run build" first.`);
  }
  fs.mkdirSync(config.dataDir, { recursive: true });
  ensureDemoData();
  serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
    const shown = isLoopback(config.host) || config.host === '0.0.0.0' ? 'localhost' : config.host;
    console.log(`FundedGym on http://${shown}:${info.port}  (data: ${config.dataDir})`);
  });
}

main();
