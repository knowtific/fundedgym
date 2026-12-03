/**
 * Puts the doc center's three fonts in docs/public/fonts (served as-is, so the pages can preload
 * them): Geist and Geist Mono from @fontsource-variable, and the cut-down Archivo for headings.
 * Runs before every docs build and dev server (see package.json).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dest = path.join(root, 'docs', 'public', 'fonts');
fs.mkdirSync(dest, { recursive: true });
for (const [from, name] of [
  [['node_modules', '@fontsource-variable', 'geist', 'files', 'geist-latin-wght-normal.woff2'], 'geist.woff2'],
  [['node_modules', '@fontsource-variable', 'geist-mono', 'files', 'geist-mono-latin-wght-normal.woff2'], 'geist-mono.woff2'],
  [['site', 'assets', 'fonts', 'archivo-display.woff2'], 'archivo-display.woff2'],
]) {
  fs.copyFileSync(path.join(root, ...from), path.join(dest, name));
}
