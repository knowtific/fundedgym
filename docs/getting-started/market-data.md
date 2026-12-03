# Getting market data

FundedGym replays **1-minute bars**. It ships with **no real market data**, only made-up DEMO
prices for trying it out. To practise for real you bring your own bars, and the easiest way is a
[Databento](https://databento.com) API key: a few clicks in the app, paid once per download.

## Why real prices are not included

Exchange market data is licensed. CME Group's prices belong to the exchange, and a data vendor's
licence lets **you** use what you bought; it does not let anyone pass it on. Shipping real bars
with FundedGym, serving them from a website, or sharing them with shifted dates or prices would
all be redistribution. So FundedGym includes only made-up prices, and real ones come from your
own account.

What that means for you:

- **You pay once per download, no subscription.** Databento charges for the data you ask for
  (pay as you go). A year of 1-minute bars for one contract is a small download; the app shows
  Databento's exact price before anything is bought. New Databento accounts have been given
  free credit, which can cover your first downloads (check their current offer).
- **The bars are yours to keep.** They are saved on your FundedGym server and replay offline,
  forever. Buy the next months later; FundedGym continues where your data ends.
- **Every CME Group future is available**: equity index minis and micros, energy, metals,
  currencies, Treasuries, grains, livestock and CME crypto. See
  [Supported futures](../reference/futures.md).

Three ways to get bars in:

## 1. The DEMO data

A fresh install generates a year (52 weeks, June 2025 to May 2026) of **made-up** 1-minute
prices for the `DEMO` symbol, so every feature works before you import anything, including daily
and weekly charts. They are not real prices, and they are the same on every install.

They are made to behave like an index future. The generator uses only averages measured on NQ
(2022 to 2025), never real bars: how much price moves and trades in each 15 minutes of the day
(the 08:30 news, the busy 09:30 open, a quiet lunch, the 16:00 close, calm nights), quiet and
busy days that come in runs, fat tails, gaps at the 18:00 reopen (bigger after the weekend), and
volume that rises with the size of the move. Contract settings are NQ's: tick 0.25, $20 a point.

An install created before this version has three months of DEMO data. To get the new year, stop
FundedGym, delete `data/bars/DEMO` and start it again (only on an install with no other data;
otherwise DEMO is not generated).

## 2. Import CSV files

Any CSV with a timestamp, open, high, low, close (and optionally volume) works, including
Databento's `ohlcv-1m` files as they are.

```csv
timestamp,open,high,low,close,volume
2026-06-01T13:30:00Z,21450.25,21458.00,21447.50,21455.75,1834
```

Timestamps need a timezone (`Z` or an offset like `-04:00`): files without one are refused,
because guessing would shift every session by hours.

**With Docker:** put the files in `./import` next to `docker-compose.yml`, then

```bash
docker compose run --rm fundedgym node apps/server/dist/cli/import.js --symbol NQ /import
```

**Without Docker:** `npm run import -- --symbol NQ path/to/files`

Every CME Group future in [Supported futures](../reference/futures.md) (ES, MES, NQ, MNQ, CL,
GC, 6E, ZN, ZC… ) uses built-in settings: tick size, point value, New York time, trading-day
start and session times. For anything else add `--tick 0.25 --point-value 20`. Importing again is safe: bars
merge by timestamp. The full format is in [Data format](../data-format.md).

Reload the page afterwards: the symbol appears in **New session**.

## 3. Download from Databento (in the app)

With a [Databento](https://databento.com) account, FundedGym downloads bars for any CME Group
future itself (minis and micros, energy, metals, currencies, rates, grains, livestock, crypto):
open **Data** in the top bar.

To get a key: sign up at databento.com, open **API keys** in your portal and create one. It
starts with `db-`.

![The Data window](../images/data-window.png)

1. Paste your API key (`db-…`) and **Save key**. It stays on your server; the window only
   shows its last four characters. (You can also set it in `.env` instead: see
   [Configuration](../configuration.md#secrets-and-api-keys).)
2. Click **Last 3 months**, **Last year** or **Last 3 years** to price that range at once, or
   pick the symbol and dates yourself. **From** defaults to the day after your last stored bar.
3. **Estimate cost** asks Databento what the download costs. This is free.
4. **Download and import** asks you to confirm the price, then downloads the continuous
   front-month contract (`NQ.v.0`) and imports it in the background.

Databento charges your account for each download. FundedGym never downloads without showing
the cost and asking first.

## Keep your instance private

If other people can open your FundedGym, you are sharing your data vendor's data. The server
refuses to listen on your network without a password (`APP_PASSWORD`).
