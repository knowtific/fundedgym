# Prop accounts and the copier

Open simulated prop-firm accounts next to your base account. With their **copy** switch on,
every order you place is copied into them (× a size multiplier), and each one is run by its
firm's rules: it passes, pays out, gets locked for the day, or fails, at the exact bar the
rules say.

![Prop accounts](../images/prop-accounts.png)

## Opening an account

In the bottom panel → **Prop accounts**:

1. Pick an **account type** (Apex, Topstep, Lucid, Tradeify, or [your own](account-types.md)).
2. **Evaluation**, or **Funded** to skip straight to a funded account. Types sold without an
   evaluation (LucidDirect, Tradeify Lightning) are always funded.
3. **Coupon %** off the evaluation fee (firms run frequent discounts).
4. **Auto-activate**: when the evaluation passes, open its funded account (and pay the
   activation fee) at once.
5. **Auto-rebuy**: when an account fails, expires or closes, buy a new evaluation of the same type.
6. **Add account**. It opens at the current bar and pays its fee.

The line above the table totals every account: evaluations, passes, funded accounts, **fees
paid, payouts received and net**.

## The table

| Column | Meaning |
| --- | --- |
| Copy | The copier switch. **Copy all / Copy none** at the top right |
| × | Size multiplier: contracts per base contract |
| Status | Active, Locked (daily loss limit hit, until the next session), Passed, Failed, Expired, Closed |
| Balance | Closed balance |
| Day P&L / loss limit | Today, and the daily loss limit in force |
| Room to drawdown | Distance to the drawdown threshold (and where the threshold is) |
| Target / payouts | Evaluations: progress to the target, trading days. Funded: payouts and qualifying days |
| Position, Net | Open position; fees paid minus payouts received |

**Hide finished** hides failed, expired and closed accounts.

## An account's detail

Click an account's name:

![Account detail](../images/prop-account-detail.png)

- Its rules, exactly as they were when it opened (editing the type later never changes it).
- Its log: fees, locks, passes, payouts, failures, each at its replay time.
- Its automation switches.
- Buttons: **Activate** the funded account of a passed evaluation (within the firm's
  activation window), **Payout** (the reason is shown when one is not allowed yet),
  **Flatten** this account only.

## What the rules do

| Rule | How FundedGym applies it |
| --- | --- |
| Drawdown, **intraday** | Trails the highest equity, open profit included (Apex Intraday). Checked against each bar's worst price |
| Drawdown, **end of day** | Trails the highest closing balance, enforced in real time (Topstep, Lucid, Tradeify, Apex EOD) |
| Drawdown, **static** | Never moves |
| Trail stop | The threshold stops trailing at start + an amount, e.g. +$100 |
| Daily loss limit | Pause the day and let the trade run, close the position and pause, or fail the account. Can grow with profit (Lucid) or by scaling level |
| Consistency | The best day must be below (or at most) a share of the profit, for passing or for payouts |
| Profit target, minimum days, access period | Pass checked at once or at the day's close; evaluations expire |
| Contract limits and scaling levels | Orders above the limit are refused, not failed |
| Flat by | Positions are closed at a time (e.g. 16:59 New York) and new orders refused until the next session |
| Payouts | Qualifying days, profit goals, minimum balance, buffer, caps by payout number, share of profit, split, maximum number of payouts |
| Inactivity | Funded accounts close after too few profitable days in a window |

When a breach happens, the position is closed at the exact threshold price (or the open, on a
gap), the way the firm's system would.

To see how your trades would have done on every account type at once, use
[Results → Compare account types](results.md#compare-account-types).
