# Built-in account types

Generated from `packages/engine/src/prop.ts` and `firms.ts` by `scripts/docs/account-types.mjs`. Every type can be
edited in the app ([Account types](../guides/account-types.md)). Each firm section says where and when its rules were read.

Legend: EOD = trails the end-of-day balance; intraday = trails equity in real time. "(≤)" = a best day exactly at the
consistency limit passes, "(<)" = it must be under. Daily loss limit (DLL) actions: pause (the trade runs), close + pause, fails.

## Apex

_Read from apextraderfunding.com (help center articles + product data) on 2026-12-02. List prices, Tradovate; Rithmic/WealthCharts activation can differ by a few dollars, and Rithmic/WealthCharts evaluations stop trailing at the target balance (Tradovate never does). Firms change rules: check theirs._

| Type | Price | Activation | Target / min days | Evaluation drawdown · DLL · consistency | Funded drawdown · DLL · consistency | Payouts | Split |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Apex 25K Intraday | $167 | $115 | $1,500 / 1 | $1,000 intraday · — · — | $1,000 intraday, locks +$100 · $500 (close + pause), rises by level · 50% (<) | 5 days ≥ $100; buffer $1,100; caps $1,000 / $1,000 / $1,000 / $1,000 / $1,000 / $1,000; min $500; max 6 | 100% |
| Apex 25K Intraday (No Activation Fee) | $690 | $0 | $1,500 / 1 | $1,000 intraday · — · — | $1,000 intraday, locks +$100 · $500 (close + pause), rises by level · 50% (<) | 5 days ≥ $100; buffer $1,100; caps $1,000 / $1,000 / $1,000 / $1,000 / $1,000 / $1,000; min $500; max 6 | 100% |
| Apex 25K EOD | $490 | $149 | $1,500 / 1 | $1,000 EOD · $500 (close + pause) · — | $1,000 EOD, locks +$100 · $500 (close + pause), rises by level · 50% (<) | 5 days ≥ $100; buffer $1,100; caps $1,000 / $1,000 / $1,000 / $1,000 / $1,000 / $1,000; min $500; max 6 | 100% |
| Apex 25K EOD (No Activation Fee) | $1,090 | $0 | $1,500 / 1 | $1,000 EOD · $500 (close + pause) · — | $1,000 EOD, locks +$100 · $500 (close + pause), rises by level · 50% (<) | 5 days ≥ $100; buffer $1,100; caps $1,000 / $1,000 / $1,000 / $1,000 / $1,000 / $1,000; min $500; max 6 | 100% |
| Apex 50K Intraday | $249 | $119 | $3,000 / 1 | $2,000 intraday · — · — | $2,000 intraday, locks +$100 · $1,000 (close + pause), rises by level · 50% (<) | 5 days ≥ $200; buffer $2,100; caps $1,500 / $2,000 / $2,500 / $2,500 / $3,000 / $3,000; min $500; max 6 | 100% |
| Apex 50K Intraday (No Activation Fee) | $890 | $0 | $3,000 / 1 | $2,000 intraday · — · — | $2,000 intraday, locks +$100 · $1,000 (close + pause), rises by level · 50% (<) | 5 days ≥ $200; buffer $2,100; caps $1,500 / $2,000 / $2,500 / $2,500 / $3,000 / $3,000; min $500; max 6 | 100% |
| Apex 50K EOD | $599 | $149 | $3,000 / 1 | $2,000 EOD · $1,000 (close + pause) · — | $2,000 EOD, locks +$100 · $1,000 (close + pause), rises by level · 50% (<) | 5 days ≥ $250; buffer $2,100; caps $1,500 / $1,500 / $2,000 / $2,500 / $2,500 / $3,000; min $500; max 6 | 100% |
| Apex 50K EOD (No Activation Fee) | $1,190 | $0 | $3,000 / 1 | $2,000 EOD · $1,000 (close + pause) · — | $2,000 EOD, locks +$100 · $1,000 (close + pause), rises by level · 50% (<) | 5 days ≥ $250; buffer $2,100; caps $1,500 / $1,500 / $2,000 / $2,500 / $2,500 / $3,000; min $500; max 6 | 100% |
| Apex 100K Intraday | $790 | $139 | $6,000 / 1 | $3,000 intraday · — · — | $3,000 intraday, locks +$100 · $1,750 (close + pause), rises by level · 50% (<) | 5 days ≥ $250; buffer $3,100; caps $2,000 / $2,500 / $3,000 / $3,000 / $4,000 / $4,000; min $500; max 6 | 100% |
| Apex 100K Intraday (No Activation Fee) | $1,290 | $0 | $6,000 / 1 | $3,000 intraday · — · — | $3,000 intraday, locks +$100 · $1,750 (close + pause), rises by level · 50% (<) | 5 days ≥ $250; buffer $3,100; caps $2,000 / $2,500 / $3,000 / $3,000 / $4,000 / $4,000; min $500; max 6 | 100% |
| Apex 100K EOD | $1,190 | $149 | $6,000 / 1 | $3,000 EOD · $1,500 (close + pause) · — | $3,000 EOD, locks +$100 · $1,750 (close + pause), rises by level · 50% (<) | 5 days ≥ $300; buffer $3,100; caps $2,000 / $2,500 / $2,500 / $3,000 / $4,000 / $4,000; min $500; max 6 | 100% |
| Apex 100K EOD (No Activation Fee) | $1,590 | $0 | $6,000 / 1 | $3,000 EOD · $1,500 (close + pause) · — | $3,000 EOD, locks +$100 · $1,750 (close + pause), rises by level · 50% (<) | 5 days ≥ $300; buffer $3,100; caps $2,000 / $2,500 / $2,500 / $3,000 / $4,000 / $4,000; min $500; max 6 | 100% |
| Apex 150K Intraday | $1,190 | $155 | $9,000 / 1 | $4,000 intraday · — · — | $4,000 intraday, locks +$100 · $2,500 (close + pause), rises by level · 50% (<) | 5 days ≥ $300; buffer $4,100; caps $2,500 / $3,000 / $3,000 / $4,000 / $4,000 / $5,000; min $500; max 6 | 100% |
| Apex 150K Intraday (No Activation Fee) | $1,890 | $0 | $9,000 / 1 | $4,000 intraday · — · — | $4,000 intraday, locks +$100 · $2,500 (close + pause), rises by level · 50% (<) | 5 days ≥ $300; buffer $4,100; caps $2,500 / $3,000 / $3,000 / $4,000 / $4,000 / $5,000; min $500; max 6 | 100% |
| Apex 150K EOD | $2,190 | $149 | $9,000 / 1 | $4,000 EOD · $2,000 (close + pause) · — | $4,000 EOD, locks +$100 · $2,500 (close + pause), rises by level · 50% (<) | 5 days ≥ $350; buffer $4,100; caps $2,500 / $3,000 / $3,000 / $3,000 / $4,000 / $5,000; min $500; max 6 | 100% |
| Apex 150K EOD (No Activation Fee) | $2,490 | $0 | $9,000 / 1 | $4,000 EOD · $2,000 (close + pause) · — | $4,000 EOD, locks +$100 · $2,500 (close + pause), rises by level · 50% (<) | 5 days ≥ $350; buffer $4,100; caps $2,500 / $3,000 / $3,000 / $3,000 / $4,000 / $5,000; min $500; max 6 | 100% |

