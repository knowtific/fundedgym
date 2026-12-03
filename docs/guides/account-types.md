# Account types

An **account type** is a firm's plan: price, target, drawdown, daily loss limit, consistency,
payout rules. FundedGym has every current plan of four firms built in, read from each firm's
own help pages, and you can edit any of them or make your own.

![Account types](../images/account-types.png)

Open it from **Prop accounts → Account types…**.

## Built-in types

| Firm | Plans | Sizes |
| --- | --- | --- |
| Apex | Intraday and EOD trail, each with or without activation fee | 25K, 50K, 100K, 150K |
| Topstep | Trading Combine → Express Funded, Standard or No Activation Fee | 50K, 100K, 150K |
| Lucid | LucidFlex, LucidPro (25K–150K), LucidDaily (50K), LucidDirect, no evaluation (25K, 50K) | |
| Tradeify | Growth, Select with Flex payouts, Select with Daily payouts, Lightning (no evaluation) | 25K, 50K, 100K, 150K |

Each type shows where and when its rules were read, and anything not modelled. The full table
is in [Built-in account types](../reference/account-types.md).

## Firms change their rules: edit them

Every type is editable. Change any value and **Save**: your version replaces the firm's
everywhere (it is marked **edited** in the list), for every account you open from then on.
**Reset to the firm's rules** removes your changes. Accounts already open keep the rules they
were opened with, so old results never change.

## Your own types

**Duplicate** any type to start a new one with a different name, then change what you need.
**Delete** removes it (sessions that used it keep their copy).

## Every field

**Account and fees**

| Field | Meaning |
| --- | --- |
| Firm, Account size | Grouping, and the starting balance |
| Evaluation fee | The list price (add a coupon when you open the account). For types sold straight to funded, the price of the account |
| Fee re-bills every 30 days | Monthly subscriptions (Topstep) |
| Activation fee | Paid when the funded account opens |
| Commission / side / contract | Charged on every fill |
| Max funded accounts at once | Per firm |
| Sold straight to funded | No evaluation (LucidDirect, Tradeify Lightning) |
| Flat by | Exchange time when open positions are closed and new orders refused until the next session |

**Evaluation**: profit target, minimum trading days, access period (days before it expires),
when the target counts (at once or at the day's close), days allowed to activate after passing.

**Evaluation rules and funded rules** (each phase has its own):

| Field | Meaning |
| --- | --- |
| Max drawdown, Drawdown type | Amount, and intraday / end-of-day / static |
| Stops trailing at start + | Where the trail locks (e.g. 100 = start + $100); empty = trails forever |
| Consistency | The best day must stay under this share of the profit |
| Best day AT the limit passes | "At or below" (Topstep, Lucid, Tradeify) or "under" (Apex) |
| Daily loss limit, When it is hit | Amount; pause new orders / close and pause / fail the account |
| Max contracts | Larger orders are refused |
| Consistency by payout # (funded) | A different limit per payout, e.g. 20, 25, 30 |
| Daily loss limit grows to … once … (funded) | Lucid's LucidScale: e.g. 60% of the best end-of-day profit once it is above $2,100 |
| Scaling levels (funded) | From a profit level: max contracts and daily loss limit |

**Payouts**

| Field | Meaning |
| --- | --- |
| Qualifying days per payout, Min profit for a qualifying day | e.g. 5 days of $150 or more |
| Minimum payout | Smallest request |
| Safety net | Profit above the start that must stay after a payout (a buffer) |
| Your share | The profit split, e.g. 90% |
| Maximum payouts | The account closes after the last one |
| Max share of profit per payout | e.g. 50% of the profit |
| Profit goal per cycle | Profit needed since the last payout, by payout number |
| Profit needed to request | Profit above the start before a payout can be requested |
| From the 2nd payout: × cycle profit | A payout is at most this multiple of the profit since the last one |
| A payout locks the drawdown | The threshold jumps to its final level on a payout |
| Caps per payout | By payout number; the last repeats |

**Inactivity (funded)**: close the account if fewer than N days made at least $X in a rolling
window.
