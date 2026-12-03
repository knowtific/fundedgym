# AGENTS.md: operating rules for AI agents in FundedGym

Read this fully before changing anything. It overrides generic defaults.

**FundedGym** is an open-source, self-hosted **bar-replay backtester for futures (NQ first)**
in the style of Tradezella's manual backtesting, plus what Tradezella lacks:
- **prop-firm accounts** (evaluations and funded) that pass, lock for the day, get funded,
  pay out or blow up by each firm's rules;
- a **trade copier** from one base simulation account into any of those accounts, which can
  be switched on and off during a session.

**This repository is public.** Never commit market data, `.env`, `private/`, or personal details
(names, emails, hosts, home paths). Machine-specific notes, if any, live in `private/LOCAL.md`
(gitignored). "plan §n" below refers to the original design notes, kept out of the repository.

---

## 1. Read first

| Task touches… | Read |
| --- | --- |
| Anything | `README.md`, this file (§2 holds every decision so far), `docs/README.md` |
| Importing data / CSV format | `docs/data-format.md` |
| Prop-firm rules, account types, copier | `packages/engine/src/prop.ts`, `firms.ts`, `docs/reference/account-types.md`, `docs/prop-parity.md` |

`private/` is **gitignored** and holds material that must never be published (reference notes,
research tools, local machine notes). **The TypeScript rule engine follows the semantics of an
independent Python prop-firm simulator** (`prop_firms.py`, kept outside this repository),
re-implemented per bar, not per trade; `scripts/parity/` and `docs/prop-parity.md` check that
they agree.

## 2. Decisions already made. Do not re-open without new evidence

