/**
 * Serves the built site (_site/) the way GitHub Pages does: under SITE_BASE, with
 * extension-less URLs resolving to .html, and the doc center's 404 page.
 *
 *   npm run site:build && npm run site:preview     # http://localhost:4173/fundedgym/
 *   PORT=8080 HOST=0.0.0.0 npm run site:preview
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../_site', import.meta.url));
const base = (process.env.SITE_BASE ?? '/fundedgym/').replace(/\/?$/, '/');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain',
};

if (!fs.existsSync(dir)) {
  console.error('No _site/ yet: run "npm run site:build" first.');
  process.exit(1);
}

function find(urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '');
  const p = path.resolve(dir, rel);
  if (!p.startsWith(dir)) return null; // no ../ out of the site
  for (const c of [p, `${p}.html`, path.join(p, 'index.html')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === base.slice(0, -1)) {
      res.writeHead(301, { location: base });
      return res.end();
    }
    if (url.pathname === '/') {
      res.writeHead(302, { location: base });
      return res.end();
    }
    if (!url.pathname.startsWith(base)) {
      // Like GitHub Pages for a project site: the rest of the domain is not ours (e.g. /robots.txt).
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    const file = find(url.pathname.slice(base.length));
    const status = file ? 200 : 404;
    const body = file ?? path.join(dir, 'docs', '404.html');
    res.writeHead(status, { 'content-type': types[path.extname(body)] ?? 'application/octet-stream' });
    fs.createReadStream(body).pipe(res);
  })
  .listen(port, host, () => console.log(`Site preview: http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${base}`));
