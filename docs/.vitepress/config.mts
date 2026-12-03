/**
 * The doc center as a website (VitePress), built from the same Markdown files in docs/.
 *
 *   npm run docs:dev       # preview with live reload: http://localhost:5174/fundedgym/docs/
 *   npm run docs:build     # static site in docs/.vitepress/dist
 *   npm run docs:preview   # serve the built site
 *
 * Published to GitHub Pages by .github/workflows/docs.yml as part of the whole site
 * (scripts/site/build.mjs): the product page at https://knowtific.github.io/fundedgym/ and
 * this doc center at https://knowtific.github.io/fundedgym/docs/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitepress';

/** Width and height of a PNG from its header, so pictures keep their space while loading. */
function pngSize(file: string): [number, number] | null {
  try {
    const b = fs.readFileSync(file);
    return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
  } catch {
    return null;
  }
}

const repo = 'https://github.com/knowtific/fundedgym';
// The product page this doc center belongs to (its "Home" link).
const site = process.env.SITE_URL ?? 'https://knowtific.github.io/fundedgym/';
const base = process.env.DOCS_BASE ?? '/fundedgym/docs/';

export default defineConfig({
  title: 'FundedGym',
  description: 'Bar-replay backtester for futures with prop-firm accounts and a trade copier',
  // The doc center lives under /<repo>/docs/ on GitHub Pages; scripts/site/build.mjs sets DOCS_BASE.
  base,
  // The brand is dark; readers can still switch to light.
  appearance: 'dark',
  // Page paths are relative to the docs' own root.
  sitemap: { hostname: `${site}docs/` },
  lang: 'en-US',
  cleanUrls: true,
  lastUpdated: false,
  // docs/README.md is the home page of the site.
  rewrites: { 'README.md': 'index.md' },
  markdown: {
    // Every picture gets its real width and height (no jump while it loads) and loads lazily.
    config(md) {
      const image = md.renderer.rules.image!;
      md.renderer.rules.image = (tokens, idx, options, env, self) => {
        const t = tokens[idx];
        const src = t.attrGet('src') ?? '';
        if (!/^https?:/.test(src)) {
          const size = pngSize(path.resolve('docs', path.dirname(env.relativePath ?? ''), src));
          if (size) {
            t.attrSet('width', String(size[0]));
            t.attrSet('height', String(size[1]));
          }
          // Opens full size in a modal when clicked (theme/lightbox.ts); focusable, so Enter works too.
          t.attrSet('data-zoom', '');
          t.attrSet('tabindex', '0');
        }
        t.attrSet('loading', 'lazy');
        t.attrSet('decoding', 'async');
        return image(tokens, idx, options, env, self);
      };
    },
  },
  // http://localhost:8787 in the instructions is the reader's own machine, not a page of this site.
  ignoreDeadLinks: [/^https?:\/\/localhost(:\d+)?/],
  head: [
    ['meta', { name: 'theme-color', content: '#0B0E18' }],
    ['link', { rel: 'icon', href: `${base}mark.svg`, type: 'image/svg+xml' }],
    ['link', { rel: 'preload', href: `${base}fonts/geist.woff2`, as: 'font', type: 'font/woff2', crossorigin: '' }],
    ['link', { rel: 'preload', href: `${base}fonts/archivo-display.woff2`, as: 'font', type: 'font/woff2', crossorigin: '' }],
    ['meta', { property: 'og:image', content: `${site}brand/og.png` }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],
  themeConfig: {
    siteTitle: 'FundedGym',
    logo: { src: '/mark.svg', alt: '', width: 24, height: 24 },
    nav: [
      { text: 'Home', link: site, target: '_self' },
      { text: 'Get started', link: '/getting-started/install-docker' },
      { text: 'Guides', link: '/guides/replay-and-charts' },
      { text: 'Configuration', link: '/configuration' },
      { text: 'Live demo', link: `${site}app/`, target: '_self' },
    ],
    sidebar: [
      {
        text: 'Getting started',
        items: [
          { text: 'Install with Docker', link: '/getting-started/install-docker' },
          { text: 'Install from source', link: '/getting-started/install-from-source' },
          { text: 'Your first session', link: '/getting-started/first-session' },
          { text: 'Getting market data', link: '/getting-started/market-data' },
        ],
      },
      {
        text: 'Features',
        items: [
          { text: 'Sessions', link: '/guides/sessions' },
          { text: 'Replay and charts', link: '/guides/replay-and-charts' },
          { text: 'Drawing tools', link: '/guides/drawing-tools' },
          { text: 'Indicators', link: '/guides/indicators' },
          { text: 'Trading', link: '/guides/trading' },
          { text: 'Prop accounts and the copier', link: '/guides/prop-accounts' },
          { text: 'Account types', link: '/guides/account-types' },
          { text: 'Results', link: '/guides/results' },
          { text: 'Trade journal', link: '/guides/journal' },
          { text: 'Templates', link: '/guides/templates' },
          { text: 'The Data window', link: '/guides/data-window' },
          { text: 'Keyboard shortcuts', link: '/guides/keyboard-shortcuts' },
        ],
      },
      {
        text: 'Running it',
        items: [
          { text: 'Configuration', link: '/configuration' },
          { text: 'Upgrading', link: '/operations/upgrade' },
          { text: 'Backup and restore', link: '/operations/backup-restore' },
          { text: 'Troubleshooting', link: '/operations/troubleshooting' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Data format', link: '/data-format' },
          { text: 'Built-in account types', link: '/reference/account-types' },
          { text: 'Supported futures', link: '/reference/futures' },
          { text: 'Prop rules parity', link: '/prop-parity' },
          { text: 'Apex rules', link: '/apex-rules' },
          { text: 'Development', link: '/development' },
          { text: 'Documentation plan', link: '/documentation-plan' },
        ],
      },
    ],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: repo }],
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    outline: { level: [2, 3] },
    footer: {
      message: 'Apache 2.0. A practice tool, not trading advice. Not affiliated with any prop firm, exchange or data vendor.',
      copyright: 'Made by <a href="https://knowtific.com.au">Knowtific</a>',
    },
  },
});
