/**
 * The silent demo: records a short walk-through on a FRESH FundedGym (DEMO data only) at 2x pixel
 * density and encodes it for the website and the README.
 *
 *   FG_URL=http://localhost:18788 APP_PASSWORD=docs-capture node scripts/docs/demo-video.mjs
 *
 * Writes:
 *   site/media/demo-{1280,1920,2560}.mp4    H.264 for the product page; it picks the size that
 *                                           matches the visitor's screen (width x pixel density)
 *   site/media/demo-poster-{1280,1920,2560}.jpg   the first frame, shown until the video plays
 *   docs/images/demo.gif                    for the README (GitHub does not play repository videos)
 *
 * Needs Chrome (or CHROME_CHANNEL=msedge) and ffmpeg with libx264 on PATH. The browser's own
 * screencast is used, not Playwright's recorder: that one is a low-bitrate VP8 at 1x and blurs
 * text. A visible cursor and click rings are drawn into the page, because headless recordings
 * show no mouse.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const url = (process.env.FG_URL ?? 'http://localhost:18788').replace(/\/$/, '');
const pw = process.env.APP_PASSWORD ?? '';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../..');
const mediaDir = path.join(root, 'site', 'media');
const outGif = path.join(root, 'docs', 'images', 'demo.gif');
const auth = pw ? { authorization: 'Basic ' + Buffer.from('x:' + pw).toString('base64') } : {};
const symbols = await (await fetch(url + '/api/symbols', { headers: auth })).json();
if (symbols.some((s) => s.symbol !== 'DEMO')) {
  console.error('This instance has real market data. Use a fresh one with only DEMO data.');
  process.exit(2);
}

const W = 1280;
const H = 760;
const DPR = 2;
const SIZES = [1280, 1920, 2560];
const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-frames-'));
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: DPR,
  httpCredentials: { username: 'x', password: pw },
});
// A cursor and click rings, drawn in the page.
await ctx.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;z-index:99999;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:rgba(255,255,255,.95);box-shadow:0 0 0 2px #2962ff;pointer-events:none;left:-20px;top:-20px;transition:transform .08s';
    document.body.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', (e) => {
      c.style.transform = 'scale(.7)';
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;z-index:99998;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:2px solid #2962ff;pointer-events:none;opacity:.9;transition:all .45s ease-out`;
      document.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(1.6)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
    addEventListener('mouseup', () => (c.style.transform = ''), true);
  });
});
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const pause = (ms) => page.waitForTimeout(ms);
const glide = async (x, y, steps = 18) => page.mouse.move(x, y, { steps });
const clickOn = async (loc) => {
  const b = await loc.boundingBox();
  await glide(b.x + b.width / 2, b.y + b.height / 2);
  await pause(150);
  await loc.click();
};

// The browser's screencast: one JPEG per painted frame, with its timestamp.
const cdp = await ctx.newCDPSession(page);
const frames = [];
const writes = [];
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  const file = path.join(frameDir, `f${String(frames.length).padStart(5, '0')}.jpg`);
  frames.push({ file, ts: metadata.timestamp });
  writes.push(fs.promises.writeFile(file, Buffer.from(data, 'base64')));
});
const startCapture = () =>
  cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: W * DPR, maxHeight: H * DPR, everyNthFrame: 1 });

try {
  // Set up the session off camera.
  await page.goto(url);
  await page.waitForSelector('.modal');
  await page.locator('.tabs button', { hasText: 'New session' }).click();
  await page.locator('.form select').first().selectOption('DEMO');
  await page.locator('input[type=date]').fill('2026-03-16');
  await page.locator('.form input').first().fill('NQ practice');
  await page.getByRole('button', { name: 'Start replay' }).click();
  await page.waitForSelector('.legend', { timeout: 15000 });
  await page.evaluate(() => window.__fundedgym.replay.setSpeed(10));
  await pause(800);
  await startCapture();
  await pause(600);

  // Play the open.
  await clickOn(page.locator('.replay-bar .play'));
  await pause(3200);
  await clickOn(page.locator('.replay-bar .play'));
  await pause(400);

  // A year of data: the daily and weekly charts, then back to 1 minute.
  const tfButton = (tf) => page.locator('.tf-group button', { hasText: new RegExp(`^${tf}$`) });
  await clickOn(tfButton('D'));
  await pause(1300);
  await clickOn(tfButton('W'));
  await pause(1500);
  await clickOn(tfButton('1m'));
  await pause(700);

  // A fib retracement, then its settings (double-click).
  const pane = await page.locator('.chart').first().boundingBox();
  const at = (fx, fy) => ({ x: pane.x + pane.width * fx, y: pane.y + pane.height * fy });
  await clickOn(page.locator('.tool-wrap .tool[title^="Fib retracement"]'));
  const a = at(0.58, 0.2);
  const b = at(0.85, 0.6);
  await glide(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 25 });
  await page.mouse.up();
  await pause(900);
  const mid = at(0.72, 0.4);
  await glide(mid.x, mid.y);
  await pause(700); // a double-click right after finishing a drawing is ignored
  await page.mouse.dblclick(mid.x, mid.y);
  await page.waitForSelector('.drawing-settings');
  await pause(700);
  await clickOn(page.locator('.drawing-settings .ds-level').nth(9).locator('input[type=checkbox]'));
  await pause(500);
  await clickOn(page.locator('.drawing-settings').getByRole('button', { name: 'Ok' }));
  await page.keyboard.press('Escape');
  await pause(500);

  // Buy with the chart button (bracket from the order panel), let it play out.
  await clickOn(page.locator('.quick-trade .qt.buy'));
  await pause(900);
  await clickOn(page.locator('.replay-bar .play'));
  await pause(3500);
  await clickOn(page.locator('.replay-bar .play'));
  await page.keyboard.press('Shift+KeyF');
  await pause(400);

  // A few weeks of trades in a blink, then the results.
  await page.evaluate(async () => {
    const r = window.__fundedgym.replay;
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let id = 0;
    for (let s = 0; s < 18; s++) {
      await r.nextSession();
      for (let k = 0; k < 3; k++) {
        r.step(5 + Math.floor(rnd() * 20));
        const p = r.lastPrice;
        const long = rnd() < 0.56;
        if (r.act({ kind: 'order', id: `g${++id}`, side: long ? 'buy' : 'sell', type: 'market', qty: 1, sl: long ? p - 20 : p + 20, tp: long ? p + 40 : p - 40 })) continue;
        r.step(60);
        r.act({ kind: 'flatten' });
      }
    }
  });
  await pause(600);
  await clickOn(page.getByRole('button', { name: 'Results', exact: true }));
  await page.waitForSelector('.results-modal');
  await page.locator('.results-tabs .tab', { hasText: 'Overview' }).click();
  await pause(2200);
  await clickOn(page.locator('.results-tabs .tab', { hasText: 'Days' }));
  await pause(2000);
  await clickOn(page.locator('.results-tabs .tab', { hasText: 'Compare account types' }));
  await clickOn(page.locator('.whatif').getByRole('button', { name: 'Run' }));
  await page.waitForSelector('.whatif-table tbody tr', { timeout: 30000 });
  await pause(2500);
  await cdp.send('Page.stopScreencast');
} finally {
  await Promise.all(writes);
  await ctx.close();
  await browser.close();
}

// Each frame lasts until the next one was painted: a variable-rate list for ffmpeg's concat demuxer.
const list = path.join(frameDir, 'frames.txt');
const lines = [];
frames.forEach((f, i) => {
  const next = frames[i + 1]?.ts ?? f.ts + 1.5;
  lines.push(`file '${f.file.replace(/\\/g, '/')}'`, `duration ${Math.max(0.001, next - f.ts).toFixed(4)}`);
});
lines.push(`file '${frames.at(-1).file.replace(/\\/g, '/')}'`);
fs.writeFileSync(list, lines.join('\n'));
const seconds = frames.at(-1).ts + 1.5 - frames[0].ts;
console.log(`${frames.length} frames over ${seconds.toFixed(1)} s`);

const ff = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' });
const input = ['-f', 'concat', '-safe', '0', '-i', list];
fs.mkdirSync(mediaDir, { recursive: true });
for (const w of SIZES) {
  const mp4 = path.join(mediaDir, `demo-${w}.mp4`);
  // Screen recordings are mostly still: a low CRF keeps text sharp and costs little.
  ff([...input, '-vf', `fps=30,scale=${w}:-2:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', w >= 2560 ? '20' : '19', '-profile:v', 'high', '-movflags', '+faststart', '-an', mp4]);
  ff(['-i', mp4, '-frames:v', '1', '-q:v', '3', path.join(mediaDir, `demo-poster-${w}.jpg`)]);
  console.log(`${path.relative(root, mp4)}: ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
}
// README GIF: 960 px, 10 fps, a 128-colour palette per scene.
ff([...input, '-vf', 'fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle', '-loop', '0', outGif]);
console.log(`${path.relative(root, outGif)}: ${(fs.statSync(outGif).size / 1e6).toFixed(1)} MB`);
fs.rmSync(frameDir, { recursive: true, force: true });
