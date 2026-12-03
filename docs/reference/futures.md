# Supported futures

Generated from `packages/engine/src/symbols.ts` by `scripts/docs/futures.mjs`. Every one of these can be
downloaded in the app's **Data** window with your own Databento key (as the continuous front-month
contract, e.g. `CL.v.0`), or imported from CSV with `--symbol` and no other settings.

Point value is dollars per 1.00 of the quoted price; one tick is worth tick × point value. Times are
New York. **Micros count as 1/10 of a contract** against prop-firm contract limits (10 micros = 1).
Grains and livestock are quoted in cents; Treasuries in decimal points (not 32nds).

## Equity index

Trading day starts 18:00 · sessions: NY open 09:30, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `ES` | E-mini S&P 500 | 0.25 | $50 | $12.50 | 1 |
| `MES` | Micro E-mini S&P 500 | 0.25 | $5 | $1.25 | 1/10 |
| `NQ` | E-mini Nasdaq-100 | 0.25 | $20 | $5 | 1 |
| `MNQ` | Micro E-mini Nasdaq-100 | 0.25 | $2 | $0.50 | 1/10 |
| `YM` | E-mini Dow ($5) | 1 | $5 | $5 | 1 |
| `MYM` | Micro E-mini Dow | 1 | $0.50 | $0.50 | 1/10 |
| `RTY` | E-mini Russell 2000 | 0.1 | $50 | $5 | 1 |
| `M2K` | Micro E-mini Russell 2000 | 0.1 | $5 | $0.50 | 1/10 |
| `EMD` | E-mini S&P MidCap 400 | 0.1 | $100 | $10 | 1 |
| `NKD` | Nikkei 225 (dollar) | 5 | $5 | $25 | 1 |

## Energy

Trading day starts 18:00 · sessions: NYMEX open 09:00, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `CL` | Crude Oil (WTI) | 0.01 | $1,000 | $10 | 1 |
| `MCL` | Micro WTI Crude Oil | 0.01 | $100 | $1 | 1/10 |
| `QM` | E-mini Crude Oil | 0.025 | $500 | $12.50 | 1 |
| `BZ` | Brent Crude Oil | 0.01 | $1,000 | $10 | 1 |
| `NG` | Henry Hub Natural Gas | 0.001 | $10,000 | $10 | 1 |
| `MNG` | Micro Henry Hub Natural Gas | 0.001 | $1,000 | $1 | 1/10 |
| `QG` | E-mini Natural Gas | 0.005 | $2,500 | $12.50 | 1 |
| `RB` | RBOB Gasoline | 0.0001 | $42,000 | $4.20 | 1 |
| `HO` | NY Harbor ULSD (heating oil) | 0.0001 | $42,000 | $4.20 | 1 |

## Metals

Trading day starts 18:00 · sessions: COMEX open 08:20, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `GC` | Gold | 0.1 | $100 | $10 | 1 |
| `MGC` | Micro Gold | 0.1 | $10 | $1 | 1/10 |
| `SI` | Silver | 0.005 | $5,000 | $25 | 1 |
| `SIL` | Micro Silver | 0.005 | $1,000 | $5 | 1/10 |
| `HG` | Copper | 0.0005 | $25,000 | $12.50 | 1 |
| `MHG` | Micro Copper | 0.0005 | $2,500 | $1.25 | 1/10 |
| `PL` | Platinum | 0.1 | $50 | $5 | 1 |
| `PA` | Palladium | 0.5 | $100 | $50 | 1 |

## Currencies

Trading day starts 18:00 · sessions: FX open 08:20, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `6E` | Euro FX | 0.00005 | $125,000 | $6.25 | 1 |
| `M6E` | Micro EUR/USD | 0.0001 | $12,500 | $1.25 | 1/10 |
| `6B` | British Pound | 0.0001 | $62,500 | $6.25 | 1 |
| `M6B` | Micro GBP/USD | 0.0001 | $6,250 | $0.625 | 1/10 |
| `6J` | Japanese Yen | 0.0000005 | $12,500,000 | $6.25 | 1 |
| `6A` | Australian Dollar | 0.00005 | $100,000 | $5 | 1 |
| `M6A` | Micro AUD/USD | 0.0001 | $10,000 | $1 | 1/10 |
| `6C` | Canadian Dollar | 0.00005 | $100,000 | $5 | 1 |
| `6S` | Swiss Franc | 0.00005 | $125,000 | $6.25 | 1 |

## Interest rates

Trading day starts 18:00 · sessions: Treasury open 08:20, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `ZT` | 2-Year T-Note | 0.00390625 | $2,000 | $7.8125 | 1 |
| `ZF` | 5-Year T-Note | 0.0078125 | $1,000 | $7.8125 | 1 |
| `ZN` | 10-Year T-Note | 0.015625 | $1,000 | $15.625 | 1 |
| `TN` | Ultra 10-Year T-Note | 0.015625 | $1,000 | $15.625 | 1 |
| `ZB` | U.S. Treasury Bond | 0.03125 | $1,000 | $31.25 | 1 |
| `UB` | Ultra U.S. Treasury Bond | 0.03125 | $1,000 | $31.25 | 1 |

## Grains

Trading day starts 20:00 · sessions: Day open 09:30, Night open 20:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `ZC` | Corn (cents/bushel) | 0.25 | $50 | $12.50 | 1 |
| `ZS` | Soybeans (cents/bushel) | 0.25 | $50 | $12.50 | 1 |
| `ZW` | Chicago SRW Wheat (cents/bushel) | 0.25 | $50 | $12.50 | 1 |
| `KE` | KC HRW Wheat (cents/bushel) | 0.25 | $50 | $12.50 | 1 |
| `ZM` | Soybean Meal | 0.1 | $100 | $10 | 1 |
| `ZL` | Soybean Oil (cents/pound) | 0.01 | $600 | $6 | 1 |

## Livestock

Trading day starts 00:00 · sessions: Open 09:30

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `LE` | Live Cattle (cents/pound) | 0.025 | $400 | $10 | 1 |
| `GF` | Feeder Cattle (cents/pound) | 0.025 | $500 | $12.50 | 1 |
| `HE` | Lean Hogs (cents/pound) | 0.025 | $400 | $10 | 1 |

## Crypto

Trading day starts 18:00 · sessions: NY open 09:30, Globex open 18:00

| Symbol | Contract | Tick | Point value | Tick value | Counts as |
| --- | --- | --- | --- | --- | --- |
| `BTC` | Bitcoin | 5 | $5 | $25 | 1 |
| `MBT` | Micro Bitcoin | 5 | $0.10 | $0.50 | 1/10 |
| `ETH` | Ether | 0.5 | $50 | $25 | 1 |
| `MET` | Micro Ether | 0.5 | $0.10 | $0.05 | 1/10 |

Prop firms decide which of these you may trade, and some limit micros or energy and metals
separately. Check the firm's own rules.