## Topstep

_help.topstep.com (Trading Combine Parameters, Express Funded Account Parameters, Payout Policy, Daily Loss Limit, What is the Maximum Loss Limit?) and topstep.com/express-funded-account-rules, read 2026-12-02. Standard payout path; the XFA scaling plan is an image on their site and is not modelled._

| Type | Price | Activation | Target / min days | Evaluation drawdown · DLL · consistency | Funded drawdown · DLL · consistency | Payouts | Split |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Topstep 50K (Combine → Express Funded) | $49/30 days | $149 | $3,000 / 2 | $2,000 EOD, locks +$0 · $1,000 (close + pause) · 55% (≤) | $2,000 EOD, locks +$0 · $1,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $2,000; min $125 | 90% |
| Topstep 50K (Combine → Express Funded), No Activation Fee | $95/30 days | $0 | $3,000 / 2 | $2,000 EOD, locks +$0 · $1,000 (close + pause) · 55% (≤) | $2,000 EOD, locks +$0 · $1,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $2,000; min $125 | 90% |
| Topstep 100K (Combine → Express Funded) | $99/30 days | $149 | $6,000 / 2 | $3,000 EOD, locks +$0 · $2,000 (close + pause) · 55% (≤) | $3,000 EOD, locks +$0 · $2,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $3,000; min $125 | 90% |
| Topstep 100K (Combine → Express Funded), No Activation Fee | $149/30 days | $0 | $6,000 / 2 | $3,000 EOD, locks +$0 · $2,000 (close + pause) · 55% (≤) | $3,000 EOD, locks +$0 · $2,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $3,000; min $125 | 90% |
| Topstep 150K (Combine → Express Funded) | $199/30 days | $149 | $9,000 / 2 | $4,500 EOD, locks +$0 · $3,000 (close + pause) · 55% (≤) | $4,500 EOD, locks +$0 · $3,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $5,000; min $125 | 90% |
| Topstep 150K (Combine → Express Funded), No Activation Fee | $229/30 days | $0 | $9,000 / 2 | $4,500 EOD, locks +$0 · $3,000 (close + pause) · 55% (≤) | $4,500 EOD, locks +$0 · $3,000 (close + pause) · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $5,000; min $125 | 90% |

