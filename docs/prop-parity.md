# Prop rules: parity with prop_firms.py

FundedGym's prop engine (`packages/engine/src/prop.ts`) is checked against
`prop_firms.py`, an independent Python prop-firm simulator. That simulator is not part of this
repository; only its results are (`apps/web/test/fixtures/prop-parity.json`).

## Method

1. `scripts/parity/scenarios.json` defines rule sets in a neutral form.
2. `scripts/parity/run_prop_firms.py --prop-firms <path>` generates 8 seeded streams of
   synthetic one-contract NQ trades (160 business days each, win rates 40% to 54%), maps each
   rule set to a `PropFirmConfig`, runs `prop_firms.simulate()` and stores the totals.
3. `apps/web/test/propParity.test.ts` replays the same trades bar by bar through FundedGym's
   "compare account types" lifecycle (pass → funded, fail → new evaluation, payout as soon as
   allowed) and requires the same evaluations bought, passed, funded accounts failed, payouts,
   fees and money paid out (to the cent).

Each trade is an entry bar plus an exit bar whose range runs from the entry to the exit, so the
worst open P&L equals the closed result. That is the one case in which a trade-level simulator
and a bar-level one must agree; FundedGym's intraday handling (open P&L, liquidation at the
threshold price) is covered by its own unit tests instead.

## Result (2026-12-02)

All 9 rule sets x 8 streams match (72 runs): intraday trailing with a lock, a daily loss
limit that cuts the trade, end-of-day trailing with a lockout limit and minimum days, static
drawdown with a hard limit, evaluation expiry, Topstep's current Express Funded rules, and Lucid's Flex, Pro (growing daily loss limit, profit goal per cycle) and Direct (no evaluation).

The comparison found three FundedGym bugs, all fixed:

- **Payout period after a payout.** The day of the payout was left out of the new period's
  best-day check while its later profit still counted, so a second payout could be allowed too
  early. Now the P&L made before the payout belongs to the old period and the rest of that day
  to the new one (consistency and qualifying days).
- **When "compare account types" pays out.** It paid the moment a payout became allowed, in
  the middle of a session. It now requests payouts after the session, on the next trading
  day's first bar, as prop_firms.py does at the day's close.

- **Saved and custom account types lost optional rules.** `normalizePreset` rebuilt each phase from a fixed field list, dropping newer fields (a growing daily loss limit, consistency options) wherever a type was normalised, e.g. in "compare account types". It now keeps them.

## Known differences (deliberate)

| | prop_firms.py | FundedGym | Why |
| --- | --- | --- | --- |
| Intraday trailing | Trails the closed balance after each trade | Trails equity bar by bar, open profit included | Apex and Topstep enforce on open P&L. Not comparable on real bars |
| Topstep 50K Maximum Loss Limit | `TRAILING_TRADE` (closed-trade balance) | Trails the **end-of-day** balance, enforced in real time, locks at the start | topstep.com (see below). prop_firms.py's Topstep preset should be corrected |
| Topstep daily loss limit | Pauses the day, the losing trade runs | Closes the position at the limit and pauses | topstep.com: "open positions are flattened" |
| Topstep consistency | 50% of profit | 55% (best day under 55% of the target, else the target rises) | topstep.com, 2026-12-02 |
| Topstep payouts | 5 days of $200, cap $3,000 | 5 days of $150+, at most 50% of the balance, cap $5,000; the first payout moves the threshold to the start | topstep.com Express Funded rules |
| Floor after a payout | Re-based: can move DOWN to balance − drawdown | Never moves down (Topstep: set to the start) | Firms do not lower a threshold. Same result whenever the safety net ≥ the drawdown, as for Apex |
| Consistency exactly at the limit | Passes (≤) | Blocks (<) | Apex: "under 50%" |
| Monthly evaluation fee | Each calendar month the evaluation trades in | Every 30 days from purchase | Subscriptions bill from the purchase date |
| Evaluation expiry clock | From the first trade | From the purchase | Apex counts from purchase |
| Straight-to-funded purchase | Counted as a passed evaluation | Not a pass (there was no evaluation); the parity test skips that count |
| A best day exactly at the consistency limit | Always passes (≤) | Per account type: "at or below" (Topstep, Lucid, Tradeify) or "under" (Apex) |
| Payout requests | At a day's close | Any time (by hand); "compare" requests after the session | |

## Topstep, read from topstep.com on 2026-12-02

- help.topstep.com, *What is the Maximum Loss Limit?*: "The MLL updates at the end of each
  trading day but is monitored in real time throughout the session. Both realized and
  unrealized P&L count toward it." "After your first Payout: Your MLL is set to $0 regardless
  of where it was before."
- help.topstep.com, *Trading Combine Parameters* (50K): $3,000 target, 2 minimum days, no time
  limit, 5 mini / 50 micro, "It trails up with your end-of-day balance, never down. Once it
  reaches your starting balance, it locks permanently." Optional $1,000 daily loss limit: "open
  positions are flattened, pending orders are canceled, and no new trades are allowed until
  5 PM CT … It is not a rule violation." Consistency: "Your best single day must stay below
  55% of your Profit Target … Go over and your Profit Target increases."
- topstep.com/express-funded-account-rules (updated 2025-06-26): Standard path "five (5)
  Winning Days of $150+", "up to 50% of your account balance, up to $5,000", 90/10.

Not on those pages: the monthly price, the activation fee, the Express Funded daily loss
limit amount (it applies only on platforms other than TopstepX) and the scaling plan.
