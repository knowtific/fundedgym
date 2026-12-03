/**
 * Documentation screenshots: drives a FRESH FundedGym (only the built-in DEMO data, no personal
 * sessions) through every feature and writes docs/images/*.png.
 *
 *   docker run -d --name fundedgym-docs -p 18788:8787 -e APP_PASSWORD=docs-capture -v /tmp/fg-docs:/data ghcr.io/knowtific/fundedgym:latest
 *   FG_URL=http://localhost:18788 APP_PASSWORD=docs-capture node scripts/docs/capture.mjs [out-dir]
 *
 * Never point it at an instance with real market data or your own sessions: the pictures are
 * published. Needs Chrome (CHROME_CHANNEL=msedge for Edge) and playwright-core.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const url = (process.env.FG_URL ?? 'http://localhost:18788').replace(/\/$/, '');
const pw = process.env.APP_PASSWORD ?? '';
const out = path.resolve(process.argv[2] ?? 'docs/images');
fs.mkdirSync(out, { recursive: true });
const auth = pw ? { authorization: 'Basic ' + Buffer.from('x:' + pw).toString('base64') } : {};
const api = async (p, init = {}) => (await fetch(url + p, { ...init, headers: { ...auth, ...(init.headers ?? {}) } })).json();

const symbols = await api('/api/symbols');
if (symbols.some((s) => s.symbol !== 'DEMO')) {
  console.error('This instance has real market data. Use a fresh one with only DEMO data (see the header).');
  process.exit(2);
}

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, httpCredentials: { username: 'x', password: pw } });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shots = [];
const shot = async (name, target) => {
  const file = path.join(out, `${name}.png`);
  await page.mouse.move(2, 2); // no hover leftovers
  await page.waitForTimeout(250);
  if (target && typeof target === 'object' && 'x' in target) await page.screenshot({ path: file, clip: target });
  else if (target) await page.locator(target).first().screenshot({ path: file });
  else await page.screenshot({ path: file });
  shots.push(name);
  console.log('shot', name);
};
const fg = (fn, arg) => page.evaluate(fn, arg);
const key = async (k) => {
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press(k);
  await page.waitForTimeout(150);
};
const indicator = async (search, label) => {
  await page.getByRole('button', { name: 'Indicators', exact: true }).click();
  await page.locator('.indicators-modal .search input').fill(search);
  await page.locator('.indicator-item', { hasText: label }).click();
  await page.waitForTimeout(300);
};

try {
  // ---- a session ----------------------------------------------------------------------------
  await page.goto(url);
  await page.waitForSelector('.modal');
  await page.locator('.tabs button', { hasText: 'New session' }).click();
  await page.locator('.form select').first().selectOption('DEMO');
  await page.locator('input[type=date]').fill('2026-03-16');
  await page.locator('.form input').first().fill('NQ practice');
  await shot('new-session', '.modal');
  await page.getByRole('button', { name: 'Start replay' }).click();
  await page.waitForSelector('.legend', { timeout: 15000 });
  // 45 minutes into the session.
  await fg(() => window.__fundedgym.replay.step(45));
  await page.waitForTimeout(500);
  await shot('workspace');
  await shot('replay-bar', '.replay-bar');

  // ---- indicators -------------------------------------------------------------------------
  await page.getByRole('button', { name: 'Indicators', exact: true }).click();
  await page.waitForSelector('.indicators-modal');
  await shot('indicators', '.indicators-modal');
  await page.keyboard.press('Escape');
  await indicator('opening', 'Opening Range');
  await indicator('09:29', 'Price at Time');
  await indicator('fair value', 'Fair Value Gaps');
  await page.waitForTimeout(400);
  await shot('levels');

  // ---- drawing tools ----------------------------------------------------------------------
  const pane = await page.locator('.chart').first().boundingBox();
  const at = (fx, fy) => ({ x: pane.x + pane.width * fx, y: pane.y + pane.height * fy });
  const shapes = await page.locator('.tool-wrap .tool').nth(4).boundingBox();
  await page.mouse.move(shapes.x + shapes.width / 2, shapes.y + shapes.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
  await page.locator('.flyout-item', { hasText: 'Rectangle' }).hover();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, 'drawing-tools.png'), clip: { x: 0, y: 30, width: 420, height: 640 } });
  shots.push('drawing-tools');
  await page.locator('.topbar .clock').click();
  // A fib retracement from the session high to the low, then its settings.
  await page.locator('.tool-wrap .tool[title^="Fib retracement"]').click();
  const a = at(0.62, 0.2);
  const b = at(0.86, 0.62);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.waitForTimeout(700); // a double-click right after finishing a drawing is ignored
  const mid = at(0.74, 0.41);
  await page.mouse.dblclick(mid.x, mid.y);
  await page.waitForSelector('.drawing-settings', { timeout: 3000 });
  await page.locator('.drawing-settings .ds-level').nth(9).locator('input[type=checkbox]').check(); // 1.618 on
  await shot('drawing-settings');
  await page.locator('.drawing-settings').getByRole('button', { name: 'Ok' }).click();
  // A trend line, selected: the style bar.
  await page.locator('.tool-wrap .tool[title^="Trend line"]').click();
  const t0 = at(0.1, 0.75);
  const t1 = at(0.45, 0.55);
  await page.mouse.move(t0.x, t0.y);
  await page.mouse.down();
  await page.mouse.move(t1.x, t1.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await shot('style-bar');
  await key('Escape');

  // ---- prop accounts (opened before trading, so the copier mirrors every trade) -----------------
  await page.locator('.account-head .tab', { hasText: 'Prop accounts' }).click();
  for (const id of ['apex-50k-intraday', 'topstep50', 'tradeify-lightning-50k']) {
    await page.locator('.props-bar select').first().selectOption(id);
    await page.locator('.inline-opt', { hasText: 'Auto-rebuy' }).locator('input').check();
    await page.locator('.inline-opt', { hasText: 'Auto-activate' }).locator('input').check();
    await page.getByRole('button', { name: 'Add account' }).click();
  }

  // ---- order panel: risk sizing and a trailing stop -----------------------------------------
  const ticket = page.locator('.ticket');
  await ticket.locator('select').selectOption('pts');
  await ticket.locator('input.num[aria-label="Stop loss"]').fill('20');
  await ticket.locator('input.num[aria-label="Take profit"]').fill('40');
  await ticket.getByRole('button', { name: 'Risk $' }).click();
  await ticket.getByLabel('Risk in dollars').fill('800');
  await ticket.locator('.mrow').nth(0).locator('input[type=checkbox]').check();
  await ticket.getByLabel('Break-even trigger').fill('20');
  await shot('order-panel', '.ticket');
  await key('Shift+KeyB');
  await fg(() => window.__fundedgym.replay.step(6));
  await page.waitForTimeout(400);
  await page.locator('.account-head .tab', { hasText: 'Positions' }).click();
  await shot('position');
  await shot('positions-table', '.account');
  await key('Shift+KeyF');

  // ---- a few weeks of trades, so the reports have something to show ---------------------------
  await ticket.getByRole('button', { name: 'Contracts' }).click();
  await ticket.locator('.mrow').nth(0).locator('input[type=checkbox]').uncheck();
  await fg(async () => {
    const r = window.__fundedgym.replay;
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let id = 0;
    for (let s = 0; s < 24; s++) {
      await r.nextSession();
      for (let k = 0; k < 3; k++) {
        r.step(4 + Math.floor(rnd() * 20));
        const p = r.lastPrice;
        const long = rnd() < 0.55;
        if (r.act({ kind: 'order', id: `d${++id}`, side: long ? 'buy' : 'sell', type: 'market', qty: 1, sl: long ? p - 20 : p + 20, tp: long ? p + 40 : p - 40 })) continue;
        r.step(60);
        r.act({ kind: 'flatten' });
      }
    }
  });
  await page.waitForTimeout(800);

  // The order panel off, so the accounts table has the full width.
  await page.getByRole('button', { name: 'Trade', exact: true }).click();
  await page.locator('.account-head .tab', { hasText: 'Prop accounts' }).click();
  await page.waitForTimeout(300);
  await shot('prop-accounts', '.account');
  await page.locator('.props-table tbody tr[data-account] .acct-cell').first().click();
  await page.waitForTimeout(300);
  await shot('prop-account-detail', '.account');
  await page.getByRole('button', { name: 'Account types…' }).click();
  await page.locator('.types-list .type-item', { hasText: /^50K LucidPro$/ }).click();
  await shot('account-types', '.types-modal');
  await page.locator('.types-modal .modal-head .icon-btn').click();
  await page.getByRole('button', { name: 'Trade', exact: true }).click();

  // ---- journal ---------------------------------------------------------------------------
  await page.locator('.account-head .tab', { hasText: 'History' }).click();
  await shot('history', '.account');
  // A winning trade (its P&L cell reads +$…).
  await page.locator('.account table.history tbody tr').filter({ hasText: /\+\$/ }).first().click();
  await page.waitForSelector('.journal-modal');
  await page.locator('.journal-modal textarea').fill('Waited for the pullback into the opening range low, entered on the reclaim. Took the full target.');
  for (const tag of ['a-setup', 'opening-range']) {
    await page.locator('.journal-modal input[aria-label="Add tags"]').fill(tag);
    await page.keyboard.press('Enter');
  }
  await page.locator('.journal-modal .stars button').nth(4).click();
  await page.locator('.journal-modal').getByRole('button', { name: 'Add chart screenshot' }).click();
  await page.waitForSelector('.journal-modal .shot img', { timeout: 5000 });
  await page.waitForTimeout(400);
  await shot('journal', '.journal-modal');
  await page.locator('.journal-modal').getByRole('button', { name: 'Save', exact: true }).click();

  // ---- results ---------------------------------------------------------------------------
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await page.waitForSelector('.results-modal');
  for (const [tab, name] of [
    ['Overview', 'results-overview'],
    ['Performance', 'results-performance'],
    ['Trades analysis', 'results-trades'],
    ['Days', 'results-days'],
    ['Time of day', 'results-time'],
  ]) {
    await page.locator('.results-tabs .tab', { hasText: tab }).click();
    await page.waitForTimeout(400);
    await shot(name, '.results-modal');
  }
  await page.locator('.results-tabs .tab', { hasText: 'Compare account types' }).click();
  await page.locator('.whatif').getByRole('button', { name: 'Run' }).click();
  await page.waitForSelector('.whatif-table tbody tr', { timeout: 30000 });
  await shot('results-compare', '.results-modal');
  await page.locator('.results-modal .modal-head .icon-btn').click();

  // ---- layouts, templates, data, shortcuts, sessions -----------------------------------------
  await page.getByTitle('Select layout').click();
  await page.locator('.popover.layouts .layout-btn').nth(1).click();
  await page.waitForTimeout(800);
  await shot('multi-chart');
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.locator('.templates-pop input').fill('NY open, 2 charts');
  await page.locator('.templates-pop').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(400);
  if (!(await page.locator('.templates-pop').count())) await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await shot('templates', { x: 380, y: 0, width: 520, height: 420 });
  await page.locator('.topbar .clock').click();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.waitForSelector('.data-modal');
  await page.waitForTimeout(400);
  await shot('data-window', '.data-modal');
  await page.locator('.data-modal .modal-head .icon-btn').click();
  await key('?');
  await shot('shortcuts', '.shortcuts-modal');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(2600); // autosave before the sessions list
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  await page.waitForSelector('.modal');
  await shot('sessions', '.modal');
  console.log(`\n${shots.length} screenshots in ${out}${errors.length ? `\nbrowser errors: ${errors.join(' | ')}` : ''}`);
} finally {
  await browser.close();
}
