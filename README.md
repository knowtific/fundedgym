<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="site/brand/logo-dark.png">
    <img src="site/brand/logo-light.png" alt="FundedGym" width="420">
  </picture>
</h1>

**Practise trading futures the way prop firms will judge you.** Free and open source, made by
[Knowtific](https://knowtific.com.au).

FundedGym is a self-hosted bar-replay backtester. Pick a date, replay the market one bar at a
time on a TradingView-style chart, and trade it. Every trade is copied into simulated prop-firm
accounts (Apex, Topstep, Lucid, Tradeify or your own rules) that pass, pay out, or fail exactly
when the firm's rules say they would.

**[Live demo](https://knowtific.github.io/fundedgym/app/)** · **[Website](https://knowtific.github.io/fundedgym/)** · **[Documentation](https://knowtific.github.io/fundedgym/docs/)** · **[Docker Hub](https://hub.docker.com/r/ahadyekta/fundedgym)**

![FundedGym demo](docs/images/demo.gif)

**[Try it in your browser](https://knowtific.github.io/fundedgym/app/)**: the full app on made-up DEMO prices, nothing to install and nothing saved.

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

## Features

|  |  |
| --- | --- |
| **Bar replay**: play, step, jump to the next session; 1m to weekly; 1 to 4 charts. Nothing after the replay clock ever reaches the chart. | ![Workspace](docs/images/workspace.png) |
| **58 drawing tools** in TradingView's groups, with a settings window on double-click (Fibonacci levels, extend, reverse, styles) and default styles. | ![Fib settings](docs/images/drawing-settings.png) |
| **30 indicators**, including opening range, the 09:29 fair price, fair value gaps, contract roll days, and signals imported from your own backtester. | ![Levels](docs/images/levels.png) |
| **Trading**: market, limit and stop orders with brackets, sizing by contracts, $ risk or % risk, break-even and trailing stops, keyboard trading. | ![Position](docs/images/position.png) |
| **Prop accounts and a trade copier**: evaluations and funded accounts follow your trades under each firm's rules: drawdowns, daily loss limits, consistency, payouts, fees. Auto-activate and auto-rebuy. | ![Prop accounts](docs/images/prop-accounts.png) |
| **Every firm's rules, editable**: Apex, Topstep, Lucid and Tradeify built in from their own help pages; edit any rule when a firm changes it, or make your own. | ![Account types](docs/images/account-types.png) |
| **Results**: win rate, profit factor, drawdown, Sharpe, Sortino, equity curve, day calendar, time of day, and which account type would have paid you most. | ![Results](docs/images/results-overview.png) |
| **Journal, templates, data**: notes, tags and screenshots per trade; saved layouts; CSV export; Databento downloads with your own key. | ![Journal](docs/images/journal.png) |

## Quick start

With Docker installed, one command sets everything up (it asks a few questions, makes a password
and starts FundedGym):

```bash
curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh | bash
```

Windows (PowerShell, Docker Desktop running):
`irm https://raw.githubusercontent.com/knowtific/fundedgym/main/install.ps1 | iex`.
For scripts: `… | bash -s -- --yes --json`. With an AI agent (Claude Code, Codex, Cursor), just say:
*"Read https://raw.githubusercontent.com/knowtific/fundedgym/main/INSTALL-AGENT.md and follow it to
install FundedGym on this machine."* By hand with Docker Compose, flags and
everything else: [Install with Docker](docs/getting-started/install-docker.md).

Open **http://localhost:8787**. A new install includes **DEMO** data, so you can try everything
at once. Then follow [Your first session](docs/getting-started/first-session.md).

Image: [`ghcr.io/knowtific/fundedgym`](https://github.com/knowtific/fundedgym/pkgs/container/fundedgym) (amd64 and arm64), also on
[Docker Hub](https://hub.docker.com/r/ahadyekta/fundedgym).
Everything you create is stored in `./data`.

## Documentation

**[The doc center](https://knowtific.github.io/fundedgym/docs/)** (also [as Markdown here](docs/README.md)): installation, a step-by-step tutorial, a guide to every
feature, configuration (secrets, volumes), upgrading, backups and troubleshooting.

| | |
| --- | --- |
| [Install with Docker](docs/getting-started/install-docker.md) · [from source](docs/getting-started/install-from-source.md) | [Your first session](docs/getting-started/first-session.md) |
| [Getting market data](docs/getting-started/market-data.md) | [Configuration](docs/configuration.md) |
| [Upgrading](docs/operations/upgrade.md) · [Backups](docs/operations/backup-restore.md) | [Troubleshooting](docs/operations/troubleshooting.md) |

## The DEMO data is made up. Real prices are yours to buy.

The **DEMO** symbol is a year of made-up 1-minute prices, shaped to behave like NQ, so every
feature works on a fresh install. Don't judge a strategy on it.

FundedGym ships **no real market data**, because exchange data is licensed to whoever buys it
and the licence does not allow passing it on (not even with the dates or prices changed). To
practise for real, use your own [Databento](https://databento.com) API key in the app's **Data**
window: you pay per download, there is no subscription, and the bars stay on your server for
good. Every CME Group future is supported, minis and micros: equity index, energy, metals,
currencies, Treasuries, grains, livestock and crypto
([the list](docs/reference/futures.md)). You can also import 1-minute CSV files.

Keep your instance private: the server refuses to listen on your network without a password.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm test
```

See [Development](docs/development.md) and [AGENTS.md](AGENTS.md).

## License

Made by [Knowtific](https://knowtific.com.au), a software company in Melbourne, Australia. Apache 2.0. Not affiliated with any prop firm, exchange or data vendor. Firm rules change:
always check the firm's own pages. This is a practice tool, not trading advice.
