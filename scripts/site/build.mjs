/**
 * Builds the whole GitHub Pages site into _site/:
 *
 *   _site/index.html     the product page (site/index.html)
 *   _site/images/        screenshots (docs/images, DEMO data only)
 *   _site/media/         the demo video in three sizes (scripts/docs/demo-video.mjs)
 *   _site/assets/        self-hosted fonts and icons, so the page makes no third-party requests
 *   _site/docs/          the doc center (VitePress, built from docs/)
 *   _site/app/           the online demo: the real app, no server, nothing saved (apps/web, VITE_DEMO=1)
 *
 *   npm run site:build                  # for https://knowtific.github.io/fundedgym/
 *   SITE_BASE=/ npm run site:build      # for a custom domain at the root
 *   npm run site:preview                # serve _site at http://localhost:4173/fundedgym/
 *
 * SITE_URL is where the doc center's "Home" link points (default: the public site).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../..', import.meta.url));
const base = (process.env.SITE_BASE ?? '/fundedgym/').replace(/\/?$/, '/');
const out = path.join(root, '_site');
const from = (...p) => path.join(root, ...p);

console.log(`Building the doc center for ${base}docs/ …`);
execSync('npm run docs:build', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DOCS_BASE: `${base}docs/` },
});

console.log(`Building the online demo for ${base}app/ …`);
execSync('npm run build -w @fundedgym/engine', { cwd: root, stdio: 'inherit' });
execSync('npm run build:demo -w @fundedgym/web', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VITE_DEMO: '1', VITE_BASE: `${base}app/` },
});

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(from('site'), out, { recursive: true });
// The page plays site/media/*.mp4; the README's GIF stays with the docs (they keep their own copy).
fs.cpSync(from('docs', 'images'), path.join(out, 'images'), { recursive: true, filter: (p) => !p.endsWith('demo.gif') });
fs.cpSync(from('docs', '.vitepress', 'dist'), path.join(out, 'docs'), { recursive: true });
fs.cpSync(from('apps', 'web', 'dist-demo'), path.join(out, 'app'), { recursive: true });

const fonts = path.join(out, 'assets', 'fonts');
fs.mkdirSync(fonts, { recursive: true });
for (const [pkg, file] of [
  ['@fontsource-variable/geist', 'geist-latin-wght-normal.woff2'],
  ['@fontsource-variable/geist-mono', 'geist-mono-latin-wght-normal.woff2'],
]) {
  fs.copyFileSync(from('node_modules', pkg, 'files', file), path.join(fonts, file));
}
// Icons: <i class="ph ph-NAME" aria-hidden="true"></i> in the page becomes Phosphor's own SVG,
// inline (a few hundred bytes each instead of a 150 KB icon font).
const page = path.join(out, 'index.html');
const used = new Set();
const html = fs.readFileSync(page, 'utf8').replace(/<i class="ph ph-([a-z0-9-]+)"[^>]*><\/i>/g, (_, name) => {
  const file = from('node_modules', '@phosphor-icons', 'core', 'assets', 'regular', `${name}.svg`);
  if (!fs.existsSync(file)) throw new Error(`Unknown Phosphor icon "${name}"`);
  used.add(name);
  return fs.readFileSync(file, 'utf8').trim().replace('<svg ', '<svg class="svg" aria-hidden="true" focusable="false" ');
});
console.log(`Inlined ${used.size} icons: ${[...used].join(', ')}`);

// Screenshots: each <img src="images/x.png" width=W sizes=...> gets WebP copies at a few widths
// (never wider than the original) and a srcset, so a phone downloads a 480px WebP, not a 1440px PNG.
// The PNGs stay for the lightbox (full size, only on click).
const WIDTHS = [200, 400, 640, 960, 1280, 1600];
const made = new Map();
async function variants(file, natural) {
  if (made.has(file)) return made.get(file);
  const widths = [...new Set([...WIDTHS.filter((w) => w < natural), Math.min(natural, 1600)])];
  const src = path.join(out, 'images', file);
  const list = [];
  for (const w of widths) {
    const name = file.replace(/\.png$/, `-${w}.webp`);
    await sharp(src).resize({ width: w }).webp({ quality: 82, effort: 5 }).toFile(path.join(out, 'images', name));
    list.push([name, w]);
  }
  made.set(file, list);
  return list;
}
let withSrcset = html;
for (const m of html.matchAll(/<img src="images\/([a-z-]+\.png)" width="(\d+)"[^>]*>/g)) {
  const list = await variants(m[1], Number(m[2]));
  const fallback = (list.find(([, w]) => w >= 640) ?? list.at(-1))[0];
  const tag = m[0]
    .replace(`src="images/${m[1]}"`, `src="images/${fallback}" srcset="${list.map(([n, w]) => `images/${n} ${w}w`).join(', ')}"`);
  withSrcset = withSrcset.replace(m[0], tag);
}
console.log(`WebP sizes for ${made.size} screenshots`);
// The hero's still: each poster also as WebP (the page's largest paint on desktop).
for (const w of [1280, 1920, 2560]) {
  const jpg = path.join(out, 'media', `demo-poster-${w}.jpg`);
  if (fs.existsSync(jpg)) await sharp(jpg).webp({ quality: 84, effort: 5 }).toFile(jpg.replace(/\.jpg$/, '.webp'));
}
// And a 960 one for phones (the still is all they get: the video plays on wide screens only).
const poster = path.join(out, 'media', 'demo-poster-1280.jpg');
if (fs.existsSync(poster)) await sharp(poster).resize({ width: 960 }).webp({ quality: 84, effort: 5 }).toFile(path.join(out, 'media', 'demo-poster-960.webp'));

// Minify the page's own CSS and JS (not the JSON-LD block).
let minified = withSrcset.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => `<style>${esbuild.transformSync(css, { loader: 'css', minify: true }).code.trim()}</style>`);
minified = minified.replace(/<script>([\s\S]*?)<\/script>/g, (_, js) => `<script>${esbuild.transformSync(js, { loader: 'js', minify: true }).code.trim()}</script>`);
fs.writeFileSync(page, minified);

// Search engines: a sitemap for the product page (the docs have their own). No robots.txt: crawlers
// read it at the domain root, which a GitHub Pages project site does not own. Submit both sitemaps
// in Search Console instead.
const siteUrl = (process.env.SITE_URL ?? `https://knowtific.github.io${base}`).replace(/\/?$/, '/');
fs.writeFileSync(
  path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${siteUrl}</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>
</urlset>
`,
);

// GitHub Pages would otherwise run Jekyll, which drops files and folders starting with "_".
fs.writeFileSync(path.join(out, '.nojekyll'), '');

let files = 0;
let bytes = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
};
walk(out);
console.log(`Site ready in _site/: ${files} files, ${(bytes / 1e6).toFixed(1)} MB. Home ${base}, docs ${base}docs/`);
