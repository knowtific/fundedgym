# FundedGym documentation

FundedGym replays the futures market one bar at a time on a TradingView-style chart. You trade
it, and every trade is copied into simulated prop-firm accounts (Apex, Topstep, Lucid,
Tradeify or your own rules) that pass, pay out or fail exactly as the firm's rules say.

![FundedGym demo](images/demo.gif)

**[Try the live demo](https://knowtific.github.io/fundedgym/app/)** in your browser: the full app on made-up DEMO prices. Nothing is saved; install FundedGym to keep your work.

## Why FundedGym

**Free, with no subscription.** Most bar-replay platforms charge you every month. FundedGym is
free and open source: it runs on your own computer, and the only thing you may pay for is real
market data, once per download, yours to keep.

**Made for prop-firm rules, not a real-money account.** Other replay platforms simulate a normal
brokerage account: a balance that only stops at zero. A prop account ends much sooner, on a
trailing drawdown, a daily loss limit, a consistency rule or a contract limit, and pays out only
on the firm's terms. So a strategy tested the usual way can look good and still fail most
evaluations, and its results mislead you.

For example: a month that ends **$3,000 up** looks like a winner on a normal replay. But if it was
**$2,100 down on day six**, a 50K evaluation with a $2,000 trailing drawdown **failed on day
six**. FundedGym copies every trade into the accounts you choose and judges it by each firm's own
rules, so you see which would have passed, paid out or failed, and which firm suits the way you
trade.

| | Typical replay platform | FundedGym |
| --- | --- | --- |
| Price | A monthly subscription | Free and open source |
| Account | One real-money account | Evaluations and funded accounts, each with its firm's rules |
| What you find out | Your P&L | Whether you would pass, get paid or fail, and with which firm |
| Your data | On their servers | On your computer |

## Start here

| | |
| --- | --- |
| [Install with Docker](getting-started/install-docker.md) | The recommended way: one container, your data in one folder |
| [Install from source](getting-started/install-from-source.md) | Node.js, for development or without Docker |
| [Your first session](getting-started/first-session.md) | A step-by-step tutorial: replay a morning, trade it, read the results |
| [Getting market data](getting-started/market-data.md) | The DEMO data, importing your CSV files, downloading from Databento |

## Features

| Guide | What it covers |
| --- | --- |
| [Sessions](guides/sessions.md) | Starting, resuming and deleting practice sessions; autosave |
| [Replay and charts](guides/replay-and-charts.md) | Play, step, speed, next session, timeframes, multi-chart layouts |
| [Drawing tools](guides/drawing-tools.md) | 58 tools, the toolbar, the settings window (double-click), default styles |
| [Indicators](guides/indicators.md) | 30 indicators: moving averages to fair value gaps, opening range and imported signals |
| [Trading](guides/trading.md) | The order panel, brackets, risk sizing, break-even and trailing stops, how orders fill |
| [Prop accounts and the copier](guides/prop-accounts.md) | Evaluations and funded accounts that follow your trades, payouts, auto-activate and auto-rebuy |
| [Account types](guides/account-types.md) | The built-in firm rules, editing them, and making your own |
| [Results](guides/results.md) | Metrics, equity curve, days calendar, time of day, comparing account types |
| [Trade journal](guides/journal.md) | Notes, tags, ratings and screenshots on every trade |
| [Templates](guides/templates.md) | Saved chart layouts and default drawing styles |
| [The Data window](guides/data-window.md) | Bars on the server, Databento downloads, signal files |
| [Keyboard shortcuts](guides/keyboard-shortcuts.md) | Every shortcut, including keyboard trading |

## Running it

| | |
| --- | --- |
| [Configuration](configuration.md) | Environment variables, secrets and API keys, volumes, ports, what is stored where |
| [Upgrading](operations/upgrade.md) | New versions, pinning a version, rolling back |
| [Backup and restore](operations/backup-restore.md) | What to back up and how |
| [Troubleshooting](operations/troubleshooting.md) | Common problems and their fixes |

## Reference

| | |
| --- | --- |
| [Data format](data-format.md) | CSV layouts, timezones, storage |
| [Built-in account types](reference/account-types.md) | Every firm's rules in one table |
| [Prop rules parity](prop-parity.md) | How the rule engine is checked against an independent simulator |
| [Apex rules](apex-rules.md) | Apex's products as read from its help center |
| [Development](development.md) | Repository layout, tests, screenshots, releasing the Docker image |
| [Documentation plan](documentation-plan.md) | How these docs are organised and kept current |

FundedGym is a practice tool, not trading advice, and is not affiliated with any prop firm,
exchange or data vendor. Firm rules change: always check the firm's own pages.
