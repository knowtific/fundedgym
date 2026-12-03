# Documentation plan

The doc center ([docs/README.md](README.md)) is plain Markdown in this repository: it renders
on GitHub with its pictures, needs no build tool, and every page ships with the code it
describes. A docs website (e.g. GitHub Pages) can be generated from the same files later.

## Audience

1. **Traders** who want to install FundedGym and practise: install, first session, every feature.
2. **Self-hosters** who run it on a home server: Docker, volumes, secrets, upgrades, backups.
3. **Contributors**: how it is built, tested and released.

## Structure

| Section | Pages | Contents |
| --- | --- | --- |
| Start here | `README.md` (repo), `docs/README.md` | What it is, demo GIF, quick start, map of the docs |
| Website | `site/index.html` | The product page on GitHub Pages: every feature with screenshots, the demo video, install |
| Getting started | `getting-started/install-docker.md`, `install-from-source.md`, `first-session.md`, `market-data.md` | Install, a step-by-step first session, getting bars in |
| Features (guides) | `guides/*.md` | One page per part of the screen: sessions, replay and charts, drawing tools, indicators, trading, prop accounts, account types, results, journal, templates, data window, keyboard shortcuts |
| Configuration | `configuration.md` | Environment variables, secrets, volumes, ports, what is stored where |
| Operations | `operations/upgrade.md`, `backup-restore.md`, `troubleshooting.md` | Upgrading, backups, common problems and fixes |
| Reference | `data-format.md`, `reference/account-types.md`, `prop-parity.md`, `apex-rules.md` | CSV formats, built-in firm rules, how the rule engine is checked |
| Development | `development.md` | Repo layout, tests, browser test, screenshots, releasing the Docker image |

## Conventions

- **Every feature page** follows the same shape: what it is for, a screenshot, how to use it
  (numbered steps), every option explained, tips and limits.
- **Pictures only from the DEMO data.** FundedGym's built-in synthetic bars, never licensed
  market data: real exchange data must not be redistributed.
- **Screenshots are generated, not hand-made.** `scripts/docs/capture.mjs` drives a fresh,
  empty FundedGym (only DEMO data, no personal sessions) and writes `docs/images/*.png`;
  `scripts/docs/demo-video.mjs` records the silent demo at 2x pixel density and encodes the
  website's videos (`site/media/demo-{1280,1920,2560}.mp4`) and the README's
  `docs/images/demo.gif` with ffmpeg. Re-run both after any UI change, before a release.
- Plain language, short sentences, numbers exact. Firm rules always say where and when they
  were read.

## Status (2026-12-03)

All pages above written; screenshots and the demo GIF generated from `0.1.0`.

## Keeping it current

- A UI change: re-run the two scripts (see [development.md](development.md#screenshots-the-demo-video-and-gif)).
- A new feature: add or extend its `guides/` page and a screenshot in `capture.mjs`.
- A firm changes its rules: update `packages/engine/src/firms.ts` and
  `reference/account-types.md` (the table is generated: `node scripts/docs/account-types.mjs`).
