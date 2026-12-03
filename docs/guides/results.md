# Results

**Results** in the top bar (or **Summary → Full results report**) opens the report for the base
account or any prop account: pick it at the top. **Trades CSV** and **Report CSV** download it.

## Overview

![Overview](../images/results-overview.png)

Net P&L and return, win rate, profit factor, max drawdown, Sharpe and Sortino, average trade
and R, average win / average loss, trading days; the equity curve with the drawdown under it
(hover for each trade), and P&L per day.

## Performance

![Performance](../images/results-performance.png)

All / Long / Short: gross profit and loss, profit factor, win rate, average and largest win and
loss, average and total R, longest winning and losing streaks, average time in winners and
losers, commissions, contracts; and the account: ending balance, max run-up, recovery factor.

## Trades analysis

![Trades analysis](../images/results-trades.png)

The distribution of R multiples, how trades ended (target, stop, break-even, trailing stop,
closed by you, daily loss limit, liquidation…), and the 5 best and 5 worst trades.

## Days

![Days](../images/results-days.png)

A calendar of daily P&L, best and worst day, green-day rate, average and spread of daily P&L,
streaks of green and red days, and a table of every day.

## Time of day

![Time of day](../images/results-time.png)

Net P&L and win rate by the hour you entered and by weekday.

## Compare account types

![Compare account types](../images/results-compare.png)

Replays your base account's trades through every account type (or one firm), the way you
would run them: activate the funded account when one passes, buy a new evaluation when one
fails, take payouts as soon as allowed. For each type: evaluations bought, passed, funded
accounts, payouts, money paid to you, fees, **net**, first pass, first payout, refused orders,
and where you would be now. Options: activate, rebuy, payouts on/off, coupon, size multiplier.

The trades are the ones you took under your base account's rules. A trader on a smaller
account would not have placed an order above its contract limit, so those are counted as refused.

## How the numbers are computed

- **Equity and drawdown** use closed trades. Open P&L is shown separately.
- A trade belongs to the **trading day** it closed on. CME days start at 18:00 New York.
- **Sharpe and Sortino** use the daily P&L of days with trades, annualised by √252, with no
  risk-free rate. Days without trades are left out, which flatters a trader who trades rarely.
- **R** is the P&L divided by the risk to the stop at entry. Trades without a stop have no R.
- **Max drawdown %** is measured from the peak it fell from. **Recovery factor** is net
  profit ÷ max drawdown.