## Lucid

_support.lucidtrading.com, every LucidFlex / LucidPro / LucidDaily / LucidDirect rules article, read 2026-12-02. Prices are NOT on their help centre: these are third-party list prices (proptradingvibes.com, Feb 2026; LucidDirect 25K pipback.com; LucidDaily and LucidDirect 50K from a 2026-08 pricing card). Check yours._

| Type | Price | Activation | Target / min days | Evaluation drawdown · DLL · consistency | Funded drawdown · DLL · consistency | Payouts | Split |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lucid 25K LucidFlex | $75 | $0 | $1,250 / 0 | $1,000 EOD · — · 40% (≤) | $1,000 EOD, locks +$100 · — · — | 5 days ≥ $100; goal $0.01; ≤ 50% of profit; caps $1,000; min $500; max 5 | 90% |
| Lucid 25K LucidPro | $94.5 | $0 | $1,250 / 0 | $1,000 EOD · — · — | $1,000 EOD, locks +$100 · $600 (close + pause), grows to 60% of best day-end profit · 40% (≤) | goal $250; buffer $1,100; caps $1,000 / $1,500; min $500 | 90% |
| Lucid 25K LucidDirect (straight to funded) | $197 | $0 | — | no evaluation | $1,000 EOD, locks +$100 · — · 20% (≤) | goal $1,500 → $1,250; caps $1,000; min $500; max 5 | 90% |
| Lucid 50K LucidFlex | $130 | $0 | $3,000 / 0 | $2,000 EOD · — · 40% (≤) | $2,000 EOD, locks +$100 · — · — | 5 days ≥ $150; goal $0.01; ≤ 50% of profit; caps $2,000; min $500; max 5 | 90% |
| Lucid 50K LucidPro | $129.5 | $0 | $3,000 / 0 | $2,000 EOD · $1,200 (close + pause) · — | $2,000 EOD, locks +$100 · $1,200 (close + pause), grows to 60% of best day-end profit · 40% (≤) | goal $500; buffer $2,100; caps $2,000 / $2,500; min $500 | 90% |
| Lucid 50K LucidDaily | $185 | $0 | $3,000 / 0 | $2,000 intraday · $1,200 (close + pause) · 40% (≤) | $2,000 intraday, locks +$100 · $1,200 (close + pause) · — | goal $0.01; buffer $2,100; no cap; min $500 | 90% |
| Lucid 50K LucidDirect (straight to funded) | $520 | $0 | — | no evaluation | $2,000 EOD, locks +$100 · $1,200 (close + pause), grows to 60% of best day-end profit · 20% (≤) | goal $3,000 → $2,500; caps $2,000 / $2,000 / $2,000 / $2,500; min $500; max 5 | 90% |
| Lucid 100K LucidFlex | $230 | $0 | $6,000 / 0 | $3,000 EOD · — · 40% (≤) | $3,000 EOD, locks +$100 · — · — | 5 days ≥ $200; goal $0.01; ≤ 50% of profit; caps $2,500; min $500; max 5 | 90% |
| Lucid 100K LucidPro | $199.5 | $0 | $6,000 / 0 | $3,000 EOD · $1,800 (close + pause) · — | $3,000 EOD, locks +$100 · $1,800 (close + pause), grows to 60% of best day-end profit · 40% (≤) | goal $750; buffer $3,100; caps $2,500 / $3,000; min $500 | 90% |
| Lucid 150K LucidFlex | $345 | $0 | $9,000 / 0 | $4,500 EOD · — · 40% (≤) | $4,500 EOD, locks +$100 · — · — | 5 days ≥ $250; goal $0.01; ≤ 50% of profit; caps $3,000; min $500; max 5 | 90% |
| Lucid 150K LucidPro | $259 | $0 | $9,000 / 0 | $4,500 EOD · $2,700 (close + pause) · — | $4,500 EOD, locks +$100 · $2,700 (close + pause), grows to 60% of best day-end profit · 40% (≤) | goal $1,000; buffer $4,600; caps $3,000 / $3,500; min $500 | 90% |

