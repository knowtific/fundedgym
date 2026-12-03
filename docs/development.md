# Development

## Layout

```
packages/engine   pure TypeScript: bars, aggregation, indicators, levels, the trading account,
                  prop-firm rules (prop.ts, firms.ts), results statistics (stats.ts)
apps/server       Hono API: bars, sessions, account types, templates, screenshots, signals,
                  Databento, the CSV importer CLI
apps/web          React + Lightweight Charts: replay controller, charts, drawing tools, UI
scripts/e2e       browser smoke test (Playwright)
scripts/parity    prop rules checked against an independent Python simulator
scripts/docs      documentation screenshots, the demo video and GIF
scripts/docker    publish and test the Docker image
scripts/site      build and preview the GitHub Pages site; brand images; the display font
site              the product page (index.html), brand/ (logo, icons, social card), media/ (demo video)
install.sh        the installer (Linux, macOS); install.ps1 for Windows
docs              this documentation
```

The engine runs in the browser: the server only stores and serves data.

## Everyday commands

```bash
npm install
npm run dev          # engine watch + API + Vite on http://localhost:5173
npm test             # unit tests (Vitest): engine, server, web
npm run typecheck
npm run build && npm run serve
```

Without `APP_PASSWORD` the server answers only to `localhost`, `127.0.0.1` and `[::1]`, so opening
the dev server from another machine needs `APP_PASSWORD` set.

## Security checks

The server's protections (password lockout, cross-site request refusal, the localhost-only rule,
browser headers) are small middlewares in `apps/server/src/security.ts`, each tested in
`apps/server/test/security.test.ts`. Upload limits are set in `apps/server/src/index.ts`.
`scripts/docker/test-image.sh` checks them again on a built image. API clients must send
`Content-Type: application/json` (`text/csv` for signals, `image/png` for screenshots) on every
POST, PUT and DELETE that has a body.

## Browser smoke test

Drives the real app in Chrome: sessions, drawing tools, trading, prop accounts, results,
journal, templates, data. It creates its own `e2e-…` session and deletes only what it created.

```bash
FG_URL=http://localhost:8787 APP_PASSWORD=… node scripts/e2e/smoke.mjs [screenshot-dir]
```

## Prop rules parity

`scripts/parity/run_prop_firms.py` runs synthetic trade streams through a reference Python
simulator; `apps/web/test/propParity.test.ts` replays them through FundedGym and requires the
same results. See [Prop rules parity](prop-parity.md).

## Screenshots, the demo video and GIF

All pictures in these docs are generated from a **fresh** FundedGym with only the DEMO data
(never real market data: it must not be published):

```bash
docker run -d --name fundedgym-docs -p 18788:8787 -e APP_PASSWORD=docs-capture -v /tmp/fg-docs:/data ghcr.io/knowtific/fundedgym:latest
FG_URL=http://localhost:18788 APP_PASSWORD=docs-capture node scripts/docs/capture.mjs docs/images
FG_URL=http://localhost:18788 APP_PASSWORD=docs-capture node scripts/docs/demo-video.mjs    # needs Chrome and ffmpeg (libx264)
node scripts/docs/account-types.mjs > docs/reference/account-types.md                                 # after npm run build
docker rm -f fundedgym-docs
```

Both scripts refuse to run against an instance that has real symbols.

## The website (GitHub Pages)

The public site has two parts, built together into `_site/`:

| URL | Source |
| --- | --- |
| https://knowtific.github.io/fundedgym/ | `site/index.html`: one static page, no build step, screenshots from `docs/images` |
| https://knowtific.github.io/fundedgym/docs/ | `docs/`, turned into HTML by [VitePress](https://vitepress.dev) (`docs/.vitepress/config.mts`) |

```bash
npm run docs:dev        # edit the docs with live reload: http://localhost:5174/fundedgym/docs/
npm run site:build      # the whole site in _site/ (page + docs + images + fonts + icons)
npm run site:preview    # serve _site the way GitHub Pages does: http://localhost:4173/fundedgym/
```

`.github/workflows/docs.yml` runs `site:build` and publishes `_site` on every push to `main`
that touches `docs/`, `site/` or `scripts/site/`. One-time setup: **Settings → Pages → Build
and deployment → Source: GitHub Actions**. For a custom domain at the root, build with
`SITE_BASE=/` and `SITE_URL=https://your.domain/`.

Fonts (Geist, and Archivo for headings) and icons (Phosphor, inlined as SVG) come from
`node_modules`, so visitors make no third-party requests. The build also makes WebP sizes of
every screenshot (`srcset`), minifies the page's CSS and JS, and writes `sitemap.xml`.

Run these only when their source changes; their outputs are committed:

```bash
node scripts/site/brand.mjs          # site/brand/*.png from site/brand/mark.svg (Chrome needed)
bash scripts/site/display-font.sh    # site/assets/fonts/archivo-display.woff2 (python3 needed)
node scripts/docs/futures.mjs docs/reference/futures.md   # after npm run build -w @fundedgym/engine
```

The brand: ink `#0B0E18`, volt lime `#D4FF3A`, pit orange `#FF8A3D`, coral `#FF5A4E`; the
logo is a barbell whose plates are a red and a green candle. The app itself keeps its
TradingView-like colours; only its logo and favicon are the brand's.

## The installer

`INSTALL-AGENT.md` (repo root) is the runbook AI agents follow to install FundedGym; the site's
`llms.txt` points to it. Update it whenever the installers' flags or JSON summary change.

`install.sh` and `install.ps1` ask the questions, write `.env` (mode 600), start the image and
wait for `/api/health`; `--yes --json` runs them unattended (see
[Install with Docker](getting-started/install-docker.md#the-installer-easiest)). To test one
without touching a running install, point it at a local checkout and another container name:

```bash
FUNDEDGYM_RAW=file://$PWD FUNDEDGYM_CONTAINER=fg-test bash install.sh --dir /tmp/fg-test --port 18799 --yes --json --no-pull
```

## Releasing the Docker image

1. Bump `version` in `package.json`.
2. `npm test && npm run typecheck`, the browser test, and fresh screenshots if the UI changed.
3. Tag and push the tag: `git tag v0.2.0 && git push origin v0.2.0`. The **Docker image** workflow
   (`.github/workflows/docker.yml`) builds linux/amd64 + linux/arm64 and pushes `<version>`,
   `<major>.<minor>` and `latest` to **`ghcr.io/knowtific/fundedgym`** (the default everywhere) and,
   when the `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` secrets are set, to the **Docker Hub** mirror
   `ahadyekta/fundedgym` (the `DOCKERHUB_IMAGE` variable changes it). A tag with a `-` (`v0.3.0-rc.1`)
   is a pre-release and does not move `latest`. After the first run, make the GitHub package public.
4. Test the published image:

```bash
scripts/docker/test-image.sh ghcr.io/knowtific/fundedgym:latest
```

By hand instead of the workflow: log in to both registries and run `scripts/docker/publish.sh`
(`IMAGES` picks the registries).

`test-image.sh` runs the image on an empty volume and checks: healthy, password required, DEMO
data on first start, web app served, not running as root, no private files or market data in
the image, data kept across a restart.

On an amd64 machine, arm64 builds need QEMU once: `docker run --privileged --rm tonistiigi/binfmt --install arm64`.
