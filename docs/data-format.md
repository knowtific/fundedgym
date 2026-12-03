# Data format

FundedGym replays **1-minute OHLCV bars**. Import them from CSV. Nothing is committed to
the repo: imported data lives in `data/` (gitignored), in a Docker volume.

## Example format

```csv
timestamp,open,high,low,close,volume
2026-06-01T13:30:00Z,21450.25,21458.00,21447.50,21455.75,1834
2026-06-01T13:31:00Z,21455.75,21460.25,21452.00,21459.50,1210
```

| Column | Meaning |
| --- | --- |
| `timestamp` | Bar **open** time. ISO 8601 with `Z` or an offset (`2026-06-01T09:30:00-04:00`), or epoch seconds, milliseconds or nanoseconds |
| `open,high,low,close` | Prices. They are snapped to the symbol's tick size |
| `volume` | Optional. Contracts traded in the bar |

A timestamp **without** a timezone is rejected on purpose. Guessing would silently shift
every session by hours.

## Also accepted as-is

- **Databento `ohlcv-1m` CSV** (`ts_event,rtype,publisher_id,instrument_id,open,high,low,close,volume,symbol`),
  with or without `pretty_px` (fixed-point prices are scaled automatically). Request a
  **continuous** symbol such as `NQ.v.0`. A file that mixes several contracts is refused,
  because stitching contracts by timestamp corrupts the series.
- Common exports with `Datetime`/`Date`/`Time` and `Open/High/Low/Close` plus
  `Volume`, `RealVolume` or `TickVolume`.

Header names are case-insensitive. Extra columns are ignored.

## Importing

```bash
# Docker: put files in ./import
docker compose run --rm fundedgym node apps/server/dist/cli/import.js --symbol NQ /import

# Without Docker
npm run build && npm run import -- --symbol NQ path/to/file.csv path/to/folder
```

Known symbols (`NQ`, `MNQ`, `ES`) use built-in specs (tick size, point value, New York
timezone, 18:00 trading-day start). For anything else pass
`--tick 0.25 --point-value 20 [--timezone America/New_York] [--day-start 18:00] [--name "…"]`.

Re-importing is safe: bars are merged by timestamp and the newer file wins, so overlapping
files and repeated imports never duplicate bars.

## Storage

```
data/bars/NQ/symbol.json        tick size, point value, timezone, sessions
data/bars/NQ/2026-06.json.gz    one UTC month: delta-encoded integer ticks, gzipped
```

Measured: 10.6 years of NQ 1-minute bars (3.7M bars, 128 months) take **16 MB** on disk and import in about 25 s.

## Newer bars from Databento (in the app)

**Data → Download newer bars from Databento** fetches 1-minute bars for NQ, MNQ or ES with
your own Databento API key:

1. Paste the key once. It is stored on the server in `DATA_DIR/databento.json` (file mode
   600) and never sent back to the browser; the window only shows its last four characters.
2. Pick the dates (the start defaults to the day after your last stored bar; the end date is
   not included) and press **Estimate cost**. That asks Databento's `metadata.get_cost` and
   costs nothing.
3. **Download and import** asks you to confirm the price, then downloads the continuous
   front-month contract (`NQ.v.0`, `GLBX.MDP3`, `ohlcv-1m`) as CSV into
   `DATA_DIR/import-tmp/`, imports it like any CSV (merged by timestamp) and deletes the file.

Only one download runs at a time; the window follows its progress.

## Signal files (chart markers)

The **Imported Signals** indicator draws arrows from a CSV of signals, each shown only once
the replay clock reaches it. Upload files in the indicator's settings or under **Data →
Signal files**; they are stored in `DATA_DIR/signals/`.

| Column (first match wins) | Meaning |
| --- | --- |
| `signal_time`, `time`, `timestamp`, `datetime`, `entry_time` | When the signal is known. ISO with `Z` or an offset, or epoch seconds/ms. Rows without a timezone are skipped |
| `direction`, `side`, `action`, `signal` | `long` / `buy` or `short` / `sell` (case-insensitive) |
| `entry_price`, `price`, `entry` | Optional: where the arrow points. Without it the arrow sits at the candle |
| `stop_loss` / `take_profit` | Optional, kept for later use |
| `status`, `skip_reason` | Optional: `skipped` rows (or any skip reason) are drawn hollow |

A backtester's `*_trades.csv` (e.g. one with `signal_time, direction, entry_price, status,
skip_reason`) reads as-is. If its prices are another instrument's (a CFD on an NQ chart), set
the indicator's "Draw at the candle" option.
