/**
 * Browser smoke test: drives the real app like a person would.
 *
 *   FG_URL=http://localhost:8787 APP_PASSWORD=… node scripts/e2e/smoke.mjs [screenshot-dir]
 *
 * Needs a locally installed Chrome (CHROME_CHANNEL=chrome, default) or Edge (msedge). It
 * creates its own "e2e-…" session and deletes only that one. It never touches your sessions.
 */
import { chromium } from 'playwright-core';

const url = (process.env.FG_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const pw = process.env.APP_PASSWORD ?? '';
const out = process.argv[2];
const auth = pw ? { authorization: 'Basic ' + Buffer.from('x:' + pw).toString('base64') } : {};
const api = async (p, init = {}) => (await fetch(url + p, { ...init, headers: { ...auth, ...(init.headers ?? {}) } })).json();
const name = `e2e-${Date.now()}`;
let failures = 0;
const ok = (c, msg) => {
  if (!c) failures++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${msg}`);
};
const shot = async (page, file) => out && page.screenshot({ path: `${out}/${file}` });

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, httpCredentials: { username: 'x', password: pw } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

try {
  await page.goto(url);
  await page.waitForSelector('.modal');
  ok(true, 'the session dialog opens on load');
  await page.locator('.tabs button', { hasText: 'New session' }).click();
  const sym = await page.locator('.form select').first().inputValue();
  const months = (await api('/api/symbols')).find((s) => s.symbol === sym).months;
  await page.locator('input[type=date]').fill(`${months.at(-2)}-03`);
  await page.locator('.form input').first().fill(name);
  await page.getByRole('button', { name: 'Start replay' }).click();
  await page.waitForSelector('.legend', { timeout: 15000 });
  await page.waitForTimeout(800);
  ok((await page.locator('.modal').count()) === 0, 'a new session starts the replay');
  await shot(page, 'e2e-1-start.png');

  const pane = await page.locator('.chart').boundingBox();
  const at = (fx, fy) => ({ x: pane.x + pane.width * fx, y: pane.y + pane.height * fy });
  const axis = async () => {
    await page.mouse.move(pane.x + 5, 5); // no crosshair label in the shot
    await page.waitForTimeout(100);
    return (await page.screenshot({ clip: { x: pane.x, y: pane.y + pane.height - 28, width: pane.width - 80, height: 26 } })).toString('base64');
  };
  const drag = async (a, b) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 15 });
    await page.mouse.up();
  };

  const groupBtn = (title) => page.locator(`.tool-wrap .tool[title^="${title}"]`);
  const tl = groupBtn('Trend line (Alt+T)');
  await tl.click();
  ok(await tl.evaluate((b) => b.classList.contains('active')), 'the selected tool is highlighted in the left toolbar');
  const before = await axis();
  await drag(at(0.3, 0.3), at(0.6, 0.55));
  ok((await axis()) === before, 'press-and-drag with a tool draws and does NOT pan the chart');
  ok(await page.getByTitle('Cross (Esc)').evaluate((b) => b.classList.contains('active')), 'after drawing, the toolbar returns to the cursor');

  // Pick "Horizontal line" from the Lines group's flyout menu (TradingView-style groups).
  await page.locator('.tool-wrap').first().hover();
  await page.locator('.group-arrow').first().click();
  await page.locator('.flyout-item .fi-pick', { hasText: /^Horizontal line/ }).click();
  ok(await groupBtn('Horizontal line (Alt+H)').evaluate((b) => b.classList.contains('active')), 'picking a tool from a group menu selects it and shows it on the group button');
  await page.mouse.click(at(0.5, 0.2).x, at(0.5, 0.2).y);
  await groupBtn('Fib retracement (Alt+F)').click();
  await drag(at(0.7, 0.15), at(0.85, 0.6));
  await page.evaluate(() => window.__fundedgym.store.setTool('trendline'));
  await page.mouse.click(at(0.2, 0.7).x, at(0.2, 0.7).y);
  await page.mouse.move(at(0.4, 0.6).x, at(0.4, 0.6).y, { steps: 8 });
  await page.mouse.click(at(0.4, 0.6).x, at(0.4, 0.6).y); // click-click also works
  await shot(page, 'e2e-2-drawings.png');

  // Press and hold a group button: its menu opens and no tool is picked (TradingView behaviour).
  await page.keyboard.press('Escape');
  const shapes = page.locator('.tool-wrap .tool').nth(4);
  const sb = await shapes.boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
  const flyText = (await page.locator('.flyout').textContent()) ?? '';
  ok(flyText.includes('Rectangle') && (await page.evaluate(() => window.__fundedgym.store.tool)) === null, 'holding a group button opens its tools (Rectangle, …) without picking one');
  await page.keyboard.press('Escape');
  await page.locator('.topbar .clock').click(); // somewhere neutral: closes the menu
  await groupBtn('Fib retracement (Alt+F)').click({ button: 'right' });
  ok(((await page.locator('.flyout').textContent()) ?? '').includes('Gann box'), 'right-clicking a group button opens its tools too');
  await page.locator('.topbar .clock').click(); // somewhere neutral: closes the menu
  const pins = await page.locator('.tool-group.favorites .tool').evaluateAll((b) => b.map((x) => x.title.split(' (')[0]));
  ok(pins.join(',') === 'Horizontal line,Rectangle', `Horizontal line and Rectangle are pinned to the toolbar (${pins.join(', ')})`);
  await page.locator('.tool-group.favorites .tool').nth(1).click();
  ok((await page.evaluate(() => window.__fundedgym.store.tool)) === 'rect', 'the pinned Rectangle button picks the rectangle tool');
  await page.keyboard.press('Escape');
  await page.locator('.group-arrow').nth(4).click();
  await page.locator('.flyout-item', { hasText: 'Circle' }).locator('.fi-star').click();
  ok((await page.locator('.tool-group.favorites .tool').count()) === 3, 'the star in a group menu pins another tool');
  await page.locator('.flyout-item', { hasText: 'Circle' }).locator('.fi-star').click();
  await page.locator('.topbar .clock').click(); // somewhere neutral: closes the menu
  await shot(page, 'e2e-17-toolbar.png');

  // Double-click the fib: its Settings window (Style / Coordinates), as on TradingView.
  const fibAt = at(0.78, 0.375); // on the 0.5 level, halfway between its two points
  const fibState = () => page.evaluate(() => window.__fundedgym.store.drawings.find((d) => d.type === 'fib'));
  await page.mouse.dblclick(fibAt.x, fibAt.y);
  await page.waitForSelector('.drawing-settings', { timeout: 3000 }).catch(() => {});
  const ds = page.locator('.drawing-settings');
  ok((await ds.count()) === 1 && (await ds.locator('h2').textContent()) === 'Fib retracement', 'double-clicking a fib opens its settings window');
  const tabs = await ds.locator('.ds-tabs .tab').allTextContents();
  ok(tabs.join(',') === 'Style,Coordinates' && (await ds.locator('.ds-level').count()) === 15, `it has Style and Coordinates tabs and 15 Fibonacci levels to choose from (${tabs.join(', ')})`);
  await ds.locator('.ds-level').nth(3).locator('input[type=checkbox]').uncheck(); // 0.5 off
  await ds.getByLabel('Extend right').check();
  ok((await fibState()).levels?.[3].on === false && (await fibState()).extendRight === true, 'changes show on the chart at once (live preview)');
  await ds.getByRole('button', { name: 'Cancel' }).click();
  const afterCancel = await fibState();
  ok(!afterCancel.levels && !afterCancel.extendRight, 'Cancel puts the drawing back as it was');
  await page.mouse.dblclick(fibAt.x, fibAt.y);
  await page.waitForSelector('.drawing-settings');
  await ds.locator('.ds-level').nth(7).locator('input[type=checkbox]').check(); // 1.272 on (listed, off by default)
  await ds.locator('.ds-level').nth(7).locator('input.num').fill('1.5');
  await ds.getByLabel('Reverse').check();
  await shot(page, 'e2e-18-drawing-settings.png');
  await ds.locator('.ds-tabs .tab', { hasText: 'Coordinates' }).click();
  ok((await ds.locator('.ds-point').count()) === 2, 'Coordinates lists both points with price and time');
  await ds.getByRole('button', { name: 'Ok' }).click();
  const kept = await fibState();
  ok((await ds.count()) === 0 && kept.levels[7].on && kept.levels[7].value === 1.5 && kept.reverse === true, 'Ok keeps the new level (1.5) and the reversed fib');
  await page.keyboard.press('Escape');

  // Select the first trend line by clicking its middle, then Delete. Done before any
  // scrolling so the line is still where it was drawn on screen.
  const mine = () => api('/api/sessions').then((l) => l.find((s) => s.name === name));
  const a = at(0.3, 0.3);
  const b = at(0.6, 0.55);
  await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2);
  await shot(page, 'e2e-select.png');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(2600);
  ok((await mine())?.drawingCount === 3, 'click selects a drawing and Delete removes it (4 -> 3, autosaved)');


  await page.mouse.click(at(0.05, 0.9).x, at(0.05, 0.9).y);
  const before2 = await axis();
  await drag(at(0.45, 0.85), at(0.25, 0.85));
  ok((await axis()) !== before2, 'with no tool selected, dragging the chart pans it');
  await page.getByTitle('Scroll every chart to the latest bar').click();
  await page.waitForTimeout(300);

  for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowRight');
  const clock = await page.locator('.clock').textContent();
  await page.waitForTimeout(3000);
  ok((await mine())?.drawingCount === 3, 'autosave kept the 3 drawings after stepping');

  await page.reload();
  await page.waitForSelector('.modal');
  const row = page.locator('.session-list li', { hasText: name });
  ok((await row.count()) === 1, 'after reload the dialog lists the session');
  await row.getByRole('button', { name: 'Continue' }).click();
  await page.waitForSelector('.legend');
  await page.waitForTimeout(800);
  ok((await page.locator('.clock').textContent()) === clock, `resumed at the same bar (${clock})`);
  await shot(page, 'e2e-3-resumed.png');

  // ---- every drawing tool, through the real mouse controller ---------------------------------
  {
    page.on('dialog', (d) => d.accept('hello'));
    const tools = await page.evaluate(() => window.__fundedgym.tools);
    const before = await page.evaluate(() => window.__fundedgym.store.drawings.length);
    const failed = [];
    for (const t of tools) {
      const n0 = await page.evaluate(() => window.__fundedgym.store.drawings.length);
      await page.evaluate((type) => window.__fundedgym.store.setTool(type), t.type);
      const xs = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 0.82];
      const ys = [0.3, 0.6, 0.35, 0.65, 0.4, 0.7, 0.5];
      if (t.points === 'free') {
        await page.mouse.move(at(0.2, 0.3).x, at(0.2, 0.3).y);
        await page.mouse.down();
        for (let k = 1; k <= 10; k++) await page.mouse.move(at(0.2 + k * 0.03, 0.3 + (k % 2) * 0.05).x, at(0.2 + k * 0.03, 0.3 + (k % 2) * 0.05).y);
        await page.mouse.up();
      } else if (t.points === 'multi') {
        for (let k = 0; k < 3; k++) await page.mouse.click(at(xs[k], ys[k]).x, at(xs[k], ys[k]).y);
        await page.mouse.dblclick(at(xs[3], ys[3]).x, at(xs[3], ys[3]).y);
      } else {
        for (let k = 0; k < t.points; k++) {
          await page.mouse.move(at(xs[k], ys[k]).x, at(xs[k], ys[k]).y, { steps: 3 });
          await page.mouse.down();
          await page.mouse.up();
        }
      }
      await page.waitForTimeout(60);
      const n1 = await page.evaluate(() => window.__fundedgym.store.drawings.length);
      if (n1 !== n0 + 1) failed.push(`${t.type}(${n1 - n0})`);
      await page.evaluate(() => window.__fundedgym.store.setTool(null));
    }
    ok(failed.length === 0, `all ${tools.length} drawing tools can be drawn${failed.length ? ' — failed: ' + failed.join(', ') : ''}`);
    await shot(page, 'e2e-all-tools.png');
    // Remove what this check added, so later checks see the same chart as before.
    await page.evaluate((keep) => {
      const s = window.__fundedgym.store;
      s.setAll(s.drawings.slice(0, keep));
    }, before);
  }

  // ---- trading ----------------------------------------------------------------------------
  const tradingState = () => page.evaluate(() => window.__fundedgym.replay.snap.trading.state);
  await page.locator('.qt.buy').click();
  await page.waitForTimeout(200);
  const st1 = await tradingState();
  ok(st1.position?.side === 'long' && st1.position.qty >= 1, 'quick BUY opens a long position at market');
  ok(st1.position.sl !== null && st1.position.tp !== null, 'the order panel bracket (SL/TP) is attached');
  ok((await page.locator('.account-head .tab', { hasText: 'Positions 1' }).count()) === 1, 'the account panel shows the position');

  // Drag the stop-loss line up 3 points.
  const slY = async (price) => page.evaluate((p) => window.__fundedgym.chart.priceY(p), price);
  const chartBox = await page.locator('.chart').boundingBox();
  const y0 = await slY(st1.position.sl);
  const target = st1.position.sl + 3;
  const y1 = await slY(target);
  const x = chartBox.x + chartBox.width * 0.4;
  await page.mouse.move(x, chartBox.y + y0);
  await page.mouse.down();
  await page.mouse.move(x, chartBox.y + y1, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const st2 = await tradingState();
  ok(Math.abs(st2.position.sl - target) <= 0.5, `dragging the SL line moves the stop (${st1.position.sl} -> ${st2.position.sl})`);
  await shot(page, 'e2e-4-position.png');

  await page.getByRole('button', { name: 'Flatten' }).click();
  await page.waitForTimeout(200);
  const st3 = await tradingState();
  ok(st3.position === null && st3.trades.length === 1, 'Flatten closes the position into History');

  // Long position tool -> Place order
  // The forecasting group remembers its last-used tool (as TradingView does), so pick Long directly.
  await page.evaluate(() => window.__fundedgym.store.setTool('long'));
  const lp = at(0.55, 0.62);
  await page.mouse.click(lp.x, lp.y);
  await page.waitForSelector('.tool-bar', { timeout: 3000 });
  const btn = page.locator('.tool-bar button.place');
  const label = await btn.textContent();
  await btn.click();
  await page.waitForTimeout(200);
  const st4 = await tradingState();
  const placed = st4.orders.length === 1 || st4.position !== null;
  ok(placed, `the Long position tool places its order ("${label.trim()}")`);
  const o = st4.orders[0];
  ok(!o || (o.sl !== null && o.tp !== null), "the order carries the tool's stop and target");
  await shot(page, 'e2e-5-position-tool.png');

  // Cursor feedback on the (selected) position tool: up-down on stop/target, left-right on
  // the right edge, move on the body.
  const tool = await page.evaluate(() => {
    const fg = window.__fundedgym;
    const d = fg.store.drawings.find((x) => x.type === 'long');
    const g = fg.chart.geometryOf(d);
    return { handles: g.handles, body: g.body };
  });
  const cursorAt = async (q) => {
    await page.mouse.move(chartBox.x + q.x, chartBox.y + q.y, { steps: 3 });
    await page.waitForTimeout(80);
    return page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [chartBox.x + q.x, chartBox.y + q.y]);
  };
  const [hEntry, hStop, hTarget, hEdge] = tool.handles;
  const bodyPt = { x: (tool.body[0].x + tool.body[1].x) / 2, y: (hEntry.y + hTarget.y) / 2 };
  const cursors = { stop: await cursorAt(hStop), target: await cursorAt(hTarget), edge: await cursorAt(hEdge), body: await cursorAt(bodyPt) };
  ok(cursors.stop === 'ns-resize' && cursors.target === 'ns-resize', `resize cursor on the stop/target handles (${cursors.stop}, ${cursors.target})`);
  ok(cursors.edge === 'ew-resize', `left-right cursor on the right edge (${cursors.edge})`);
  ok(cursors.body === 'move', `move cursor on the body (${cursors.body})`);
  // While dragging the stop handle the cursor stays ns-resize.
  await page.mouse.move(chartBox.x + hStop.x, chartBox.y + hStop.y);
  await page.mouse.down();
  await page.mouse.move(chartBox.x + hStop.x, chartBox.y + hStop.y + 25, { steps: 5 });
  const during = await page.evaluate(() => document.documentElement.style.cursor);
  await page.mouse.up();
  ok(during === 'ns-resize', `the resize cursor stays while dragging (${during})`);

  // Right-click the position tool: the menu offers to place its order.
  const ordersBefore = (await tradingState()).orders.length;
  await page.mouse.click(chartBox.x + bodyPt.x, chartBox.y + bodyPt.y, { button: 'right' });
  await page.waitForSelector('.ctx-menu', { timeout: 2000 });
  const items = await page.locator('.ctx-menu button').allTextContents();
  ok(items.some((t) => t.startsWith('Place Buy')) && items.includes('Delete'), `right-click menu on the tool: ${items.join(' | ')}`);
  await page.locator('.ctx-menu button', { hasText: 'Place Buy' }).click();
  await page.waitForTimeout(200);
  const st5 = await tradingState();
  ok(st5.orders.length === ordersBefore + 1 || st5.position !== null, 'choosing "Place …" in the menu places the order');

  // Right-click an order line: Cancel order.
  const ord = st5.orders[st5.orders.length - 1];
  if (ord) {
    const oy = await slY(ord.price);
    await page.mouse.click(chartBox.x + chartBox.width * 0.15, chartBox.y + oy, { button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const orderItems = await page.locator('.ctx-menu button').allTextContents();
    await page.locator('.ctx-menu button', { hasText: 'Cancel order' }).click();
    await page.waitForTimeout(200);
    ok(orderItems.includes('Cancel order') && (await tradingState()).orders.length === st5.orders.length - 1, 'right-click an order line -> Cancel order');
  }

  // ---- multi-chart layout + step size ---------------------------------------------------------
  await page.getByTitle('Select layout').click();
  await page.getByTitle('2 side by side').click();
  await page.waitForTimeout(500);
  ok((await page.locator('.chart-cell').count()) === 2, 'the "2 side by side" layout shows two charts');
  // Make the right chart 1h: click it, then the 1h timeframe button.
  const right = await page.locator('.chart-cell').nth(1).boundingBox();
  await page.mouse.click(right.x + right.width * 0.5, right.y + 12);
  await page.locator('.tf-group button', { hasText: /^1h$/ }).click();
  await page.waitForTimeout(400);
  const tfs = await page.evaluate(() => window.__fundedgym.charts.map((c) => c.tf));
  ok(tfs[0] === '1m' && tfs[1] === '1h', `each chart has its own timeframe (${tfs.join(', ')})`);
  const lastOf = (i) => page.evaluate((k) => {
    const c = window.__fundedgym.charts[k];
    return c.book.candles.at(-1);
  }, i);
  const h1Before = await lastOf(1);
  await page.locator('.rb-field select').selectOption('5m');
  const clockBefore = await page.evaluate(() => window.__fundedgym.replay.snap.clock);
  await page.getByTitle('Forward one 5m step (→)').click();
  await page.waitForTimeout(200);
  const clockAfter = await page.evaluate(() => window.__fundedgym.replay.snap.clock);
  const m1Last = await lastOf(0);
  const h1After = await lastOf(1);
  ok(clockAfter - clockBefore >= 60_000 && clockAfter - clockBefore <= 5 * 60_000 && ((clockAfter / 60_000 + 1) % 5) === 0,
    `a 5m step lands on the close of the next 5m candle (+${(clockAfter - clockBefore) / 60_000} min)`);
  ok(m1Last.timestamp === clockAfter, 'the 1m chart shows the bar at the new clock');
  ok(h1After.timestamp !== h1Before.timestamp || h1After.volume > h1Before.volume, 'the 1h chart\'s candle formed further at the same time');
  await shot(page, 'e2e-6-layout.png');

  // ---- indicators (on the selected chart) -------------------------------------------------------
  const panes = () => page.evaluate(() => window.__fundedgym.chart.chart.panes().length);
  const panesBefore = await panes();
  await page.getByRole('button', { name: 'Indicators' }).click();
  await page.locator('.indicators-modal .search input').fill('relative strength');
  await page.locator('.indicator-item', { hasText: 'Relative Strength Index' }).click();
  await page.waitForTimeout(300);
  ok((await panes()) === panesBefore + 1, 'adding RSI from the Indicators dialog opens its own pane');
  const rsiRow = page.locator('.pane-legend .legend-row.study', { hasText: 'RSI 14' }).last();
  ok((await rsiRow.count()) === 1, 'the RSI legend sits in its pane ("RSI 14 close")');
  await rsiRow.hover();
  await rsiRow.getByTitle('Settings').click();
  const lenInput = page.locator('.settings-modal label.inline', { hasText: 'Length' }).locator('input');
  await lenInput.fill('7');
  await page.locator('.settings-modal').getByRole('button', { name: 'Ok' }).click();
  await page.waitForTimeout(300);
  ok((await page.locator('.pane-legend .legend-row.study', { hasText: 'RSI 7' }).count()) === 1, 'settings change the RSI length to 7');
  const rsi7 = page.locator('.pane-legend .legend-row.study', { hasText: 'RSI 7' }).last();
  await rsi7.hover();
  await rsi7.getByTitle('Remove').click();
  await page.waitForTimeout(300);
  ok((await panes()) === panesBefore, 'removing RSI closes its pane');

  await page.getByRole('button', { name: 'Indicators' }).click();
  await page.locator('.indicators-modal .search input').fill('session');
  await page.locator('.indicator-item', { hasText: 'Trading Sessions' }).click();
  await page.waitForTimeout(400);
  const boxes = await page.evaluate(() => window.__fundedgym.chart.sessionBoxes.map((b) => b.label));
  ok(boxes.length > 0 && boxes.some((l) => /Asia|London|New York/.test(l)), `Trading Sessions draws session boxes (${[...new Set(boxes)].join(', ')})`);
  const emaRow = page.locator('.chart-cell.active .legend .legend-row.study', { hasText: 'EMA 9' }).first();
  await emaRow.hover();
  await emaRow.getByTitle('Hide').click();
  await page.waitForTimeout(200);
  ok((await page.locator('.chart-cell.active .legend-row.study.hidden', { hasText: 'EMA 9' }).count()) === 1, 'the eye button hides an indicator');
  await shot(page, 'e2e-7-indicators.png');

  // ---- prop accounts + trade copier ---------------------------------------------------------------
  await page.locator('.account-head .tab', { hasText: 'Prop accounts' }).click();
  await page.locator('.props-bar select').first().selectOption('apex-50k-intraday');
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.locator('.props-bar select').first().selectOption('topstep50');
  await page.getByRole('button', { name: 'Add account' }).click();
  const rows = page.locator('.props-table tbody tr[data-account]');
  ok((await rows.count()) === 2, 'two prop accounts added (Apex + Topstep evaluations)');
  await rows.nth(1).locator('input.mult').fill('2');
  await page.evaluate(() => window.__fundedgym.replay.act({ kind: 'order', id: 'e2e-cp', side: 'buy', type: 'market', qty: 1 }));
  await page.waitForTimeout(200);
  ok((await rows.nth(0).textContent()).includes('Long 1') && (await rows.nth(1).textContent()).includes('Long 2'),
    'a base buy is copied into both accounts (×1 and ×2)');
  await rows.nth(0).locator('.switch').click();
  await page.locator('.account-head .flatten').click();
  await page.waitForTimeout(200);
  ok((await rows.nth(0).textContent()).includes('Long 1') && !(await rows.nth(1).textContent()).includes('Long'),
    'with copy switched off, the base flatten is not copied into that account');
  await rows.nth(0).locator('.acct-cell').click();
  ok((await page.locator('.prop-detail').textContent()).includes('trails intraday equity'), 'the account detail shows the firm rules and its log');
  await shot(page, 'e2e-8-prop-accounts.png');
  await page.waitForTimeout(2600); // autosave
  const savedAccts = (await api(`/api/sessions/${(await api('/api/sessions')).find((x) => x.name === name).id}`)).accounts ?? [];
  ok(savedAccts.length === 2 && savedAccts[1].multiplier === 2 && savedAccts[0].copy === false && savedAccts[0].actions.length === 1,
    'prop accounts, copy switches and copied actions are saved with the session');

  // ---- account types editor ----------------------------------------------------------------------
  await page.getByRole('button', { name: 'Account types…' }).click();
  await page.locator('.types-list .type-item', { hasText: '100K EOD' }).first().click();
  ok((await page.locator('.types-form').textContent()).includes('Scaling levels'), 'the Apex 100K EOD type shows its rules and scaling levels');
  await shot(page, 'e2e-10-account-types.png');
  await page.locator('.tf-head').getByRole('button', { name: 'Duplicate' }).click();
  await page.locator('.tf-name').fill(`${name} type`);
  await page.locator('.tf-field', { hasText: 'Profit target' }).locator('input').fill('4000');
  await page.locator('.types-modal').getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(400);
  const savedTypes = await api('/api/account-types');
  const myType = savedTypes.find((t) => t.name === `${name} type`);
  ok(myType && myType.target === 4000 && myType.custom === true, 'a duplicated, edited account type is saved on the server');
  // A firm's own type is editable in place (firms change rules), and resets to the firm's rules.
  const ltn = page.locator('.types-list .type-item', { hasText: '25K Lightning' });
  await ltn.click();
  ok((await page.locator('.types-form').textContent()).includes('help.tradeify.co'), 'Tradeify, Lucid and Topstep types are built in, with their sources');
  await page.locator('.tf-name').fill('e2e-edited Lightning 25K');
  await page.locator('.tf-field', { hasText: 'Evaluation fee' }).locator('input').fill('300');
  await page.locator('.types-modal').getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(400);
  const edited = (await api('/api/account-types')).find((t) => t.id === 'tradeify-lightning-25k');
  ok(edited?.evalFee === 300 && (await page.locator('.types-list .type-item.on .edited-badge').count()) === 1, 'editing a firm type saves your version under its id and marks it "edited"');
  await page.locator('.tf-head').getByRole('button', { name: "Reset to the firm's rules" }).click();
  await page.locator('.types-modal').getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(400);
  ok(!(await api('/api/account-types')).some((t) => t.id === 'tradeify-lightning-25k'), "Reset to the firm's rules removes your version");
  await page.locator('.types-modal .modal-head .icon-btn').click();
  const typeOptions = await page.locator('.props-bar select').first().locator('option').allTextContents();
  ok(typeOptions.includes(`${name} type`), 'the new account type is offered when adding an account');

  await page.locator('.props-bar select').first().selectOption(myType.id);
  await page.locator('.inline-opt', { hasText: 'Auto-rebuy' }).locator('input').check();
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.waitForTimeout(200);
  ok((await rows.count()) === 3 && (await rows.nth(2).textContent()).includes('auto'), 'an account of the custom type opens with auto-rebuy on');

  // ---- results report --------------------------------------------------------------------------
  await page.locator('.account-head .tab', { hasText: 'Summary' }).click();
  const summaryText = await page.locator('.summary').textContent();
  ok(summaryText.includes('Sharpe') && summaryText.includes('Win rate') && summaryText.includes('Trading days'), 'the Summary tab shows the headline metrics');
  await page.getByRole('button', { name: 'Full results report' }).click();
  await page.waitForSelector('.results-modal');
  await page.locator('.results-tabs .tab', { hasText: 'Overview' }).click();
  const tiles = await page.locator('.rtile').count();
  const baseTrades = Number(/\((\d+) trade/.exec(await page.locator('.results-src option').first().textContent())?.[1] ?? 0);
  ok(baseTrades > 0 && tiles >= 8 && (await page.locator('.rchart .eq-line').count()) === 1,
    `the report shows metric tiles and the equity curve (${baseTrades} base trades, ${tiles} tiles)`);
  await page.locator('.rchart svg').first().hover({ position: { x: 400, y: 100 } });
  ok((await page.locator('.rtip').count()) === 1, 'hovering the equity curve shows the trade');
  await shot(page, 'e2e-11-results-overview.png');
  await page.locator('.results-tabs .tab', { hasText: 'Performance' }).click();
  const perf = await page.locator('.perf').textContent();
  ok(perf.includes('Percent profitable') && perf.includes('Sortino ratio') && perf.includes('Max consecutive losses'), 'the Performance tab has the All / Long / Short table');
  await page.locator('.results-tabs .tab', { hasText: 'Trades analysis' }).click();
  ok((await page.locator('.results-body').textContent()).includes('How trades ended'), 'the Trades analysis tab shows exits and best / worst trades');
  await page.locator('.results-tabs .tab', { hasText: 'Days' }).click();
  ok((await page.locator('.rcal .day.pos, .rcal .day.neg, .rcal .day.flat').count()) >= 1, 'the Days tab shows the calendar');
  await shot(page, 'e2e-12-results-days.png');
  await page.locator('.results-tabs .tab', { hasText: 'Time of day' }).click();
  await page.waitForSelector('.rchart .bar', { timeout: 3000 }).catch(() => {});
  ok((await page.locator('.rchart .bar').count()) >= 2, 'the Time of day tab shows net by hour and weekday');
  await page.locator('.results-src').selectOption({ index: 2 });
  await page.locator('.results-tabs .tab', { hasText: 'Performance' }).click();
  ok((await page.locator('.perf').textContent()).includes('Payouts − fees'), 'a prop account can be chosen and shows payouts and fees');

  // ---- compare account types ---------------------------------------------------------------------
  await page.locator('.results-tabs .tab', { hasText: 'Compare account types' }).click();
  await page.locator('.whatif').getByRole('button', { name: 'Run' }).click();
  await page.waitForSelector('.whatif-table tbody tr', { timeout: 15000 });
  const cmpRows = await page.locator('.whatif-table tbody tr').count();
  ok(cmpRows === typeOptions.length, `the comparison replays the trades through every account type (${cmpRows} rows)`);
  await shot(page, 'e2e-9-compare.png');
  await page.locator('.results-modal .modal-head .icon-btn').click();

  // ---- trade management: keyboard trading, risk sizing, break-even / trailing stop ------------------
  const acct = () => page.evaluate(() => window.__fundedgym.replay.snap.trading.state);
  const key = async (k) => {
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.keyboard.press(k);
    await page.waitForTimeout(150);
  };
  await key('Shift+KeyF');
  ok(!(await acct()).position && (await acct()).orders.length === 0, 'Shift+F flattens (position closed, orders cancelled)');
  const ticketEl = page.locator('.ticket');
  await ticketEl.locator('select').selectOption('pts');
  await ticketEl.locator('input.num[aria-label="Stop loss"]').fill('25');
  await ticketEl.getByRole('button', { name: 'Risk $' }).click();
  await ticketEl.getByLabel('Risk in dollars').fill('1000');
  const sizeText = await ticketEl.locator('.size-out').textContent();
  ok(sizeText.startsWith('2 contracts') && sizeText.includes('risk $1,000'), `risk sizing: $1,000 at a 25-point stop is 2 NQ contracts ("${sizeText}")`);
  await ticketEl.locator('.mrow').nth(1).locator('input[type=checkbox]').check();
  await ticketEl.getByLabel('Trailing distance').fill('10');
  await key('Shift+KeyB');
  let pos = (await acct()).position;
  ok(pos?.side === 'long' && pos.qty === 2 && pos.trail?.distance === 10 && pos.stopKind === 'trail' && Math.abs(pos.sl - (pos.avg - 10)) <= 0.5,
    `Shift+B buys the risk-sized quantity with a 10-point trailing stop (qty ${pos?.qty}, stop ${pos?.sl}, avg ${pos?.avg})`);
  const copied = await page.evaluate(() => window.__fundedgym.replay.snap.accounts.filter((a) => a.copy && a.status === 'active' && a.position));
  if (copied.length) ok(copied.every((a) => a.position.trail?.distance === 10), `the copier mirrors the trailing stop into ${copied.length} prop account(s)`);
  await page.locator('.account .tab', { hasText: 'Positions' }).click();
  ok((await page.locator('.account td.actions button.on', { hasText: 'Trailing' }).count()) === 1, 'the positions table shows the trailing stop');
  await shot(page, 'e2e-13-trade-management.png');
  const firstSl = pos.sl;
  for (let i = 0; i < 15 && (await acct()).position; i++) await key('ArrowRight');
  const after = await acct();
  ok(after.position ? after.position.sl >= firstSl : ['trail', 'tp'].includes(after.trades.at(-1)?.exitReason),
    after.position ? `the trailing stop only moves up (${firstSl} → ${after.position.sl})` : `the trade ended by its trailing stop (${after.trades.at(-1)?.exitReason})`);
  if (!after.position) await key('Shift+KeyB');
  await key('Shift+KeyT');
  ok((await acct()).position?.trail === null, 'Shift+T stops trailing');
  await key('Shift+KeyE');
  const be = (await acct()).position;
  const toastText = (await page.locator('.toast').textContent().catch(() => '')) ?? '';
  ok(be?.stopKind === 'be' || /break-even/.test(toastText), `Shift+E moves the stop to break-even or says why not ("${toastText}")`);
  await key('Shift+KeyC');
  ok(!(await acct()).position, 'Shift+C closes the position');
  await ticketEl.locator('.check.hotkeys input').uncheck();
  await key('Shift+KeyB');
  ok(!(await acct()).position, 'with keyboard trading off, Shift+B does nothing');
  await ticketEl.locator('.check.hotkeys input').check();
  await ticketEl.getByRole('button', { name: 'Contracts' }).click();
  await ticketEl.locator('.mrow').nth(1).locator('input[type=checkbox]').uncheck();
  await key('?');
  const sc = page.locator('.shortcuts-modal');
  ok((await sc.count()) === 1 && (await sc.textContent()).includes('Shift + B'), '"?" opens the keyboard shortcuts');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  ok((await sc.count()) === 0, 'Escape closes the shortcuts list');

  // ---- Phase 4: levels, imported signals, journal, CSV export, templates, data -------------------
  const addIndicator = async (search, label) => {
    await page.getByRole('button', { name: 'Indicators', exact: true }).click();
    await page.locator('.indicators-modal .search input').fill(search);
    await page.locator('.indicator-item', { hasText: label }).click();
    await page.waitForTimeout(300);
  };
  await addIndicator('opening', 'Opening Range');
  await addIndicator('09:29', 'Price at Time');
  await addIndicator('fair value', 'Fair Value Gaps');
  await addIndicator('roll', 'Contract Roll Days');
  const legendText = await page.locator('.chart-cell.active .legend').textContent();
  ok(['OR 09:30 15m', 'At 09:29', 'FVG', 'Rolls'].every((t) => legendText.includes(t)), 'opening range, 09:29 price, FVG and roll-day indicators are on the chart');
  const fvgCount = await page.evaluate(() => window.__fundedgym.chart.sessionBoxes.filter((b) => !b.vline && b.label === '').length);
  ok(fvgCount > 0, `fair value gaps are shaded (${fvgCount})`);
  const tfBefore = await page.locator('.tf-group .tb.active').textContent();
  await page.locator('.tf-group .tb', { hasText: /^D$/ }).click();
  await page.waitForTimeout(600);
  const rolls = await page.evaluate(() => window.__fundedgym.chart.sessionBoxes.filter((b) => b.vline).map((b) => b.label));
  ok(rolls.length > 0 && rolls.every((l) => /^Roll [HMUZ]\d\d → [HMUZ]\d\d$/.test(l)), `roll days are marked on the daily chart (${rolls.slice(-2).join(', ')})`);
  await page.locator('.tf-group .tb', { hasText: new RegExp(`^${tfBefore}$`) }).click();
  await page.waitForTimeout(400);

  // Signals in the next few minutes, uploaded as a CSV; they must stay hidden until the replay gets there.
  const clock0 = await page.evaluate(() => window.__fundedgym.replay.snap.clock);
  const sigCsv = `direction,signal_time,entry_price\nLong,${new Date(clock0 + 2 * 60_000).toISOString()},\nShort,${new Date(clock0 + 4 * 60_000).toISOString()},\n`;
  await fetch(`${url}/api/signals/e2e-signals.csv`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'text/csv' }, body: sigCsv });
  await addIndicator('signals', 'Imported Signals');
  ok((await page.locator('.settings-modal').count()) === 1, 'adding Imported Signals asks for the file');
  await page.locator('.settings-modal select[aria-label="Signals file"] option', { hasText: 'e2e-signals.csv' }).waitFor({ state: 'attached' });
  await page.locator('.settings-modal select[aria-label="Signals file"]').selectOption('e2e-signals.csv');
  await page.locator('.settings-modal').getByRole('button', { name: 'Ok' }).click();
  await page.waitForTimeout(500);
  const marks = () => page.evaluate(() => window.__fundedgym.chart.signalMarks.length);
  ok((await marks()) === 0, 'imported signals after the replay clock are not shown');
  for (let i = 0; i < 10 && (await page.evaluate(() => window.__fundedgym.replay.snap.clock)) < clock0 + 4 * 60_000; i++) await key('ArrowRight');
  await page.waitForTimeout(400);
  ok((await marks()) === 2, `once the replay reaches them, both signals are drawn (${await marks()})`);
  await shot(page, 'e2e-14-levels-signals.png');

  // Journal a trade: note, tag, rating, a chart screenshot.
  await page.locator('.account .tab', { hasText: 'History' }).click();
  await page.locator('.account table.history tbody tr').first().click();
  await page.waitForSelector('.journal-modal');
  await page.locator('.journal-modal textarea').fill('e2e note: waited for the retest');
  await page.locator('.journal-modal input[aria-label="Add tags"]').fill('e2e-tag');
  await page.keyboard.press('Enter');
  await page.locator('.journal-modal .stars button').nth(3).click();
  await page.locator('.journal-modal').getByRole('button', { name: 'Add chart screenshot' }).click();
  await page.waitForSelector('.journal-modal .shot img', { timeout: 5000 });
  await shot(page, 'e2e-15-journal.png');
  await page.locator('.journal-modal').getByRole('button', { name: 'Save', exact: true }).click();
  ok((await page.locator('.account table.history .jcell', { hasText: '#e2e-tag' }).count()) === 1, 'the journal entry shows in the trade history (tag, rating, screenshot)');
  await page.waitForTimeout(2600); // autosave
  const savedJournal = (await api(`/api/sessions/${(await api('/api/sessions')).find((x) => x.name === name).id}`)).journal ?? {};
  const je = Object.values(savedJournal)[0];
  const shotRes = je?.shots?.[0] ? await fetch(`${url}/api/shots/${je.shots[0]}`, { headers: auth }) : null;
  ok(je?.note?.includes('retest') && je.rating === 4 && shotRes?.status === 200 && shotRes.headers.get('content-type') === 'image/png', 'the journal and its screenshot are saved on the server');

  // CSV exports.
  const download = async (click) => {
    const [d] = await Promise.all([page.waitForEvent('download'), click()]);
    return { name: d.suggestedFilename(), text: await (await import('node:fs')).promises.readFile(await d.path(), 'utf8') };
  };
  const hist = await download(() => page.locator('.history-bar').getByRole('button', { name: 'Export CSV' }).click());
  ok(hist.text.startsWith('trade,side,qty,entry_time_utc') && hist.text.includes('e2e-tag') && hist.name.endsWith('-trades.csv'), `History → Export CSV downloads the trades with journal notes (${hist.name})`);
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await page.locator('.results-tabs .tab', { hasText: 'Overview' }).click();
  const rep = await download(() => page.locator('.export-btns').getByRole('button', { name: 'Report CSV' }).click());
  ok(rep.text.includes('Metric,All,Long,Short') && rep.text.includes('Sharpe') && rep.text.includes('Trading day,Trades,Wins,Net,Cumulative'), 'Results → Report CSV has the metrics and every trading day');
  await page.locator('.results-modal .modal-head .icon-btn').click();

  // Layout templates.
  const cells = () => page.locator('.chart-cell').count();
  const cellsSaved = await cells();
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.locator('.templates-pop input').fill('e2e-tpl');
  await page.locator('.templates-pop').getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(400);
  ok((await api('/api/templates')).layouts.some((t) => t.name === 'e2e-tpl'), 'the current layout is saved as a template on the server');
  await page.getByTitle('Select layout').click();
  await page.locator('.popover.layouts .layout-btn').first().click();
  await page.waitForTimeout(300);
  const cellsOne = await cells();
  if (!(await page.locator('.templates-pop').count())) await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.locator('.templates-pop .tp-apply', { hasText: 'e2e-tpl' }).click();
  await page.waitForTimeout(500);
  ok(cellsOne === 1 && (await cells()) === cellsSaved, `applying the template restores the layout (${cellsSaved} → 1 → ${await cells()} charts)`);

  // Data window (never saves a Databento key: that is the owner's).
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.waitForSelector('.data-modal');
  await page.waitForTimeout(400);
  const dataText = await page.locator('.data-modal').textContent();
  ok(dataText.includes('Bars on this server') && dataText.includes('Download bars from Databento') && dataText.includes('e2e-signals.csv'), 'the Data window lists bars, the Databento download and signal files');
  await shot(page, 'e2e-16-data.png');
  await page.locator('.data-modal .modal-head .icon-btn').click();

  ok(errors.length === 0, `no browser errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
  const s = (await api('/api/sessions')).find((x) => x.name === name);
  if (s) await api(`/api/sessions/${s.id}`, { method: 'DELETE' });
  // Remove only the account types this run created.
  const types = await api('/api/account-types');
  if (Array.isArray(types) && types.some((t) => t.name?.startsWith('e2e-'))) {
    await api('/api/account-types', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(types.filter((t) => !t.name?.startsWith('e2e-'))) });
  }
  // And the signals file and layout templates it made (the session's screenshots went with it).
  await api('/api/signals/e2e-signals.csv', { method: 'DELETE' }).catch(() => {});
  const tpl = await api('/api/templates').catch(() => null);
  if (tpl?.layouts?.some((t) => t.name?.startsWith('e2e-'))) {
    await api('/api/templates', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...tpl, layouts: tpl.layouts.filter((t) => !t.name?.startsWith('e2e-')) }) });
  }
  await browser.close();
}
process.exit(failures ? 1 : 0);
