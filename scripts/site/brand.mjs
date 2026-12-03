/**
 * Renders the brand images from site/brand/mark.svg and the Archivo font (run after a logo change):
 *
 *   site/brand/favicon-32.png, apple-touch-icon.png (180), icon-512.png
 *   site/brand/og.png                      1200x630 social preview card
 *   site/brand/logo-dark.png, logo-light.png  the lockup for the README (dark and light GitHub themes)
 *
 *   node scripts/site/brand.mjs        (needs Chrome, or CHROME_CHANNEL=msedge; and npm install)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../..', import.meta.url));
const brand = path.join(root, 'site', 'brand');
const mark = fs.readFileSync(path.join(brand, 'mark.svg'), 'utf8');
// Inlined as data: URLs, because a page made with setContent may not read file:// URLs.
const dataUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
const font = (pkg, file) => dataUrl(path.join(root, 'node_modules', pkg, 'files', file), 'font/woff2');
const fonts = `
@font-face { font-family: Archivo; font-weight: 100 900; font-stretch: 62% 125%; src: url(${font('@fontsource-variable/archivo', 'archivo-latin-standard-normal.woff2')}); }
@font-face { font-family: Geist; font-weight: 100 900; src: url(${font('@fontsource-variable/geist', 'geist-latin-wght-normal.woff2')}); }`;
const shot = dataUrl(path.join(root, 'docs', 'images', 'workspace.png'), 'image/png');

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' });
async function render(file, width, height, html, transparent = false) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><style>${fonts} html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;${transparent ? 'background:transparent' : ''}}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(brand, file), omitBackground: transparent });
  await page.close();
  console.log(`site/brand/${file}`);
}
const svgAt = (size) => mark.replace('<svg ', `<svg width="${size}" height="${size}" `);

for (const [file, size] of [['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-512.png', 512]]) {
  await render(file, size, size, svgAt(size), true);
}

const lockup = (color) => `<div style="display:flex;align-items:center;gap:26px;height:100%;padding:0 10px">${svgAt(150)}
  <span style="font:800 104px/1 Archivo;font-stretch:125%;letter-spacing:-0.02em;color:${color}">FundedGym</span></div>`;
await render('logo-dark.png', 1000, 170, lockup('#F3F5FB'), true);
await render('logo-light.png', 1000, 170, lockup('#0B0E18'), true);

await render(
  'og.png',
  1200,
  630,
  `<div style="position:relative;width:1200px;height:630px;background:#0B0E18;overflow:hidden;font-family:Geist">
    <div style="position:absolute;inset:0;background:radial-gradient(70% 70% at 15% 0%,rgba(212,255,58,.16),transparent 70%),radial-gradient(50% 60% at 100% 100%,rgba(255,138,61,.12),transparent 70%)"></div>
    <div style="position:absolute;left:72px;top:64px;display:flex;align-items:center;gap:18px">${svgAt(64)}
      <span style="font:800 40px/1 Archivo;font-stretch:125%;letter-spacing:-0.02em;color:#F3F5FB">FundedGym</span></div>
    <div style="position:absolute;left:72px;top:190px;width:560px;font:800 62px/1.02 Archivo;font-stretch:118%;letter-spacing:-0.025em;color:#F3F5FB">
      Practise futures the way <span style="color:#D4FF3A">prop firms</span> will judge you.</div>
    <div style="position:absolute;left:72px;bottom:64px;font:500 26px/1.4 Geist;color:#A7B0C6">Bar replay with prop-firm accounts. Open source.</div>
    <img src="${shot}" style="position:absolute;left:690px;top:150px;width:780px;border-radius:18px;border:2px solid #323C5E;box-shadow:0 40px 80px rgba(0,0,0,.6)">
  </div>`,
);
await browser.close();