| Decision | Why | Where |
| --- | --- | --- |
| Chart library: **Lightweight Charts** v5 (TradingView's open-source renderer, Apache 2.0; keep its attribution logo on). **Drawing tools are our own** (`apps/web/src/chart/drawings.ts` + the primitive in `ReplayChart.ts`). | TradingView Advanced Charts' licence forbids private use, open source and paid services. KLineChart was tried in Phase 0 and **rejected 2026-12-02**: it did not look like TradingView, and press-and-drag panned instead of drawing | plan §2.1–2.2 |
| **TypeScript end-to-end**, no Python | One language. The engine runs in the browser. Benchmarks: JS beats pandas 5–25× on these indicators | plan §5 |
| Engine (clock, fills, rules, copier) runs **in the browser**; the server only stores | No round trip per replay step. The server does whole-history jobs that return small results | plan §5 |
| **Docker-first** (`docker compose up`), `npm start` also works; Cloudflare dropped | Simplest to run and support | plan §5 |
| **Bring your own data**: CSV upload in the documented format, or the user's own Databento key (proxied, never sent to the browser) | Showing CME data to other people is redistribution and needs a CME licence. Broker/MT5 prices are for the account holder's own trading only | plan §2.2b |
| **Never commit market data.** Every deployment is single-user and private (`APP_PASSWORD` whenever it listens beyond localhost) | Licensing, plus privacy | plan §2.2b, §5 |
| **1-minute** is the finest resolution. A stop and a target inside one bar → **stop first** (trade flagged `ambiguous`, counted in Summary) | Accepted limitation | plan §4.4, §7 |
| **Fill rules** (`packages/engine/src/trading.ts`): a market order fills **now, at the clock bar's close** (+ slippage), not at the next bar's open (changed from plan §4.4 to match how TradingView's replay feels). Limits/stops and SL/TP are checked from the next bar; gaps fill at the open; an entry can be stopped out in its own fill bar but cannot take profit there; slippage (ticks) applies to market, stop and SL fills, never to limits or TP. One **net position** per account (adds average in, an opposite order closes/reverses). Commission per side per contract | Honest, deterministic, unit-tested | `trading.ts` header, `packages/engine/test/trading.test.ts` |
| **Multi-chart layouts** like TradingView (1/2/3/4 cells, 14 arrangements, `apps/web/src/ui/layouts.ts`). ONE replay clock feeds every chart (`replay.addFeed`); each chart pulls its own timeframe via `candlesEnding` / `candlesSince` / `candlesBefore`, so a 1h candle forms live while a 1m chart steps. Drawings are **shared** across cells (`chart/drawingStore.ts`, TradingView's "sync drawings"). The top-bar timeframe buttons apply to the selected (blue-outlined) cell. Layout + per-cell timeframes + step size are saved with the session | Owner requirement | `replay.ts`, `ui/ChartCell.tsx` |
| **Indicators** = a library of pure functions following TradingView's Pine definitions (`packages/engine/src/studies.ts`, tested) + a catalogue (`apps/web/src/chart/studyDefs.ts`): MA/EMA/WMA/HMA, VWAP, Bollinger, Keltner, Donchian, Parabolic SAR, Supertrend, PD high/low/close, pivots, **Trading Sessions** (Asia/London/NY AM/NY PM boxes, NY time, editable), Volume, OBV, MFI, RSI, MACD, Stochastic, CCI, Williams %R, Momentum, ROC, ATR, DMI/ADX. TradingView-style searchable dialog (`/` opens it), settings dialog, hide/remove from the legend; own-pane studies get their own pane + legend. **Per chart**, saved with the session (`studies[cell]`). Study series refresh once per animation frame during fast replay | Owner requirement | `ui/IndicatorsDialog.tsx`, `ReplayChart.setStudies` |
| **Drawing tools**: 58 tools in TradingView's groups (lines/channels/pitchforks, Fibonacci & Gann, patterns & Elliott waves & cycles, forecasting & measurement incl. Long/Short, price/date ranges, anchored VWAP, fixed-range volume profile, shapes & brushes, annotations). One registry (`chart/drawings.ts` `TOOLS`: group, section, point mode = fixed count / `free` (brush) / `multi` (path: click per point, double-click or Esc ends)). Left toolbar = group buttons showing the last-used tool + flyout menus; toggles: magnet (snap to OHLC), stay in drawing mode, lock all, hide all. Selected drawing → colour / width / line-style bar | Owner requirement | `chart/drawings.ts`, `ui/DrawBar.tsx` |
| Lightweight Charts returns **0** for a fractional bar index: always convert bar index → x with `ReplayChart.xOfLogical` (interpolates between whole bars) | Found 2026-12-02 (session boxes collapsed to the left edge) | `ReplayChart.ts` |
| **Replay step size** (`stepTf`, replay-bar "Step" dropdown): →, ← and each Play tick move to the close of the next/previous candle of that timeframe (a 5m step from 09:30 lands on 09:34). Speed = steps per second | Owner requirement | `replay.ts` `stepInterval` |
| Trading is **event-sourced**: every action is a `TradeEvent` stamped with the replay clock; the account is rebuilt from events + bars. **Stepping back deletes actions after the new clock** (with a confirm, like Tradezella). **Next session runs every skipped bar through the account** | Makes step-back and resume exact | `apps/web/src/replay.ts` |
| Sessions are **always resumable** at the exact bar (event log + snapshot, saved as you go) | Owner requirement | plan §4.3 |
| Turning copying off with a position open: the follower **keeps its trade** until its own SL/TP (it has its own flatten button) | Default, changeable | plan §8 |
| **Prop accounts** (`packages/engine/src/prop.ts`, `PropAccount` wraps an `Account`). Each 1m bar: (1) **drawdown floor**: `static`, `intraday` (trails the **equity** high, open profit counts, as Apex does) or `eod` (trails the end-of-day balance); the trail stops at start + `trailStopsAt`. The breach test uses the floor from **before** the bar's new high (1m bars cannot order a rally and a dip). Breach → liquidated **at the price where equity touched the floor** (a gap: the open), status `blown`. A carried position whose own SL is further away than the floor meets the floor first. (2) **Daily loss limit**: `lockout` (locked until the next trading day, the open trade runs) or `lockout-cut` (Apex PA: closed at exactly −DLL, then locked). (3) **Evaluation** passes when flat with closed profit ≥ target, min trading days and consistency met; min days / consistency **defer, never fail**; expiry → `expired`. (4) **Funded payouts** on request: qualifying days (day P&L ≥ min) since the last payout, cap ladder, safety net, split, max payouts → `closed`. Fees: eval fee at purchase (Topstep re-bills every 30 days), activation fee when a funded account opens. Trading days roll at 18:00 NY | Firm rules, simulated honestly at 1m resolution | `packages/engine/test/prop.test.ts` |
| **Account types** (`PropPreset`). Built in: **Apex, all 16 current products** (25K/50K/100K/150K × Intraday/EOD × Standard/No Activation Fee), generated from one table (`APEX_SIZES` in `prop.ts`) read off apextraderfunding.com on 2026-12-02 (`docs/apex-rules.md` lists every source page). Topstep 50K kept from the research presets, **not re-verified**: its Maximum Loss Limit basis (end of day) is unconfirmed. Users make their own types in the **Account types** dialog (duplicate a built-in, edit any rule); they are saved in `<DATA_DIR>/account-types.json` (`/api/account-types`, ids `custom-…`). **Every prop account stores a snapshot of its type**, so editing a type never changes a saved session | Real-life rules, and freedom to test variants | `docs/apex-rules.md`, `ui/AccountTypesDialog.tsx` |
| Apex rules modelled: intraday/EOD threshold that never moves down, stops at start + $100 on the PA and trails forever in evaluations (Tradovate); EOD-eval and PA daily loss limits close the position and pause the day; **PA scaling levels** set from the previous close (contracts + DLL); contract limits reject orders; target **reviewed at the close**; **7-day activation window**; **flat by 16:59 ET** (open positions closed, new orders refused until 18:00); PA **inactivity** (2 days of $50+ per rolling 30 days); payouts with per-size caps, safety net = DD + $100, **50% consistency since the last payout**; max 20 funded accounts. Not modelled: conduct rules, 5-pack pricing, payout processing delay | Apex help center | `packages/engine/test/prop.test.ts` |
| **Auto-activate / auto-rebuy** per prop account: a passed evaluation opens its funded account (paying activation); a failed, expired or closed account (or a pass whose activation window lapsed) buys a new evaluation of the same type. They run after each bar in `ReplayController.automate`; the accounts they open are saved like any other, so step-back removes them and stepping forward reopens them. Removing an auto-opened account switches its parent's automation off | Simulate the real cycle | `apps/web/test/replay.test.ts` "auto-rebuy…" |
| **Compare account types** (Summary tab, `apps/web/src/whatIf.ts`): replays the base account's actions from the first trade to the clock through a fresh account of each type, with activate / rebuy / take-payouts-when-allowed, and ranks by net (payouts − fees). It uses the same engine as the live accounts; a test checks it reproduces a live account exactly. Orders above a type's contract limit are refused and counted | Owner requirement | `apps/web/test/replay.test.ts` "compare account types" |
| **Trade copier** (`replay.ts`): every base-account action is mirrored into each prop account whose **Copy** switch is on, quantities × its multiplier (same order ids, each account has its own book). Each prop account keeps **its own stamped action list** (copied + manual: flatten, payout), so rebuild, resume and step-back are exact. Step back also removes prop accounts opened after the new clock. A copy an account refuses (locked, blown) is skipped with a notice. "Activate funded" on a passed evaluation opens its funded account at the clock, charging the activation fee. Saved with the session (`accounts`) | Owner requirement | `apps/web/src/ui/PropAccounts.tsx`, `apps/web/test/replay.test.ts` "trade copier" |
| Daily candles roll at the symbol's trading-day start (**18:00 New York** for CME) | Matches TradingView futures charts | `packages/engine/src/aggregate.ts` |
| Drawing UX = TradingView: a selected tool stays highlighted in the left bar; **press-and-drag draws** (never pans) and click-click also works; after one drawing the tool returns to the cursor; drawings are selectable, draggable by handle or body, deleted with Delete; Esc cancels | Owner requirement | `apps/web/src/chart/ReplayChart.ts` |
| On open, a **dialog** offers saved sessions to continue, or a new session (name, symbol, start date, session template, timeframe). Sessions **autosave every 2 s** and on tab close (clock, timeframe, speed, indicators, drawings) | Owner requirement | `apps/web/src/ui/SessionDialog.tsx`, `apps/server/src/sessions.ts` |
| Name **FundedGym**, licence **Apache 2.0** | Name checked free on 2026-12-02. PropReplay, PropGym and PropDrill are live products in this space | plan §8 |

## 3. Layout

```
packages/engine/   PURE TypeScript, no I/O: time/sessions, CSV parsing, month chunks,
                   aggregation, indicators, synthetic demo data. Later: orders, prop rules,
                   copier. Runs in the browser AND in Node. Unit-tested with Vitest.
apps/server/       Hono on Node: serves the web build + /api, stores bars on disk,
                   `src/cli/import.ts` = CSV importer. No strategy or rule logic here.
apps/web/          Vite + React + Lightweight Charts. src/replay.ts = replay controller
                   (outside React, drives the chart directly); src/chart/ReplayChart.ts =
                   the ONLY file that imports lightweight-charts (the chart adapter);
                   src/chart/drawings.ts = drawing model + geometry + hit-testing
                   (library-free); src/ui/ = toolbar, legend, session dialog, icons.
docs/              the doc center (Markdown, built by VitePress); images/ are generated
site/              the product page, brand, demo video (GitHub Pages)
private/           gitignored, see §1
data/              gitignored: bars/<SYMBOL>/<YYYY-MM>.json.gz + symbol.json, sessions/<id>.json
import/            gitignored: drop CSVs here for `docker compose run … import`
```

Rules:
- `packages/engine` must stay free of I/O and DOM so the same code runs everywhere.
- Only `apps/web/src/chart/ReplayChart.ts` imports `lightweight-charts`.
- Prices are stored as integer ticks (see `engine/src/chunk.ts`), timestamps as UTC epoch
  ms of the bar **open**. Exchange-local logic uses the symbol's IANA timezone.

## 4. How to run

```bash
docker compose up -d --build          # app on http://<server>:8787 (password from .env)
docker compose logs -f
# import CSVs placed in ./import
docker compose run --rm fundedgym node apps/server/dist/cli/import.js --symbol NQ /import

# without Docker (development)
npm install
npm test                              # engine unit tests
npm run build && PORT=8787 npm run serve
npm run dev                           # engine watch + server watch + Vite on :5173
```

## 5. Workflow

- **Verify before claiming done:** `npm run typecheck && npm test && npm run build`, and for
  UI changes rebuild the container and run the browser smoke test
  (`FG_URL=http://<host>:8787 APP_PASSWORD=… node scripts/e2e/smoke.mjs`; needs Chrome or
  Edge). Report real output.
- **Do not commit or push unless the owner asks.** The repo is **public**: before a push, check
  that nothing private is staged (see the top of this file).
- Keep dependencies few. Pin by lockfile; Node ≥ 20.
- Add new decisions to §2 above.

## 6. Roadmap (from plan §6)

| Phase | Deliverable | Status |
| --- | --- | --- |
| 0. Spike | Replay NQ 1m: Play/Step/Next session, timeframes, drawings, EMA/VWAP/VOL, Docker, CSV import. **Rebuilt on Lightweight Charts with a TradingView-style UI, own drawing tools, saved sessions + resume dialog** | **built 2026-12-02. Owner testing** |
| 1. Replay MVP | Sessions list + wizard ✅, base account ✅, market/limit/stop + brackets ✅, drag SL/TP/order lines ✅, Long/Short position tools → order ✅, positions/orders/history/summary panel ✅, auto-save + resume ✅, **Results report** (toolbar "Results": tiles, closed-trade equity + drawdown, daily P&L, All/Long/Short table, Sharpe/Sortino on daily P&L over traded days, R distribution, exits, best/worst trades, day calendar, hour/weekday, any prop account, compare account types; engine `stats.ts`) ✅, **trade management**: size by contracts / risk $ / risk % of balance (rounds down, refuses below 1 contract), auto break-even and trailing stop on the order or the open position (engine `manage` / `breakeven` events, exits reported as `be` / `trail`), Shift+B/S/C/F/E/T keyboard trading with an on/off switch, `?` shortcut list ✅ | **built 2026-12-02** |
| 1a. Multi-chart | Layouts 1–4 cells, per-cell timeframe, step-size dropdown, shared drawings ✅ | **built 2026-12-02** |
| 1c. Indicators | 27 indicators, TradingView-style searchable dialog, settings/hide/remove, own panes, Trading Sessions boxes ✅ | **built 2026-12-02** |
| 1b. Drawing tools | 58 tools in TradingView's groups, flyout toolbar (open a group by press-and-hold, right-click or its always-visible corner arrow), pinned tools with a star (Horizontal line and Rectangle by default, Alt+R = rectangle), magnet / stay / lock / hide, style bar ✅ (browser test draws every tool) | **built 2026-12-02** |
| 2. Prop accounts + copier | All 16 Apex products from apextraderfunding.com ✅, account-type editor ✅, auto-activate / auto-rebuy ✅, compare account types ✅. Bar-level rule engine (drawdown intraday/EOD/static, DLL lockout/cut, target/min days/consistency/expiry, payouts, fees) ✅, presets Apex 50K Intraday Std/NAF, Apex EOD, Topstep 50K ✅, copier with per-account switch + multiplier ✅, Prop accounts tab (status, DLL / drawdown / target meters, rules + event log, activate funded, payout, flatten) ✅, saved + resumable ✅. **Parity with `prop_firms.py`**: 6 rule sets x 8 synthetic streams match exactly (`scripts/parity/`, `apps/web/test/propParity.test.ts`, `docs/prop-parity.md`) ✅. **Topstep 50K re-read from topstep.com 2026-12-02**: end-of-day trailing MLL enforced in real time, DLL flattens, 55% consistency, XFA payouts 50% of balance / $5,000 / MLL to start after the first payout ✅ | **built 2026-12-02** |
| 3. More firms + money | **Topstep** 50K/100K/150K × Standard / No Activation Fee, **Lucid** Flex/Pro (25K–150K), Daily (50K), Direct (25K, 50K), **Tradeify** Growth / Select→Flex / Select→Daily / Lightning (25K–150K), all read from each firm's help centre 2026-12-02 (`packages/engine/src/firms.ts`; Lucid prices are third-party, flagged). New generic rules: consistency "at or below" vs "under", consistency by payout number, growing daily loss limit (LucidScale), profit goal per payout cycle, balance needed to request, payout ≤ k× cycle profit, payout locks the floor, straight-to-funded types ✅. **Built-in types are editable** (the user's version keeps the id, marked "edited", "Reset to the firm's rules") ✅. Payouts, fee totals, auto-activate/rebuy, editor ✅. Parity with prop_firms.py extended to Lucid Flex/Pro/Direct (9 rule sets) ✅ | **built 2026-12-02** |
| 4. Polish | **Indicators**: Opening Range, Price at Time (09:29 fair price), Fair Value Gaps, Contract Roll Days (CME roll = 8 days before the quarterly expiry), Imported Signals from any CSV, hidden until the replay reaches them (engine `levels.ts`) ✅ (PD high/low/close already existed). **Journal**: notes, tags, 1–5 rating and chart screenshots per closed trade, saved with the session (screenshots in `DATA_DIR/shots`, deleted with the session) ✅. **CSV export**: trades with journal notes (History, Results) and the full report ✅. **Templates**: named chart layouts (grid, timeframes, indicators) and a default style per drawing tool ✅. **Data window**: bars on the server, Databento download with the user's own key (cost estimate first, confirmed download, imported in the background), signal files ✅ | **built 2026-12-02** |
| 5. Release | **Docker Hub image** `ghcr.io/knowtific/fundedgym` (amd64 + arm64, tini, OCI labels, `scripts/docker/publish.sh`, `scripts/docker/test-image.sh`); secrets from `.env` or `*_FILE` (`APP_PASSWORD`, `DATABENTO_API_KEY`) ✅. **Doc center** `docs/README.md`: install, tutorial, a guide per feature, configuration, upgrade, backup, troubleshooting, generated firm-rules reference; screenshots and the demo GIF generated from DEMO data only (`scripts/docs/`) ✅. **Website** (GitHub Pages): product page `site/index.html` + VitePress doc center at `/docs/`, built by `npm run site:build`; demo video recorded at 2x density in three sizes (`scripts/docs/demo-video.mjs`) ✅. **DEMO = 52 weeks** of synthetic NQ-like bars tuned to aggregate NQ statistics only (never real bars: licensed data is not redistributed) ✅. **W timeframe**; daily/weekly charts load 8/24 months of history ✅. **All 55 CME Group futures** (minis, micros, energy, metals, FX, rates, grains, livestock, crypto) with specs in `symbols.ts`; micros count 1/10 against prop contract limits ✅. **DEMO is labelled made-up everywhere** (app notice, Data window, installer, site, docs) with the licence reason: never ship or serve real market data ✅. **Installer** `install.sh` / `install.ps1` (interactive, or `--yes --json` for agents; refuses a busy port) and **`INSTALL-AGENT.md`**, the runbook an AI agent reads from GitHub to install it (keep it in step with the installers' flags and JSON output), linked from the site's `llms.txt` ✅. **Brand**: barbell-candles logo, ink/volt/pit-orange palette, Archivo display; site Lighthouse desktop 100/100/–/100, mobile 96/100/–/100 (best practices only lacks HTTPS on the preview) ✅ | **built 2026-12-03** |