## Tradeify

_help.tradeify.co (Growth Evaluation Accounts, Growth Funded Account Payout Policy, Select Evaluation Accounts, Select Flex and Select Daily Payout Policies, Lightning Funded Accounts and payout policy, Daily Loss Limit, Trailing Max Drawdowns, Consistency Rule, Tradeify Pricing Reference), read 2026-12-02. Prices are list prices; Tradeify runs frequent coupons. Parameters for accounts bought after 2026-09-01._

| Type | Price | Activation | Target / min days | Evaluation drawdown · DLL · consistency | Funded drawdown · DLL · consistency | Payouts | Split |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tradeify 25K Growth | $99 | $0 | $1,500 / 1 | $1,000 EOD · $600 (close + pause) · — | $1,000 EOD, locks +$100 · $600 (close + pause), rises by level · 35% (≤) | 5 days ≥ $100; request from +$1,500; buffer $100; caps $1,000; min $250 | 90% |
| Tradeify 25K Select → Flex payouts | $109 | $0 | $1,500 / 3 | $1,000 EOD · — · 40% (≤) | $1,000 EOD, locks +$100 · — · — | 5 days ≥ $100; goal $0 → $0.01; ≤ 50% of profit; caps $1,250; min $250 | 90% |
| Tradeify 25K Select → Daily payouts | $109 | $0 | $1,500 / 3 | $1,000 EOD · — · 40% (≤) | $1,000 EOD, locks +$100 · $500 (close + pause) · — | goal $0 → $0.01; buffer $1,100; ≤ 2× cycle profit; caps $600; min $250 | 90% |
| Tradeify 25K Lightning (straight to funded) | $345 | $0 | — | no evaluation | $1,000 EOD, locks +$100 · — · 20% → 25% → 30% (≤) | goal $1,500 → $1,000; caps $1,000; min $1,000 | 90% |
| Tradeify 50K Growth | $145 | $0 | $3,000 / 1 | $2,000 EOD · $1,250 (close + pause) · — | $2,000 EOD, locks +$100 · $1,250 (close + pause), rises by level · 35% (≤) | 5 days ≥ $150; request from +$3,000; buffer $100; caps $1,500 / $2,000 / $2,500 / $3,000; min $500 | 90% |
| Tradeify 50K Select → Flex payouts | $174 | $0 | $3,000 / 3 | $2,000 EOD · — · 40% (≤) | $2,000 EOD, locks +$100 · — · — | 5 days ≥ $150; goal $0 → $0.01; ≤ 50% of profit; caps $2,500; min $250 | 90% |
| Tradeify 50K Select → Daily payouts | $174 | $0 | $3,000 / 3 | $2,000 EOD · — · 40% (≤) | $2,000 EOD, locks +$100 · $1,000 (close + pause) · — | goal $0 → $0.01; buffer $2,100; ≤ 2× cycle profit; caps $1,250; min $250 | 90% |
| Tradeify 50K Lightning (straight to funded) | $492 | $0 | — | no evaluation | $2,000 EOD, locks +$100 · $1,250 (close + pause), rises by level · 20% → 25% → 30% (≤) | goal $3,000 → $2,000; caps $2,000 / $2,000 / $2,000 / $2,500; min $1,000 | 90% |
| Tradeify 100K Growth | $255 | $0 | $6,000 / 1 | $3,500 EOD · $2,500 (close + pause) · — | $3,500 EOD, locks +$100 · $2,500 (close + pause), rises by level · 35% (≤) | 5 days ≥ $200; request from +$4,500; buffer $100; caps $2,000 / $2,500 / $3,000 / $4,000; min $1,000 | 90% |
| Tradeify 100K Select → Flex payouts | $265 | $0 | $6,000 / 3 | $3,000 EOD · — · 40% (≤) | $3,000 EOD, locks +$100 · — · — | 5 days ≥ $200; goal $0 → $0.01; ≤ 50% of profit; caps $3,500; min $250 | 90% |
| Tradeify 100K Select → Daily payouts | $265 | $0 | $6,000 / 3 | $3,000 EOD · — · 40% (≤) | $2,500 EOD, locks +$100 · $1,250 (close + pause) · — | goal $0 → $0.01; buffer $2,600; ≤ 2× cycle profit; caps $1,750; min $250 | 90% |
| Tradeify 100K Lightning (straight to funded) | $660 | $0 | — | no evaluation | $3,500 EOD, locks +$100 · $2,250 (close + pause), rises by level · 20% → 25% → 30% (≤) | goal $6,000 → $3,500; caps $2,500 / $2,500 / $2,500 / $3,000; min $1,000 | 90% |
| Tradeify 150K Growth | $369 | $0 | $9,000 / 1 | $5,000 EOD · $3,750 (close + pause) · — | $5,000 EOD, locks +$100 · $3,750 (close + pause), rises by level · 35% (≤) | 5 days ≥ $250; request from +$6,500; buffer $100; caps $2,500 / $3,000 / $4,000 / $5,000; min $1,500 | 90% |
| Tradeify 150K Select → Flex payouts | $369 | $0 | $9,000 / 3 | $4,500 EOD · — · 40% (≤) | $4,500 EOD, locks +$100 · — · — | 5 days ≥ $250; goal $0 → $0.01; ≤ 50% of profit; caps $4,500; min $250 | 90% |
| Tradeify 150K Select → Daily payouts | $369 | $0 | $9,000 / 3 | $4,500 EOD · — · 40% (≤) | $3,500 EOD, locks +$100 · $1,750 (close + pause) · — | goal $0 → $0.01; buffer $3,600; ≤ 2× cycle profit; caps $2,500; min $250 | 90% |
| Tradeify 150K Lightning (straight to funded) | $796 | $0 | — | no evaluation | $5,250 EOD, locks +$100 · $3,000 (close + pause), rises by level · 20% → 25% → 30% (≤) | goal $9,000 → $4,500; caps $3,000 / $3,000 / $3,000 / $3,500; min $1,000 | 90% |
