# Apex Trader Funding rules, as built into FundedGym

Read on **2026-12-02** from Apex's own site. These are the products sold since March 1, 2026
(Apex calls everything before that "Legacy"). The presets are generated from this table in
`packages/engine/src/prop.ts` (`APEX_SIZES`). When Apex changes a rule, update both.

## Sources

Help center (`https://apextraderfunding.com/help-center/…`):

- `evaluation-accounts-ea/intraday-trailing-drawdown-evaluations/`
- `eod-trailing-drawdown-accounts/eod-evaluations/`
- `intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-explained/`
- `eod-trailing-drawdown-accounts/eod-drawdown-explained/`
- `intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-performance-accounts-pa/`
- `eod-trailing-drawdown-accounts/eod-performance-accounts-pa/`
- `intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-payouts/`
- `eod-trailing-drawdown-accounts/eod-payouts/`
- `additional-helpful-items/daily-loss-limit-explained/`
- `additional-helpful-items/scaling-levels-pa-explained/`
- `additional-helpful-items/position-sizing-evaluation/`
- `additional-helpful-items/50-consistency-requirement/`
- `billing/evaluation-plan-fees-and-access-explained/`
- `billing/pa-activation-process-deadline-explained/`
- `billing/inactivity-policy-on-performance-accounts-pa/`
- `uncategorized/no-activation-fee-evaluations/`
- `performance-accounts-pa/how-many-paid-funded-accounts-am-i-allowed-to-have/`
- `getting-started/futures-trading-times/`, `getting-started/prohibited-activities/`

Prices are not in the help center. They come from the product data embedded in the
homepage's product picker (list prices, before coupons).

## Evaluations (Intraday and EOD)

| | 25K | 50K | 100K | 150K |
| --- | --- | --- | --- | --- |
| Profit target | $1,500 | $3,000 | $6,000 | $9,000 |
| Max drawdown | $1,000 | $2,000 | $3,000 | $4,000 |
| Daily loss limit (EOD only; Intraday has none) | $500 | $1,000 | $1,500 | $2,000 |
| Max contracts (10 micros = 1) | 4 | 6 | 8 | 12 |
| Access period | 30 calendar days | | | |
| Min trading days / consistency | none / none | | | |

- Intraday threshold trails the highest balance **including open profit**, in real time.
  EOD threshold is set from the closing balance at 4:59:59 PM ET and enforced intraday.
  Neither ever moves down. Touching it liquidates and **fails** the evaluation.
- In evaluations the threshold trails forever on **Tradovate**; on Rithmic/WealthCharts it stops
  at the target balance. FundedGym uses Tradovate.
- DLL: positions are liquidated at market and trading pauses until 6 PM ET. The account stays
  active.
- The target is **reviewed at the close** (4:59:59 PM ET); the evaluation is marked Passed after
  that and locked. The funded account must be **activated within 7 calendar days**.
- An order above the contract limit is **rejected**, not a violation.

## Performance Accounts (funded)

- Same drawdown type and size as the evaluation. The threshold **stops at start + $100**
  (it gets there once the peak reaches start + drawdown + $100).
- **Scaling levels**, set from the previous close's balance, never below Level 1:

| Size | Levels (profit from → contracts, DLL) |
| --- | --- |
| 25K | $0 → 1, $500 · $1,000 → 2, $500 · $2,000 → 2, $1,250 |
| 50K | $0 → 2, $1,000 · $1,500 → 3, $1,000 · $3,000 → 4, $2,000 · $6,000 → 4, $3,000 |
| 100K | $0 → 3, $1,750 · $2,000 → 4, $1,750 · $3,000 → 5, $1,750 · $5,000 → 6, $2,500 · $10,000 → 6, $3,500 |
| 150K | $0 → 4, $2,500 · $2,000 → 5, $2,500 · $3,000 → 7, $2,500 · $5,000 → 10, $3,000 · $10,000 → 10, $4,000 |

- **Inactivity:** at least 2 trading days of **$50+** net profit in every rolling 30 calendar days,
  or the account is closed.
- Max **20** active funded accounts per household. Evaluations are unlimited.
- All trades must be **flat before 4:59 PM ET**. Holding through the close is prohibited.

## Payouts

| | 25K | 50K | 100K | 150K |
| --- | --- | --- | --- | --- |
| Min profit per qualifying day, Intraday / EOD | $100 / $100 | $200 / $250 | $250 / $300 | $300 / $350 |
| Safety net (balance kept) | $26,100 | $52,100 | $103,100 | $154,100 |
| Min balance to request | $26,600 | $52,600 | $103,600 | $154,600 |
| Caps #1–6, Intraday | 1,000 ×6 | 1,500 / 2,000 / 2,500 / 2,500 / 3,000 / 3,000 | 2,000 / 2,500 / 3,000 / 3,000 / 4,000 / 4,000 | 2,500 / 3,000 / 3,000 / 4,000 / 4,000 / 5,000 |
| Caps #1–6, EOD | 1,000 ×6 | 1,500 / 1,500 / 2,000 / 2,500 / 2,500 / 3,000 | 2,000 / 2,500 / 2,500 / 3,000 / 4,000 / 4,000 | 2,500 / 3,000 / 3,000 / 3,000 / 4,000 / 5,000 |

- 5 qualifying days (not consecutive) per payout, $500 minimum, **100% split**, max 6 payouts,
  then the account closes.
- **50% consistency:** the largest profitable day since the last approved payout must be
  **under** 50% of the net profit since then. It resets after each payout. It never fails the
  account; it only hides the payout button.

## Prices (list, Tradovate, 2026-12-02)

| | 25K | 50K | 100K | 150K |
| --- | --- | --- | --- | --- |
| Intraday evaluation | $167 | $249 | $790 | $1,190 |
| EOD evaluation | $490 | $599 | $1,190 | $2,190 |
| Intraday, No Activation Fee | $690 | $890 | $1,290 | $1,890 |
| EOD, No Activation Fee | $1,090 | $1,190 | $1,590 | $2,490 |
| Activation, Intraday PA | $115 | $119 | $139 | $155 |
| Activation, EOD PA | $149 | $149 | $149 | $149 |

Apex nearly always runs a coupon on evaluations; enter it as the Coupon % when adding an
account. Rithmic activation is a few dollars lower on 25K and 150K Intraday.

## Not modelled

- Hedging / correlated-instrument and other conduct rules (prohibited activities).
- Instant Sim Funding (a limited-time product; can be built as a custom type: $1,500 intraday
  drawdown, $1,000 hard-breach DLL, 3 contracts, 55% consistency, milestone payouts).
- 5-pack bundle pricing (one price for five evaluations sharing one 30-day period).
- Payout processing delay; a payout is taken at the moment it is requested.
