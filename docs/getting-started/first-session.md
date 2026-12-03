# Tutorial: your first session

Twenty minutes, start to finish: replay a New York morning on the DEMO data, mark it up, take
a trade with a bracket, copy it into a prop-firm evaluation, and read the results.

## 1. Start a session

When FundedGym opens it shows the **Sessions** window. Choose **New session**.

![New session](../images/new-session.png)

1. **Name** it (optional).
2. **Symbol**: `DEMO` (made-up prices; your own symbols appear once you import data).
3. **Start date**: the day the replay starts, e.g. `2026-03-16`.
4. **Start at**: `NY open 09:30`. The replay starts at that time, and **Next session** jumps
   from one to the next. (`Globex open 18:00` starts at the overnight open instead.)
5. **Timeframe** of the chart (you can change it any time).
6. **Starting balance**, **commission per side** and **slippage** of your practice account
   (defaults: $50,000, $2 per contract per side, 1 tick on market and stop fills).
7. Press **Start replay**.

Everything you do from now on is saved automatically ("Saved" in the top bar).

## 2. Replay the open

![The workspace](../images/workspace.png)

The chart shows the bars up to the replay clock (top right) and nothing after it.

![Replay controls](../images/replay-bar.png)

- **▶ Play** (or **Space**) runs the replay; the speed menu sets steps per second.
- **→** moves one step, **←** one step back. **Step** sets how far a step goes (1m to 1 day).
- **Next session** (**Shift + →**) jumps to the next 09:30 open.

Press **→** a few times and watch the bar form.

## 3. Add levels

Press **/** (or **Indicators**), search "opening", add **Opening Range**. Add **Price at Time**
(the 09:29 fair price) and **Fair Value Gaps** too.

![Levels on the chart](../images/levels.png)

## 4. Draw

Pick **Fib retracement** in the left toolbar and drag from a swing high to a swing low.
**Double-click** the fib to open its settings: tick or untick levels, extend the lines,
reverse it, change colours. **Ok** keeps the changes, **Cancel** undoes them.

![Fib settings](../images/drawing-settings.png)

Press and hold a toolbar button to see every tool in its group. More in
[Drawing tools](../guides/drawing-tools.md).

## 5. Open a prop evaluation

In the bottom panel open **Prop accounts**, pick **Apex 50K Intraday** and press
**Add account**. Its copy switch is on: every trade you take from now on is copied into it.

## 6. Take a trade

The **order panel** on the right sets the size and the bracket of every order:

![Order panel](../images/order-panel.png)

1. **Size by**: `Risk $` with `800` means "as many contracts as an $800 loss at my stop allows".
2. **Stop loss** 20 points, **Take profit** 40 points.
3. Tick **Break-even at +20**: once the trade is 20 points up, its stop moves to the entry.
4. Press **Buy** (or **Shift + B**).

The position, its stop and target appear on the chart. Drag them to move them.

![A position](../images/position.png)

Press **Play** and watch it run. The stop line reads **BE** once it has moved to break-even.

## 7. Read the results

Trade a few more sessions (**Next session**, trade, repeat), then open **Results** in the top
bar.

![Results](../images/results-overview.png)

Net P&L, win rate, profit factor, drawdown, Sharpe and Sortino, the equity curve, and every
day. The **Compare account types** tab replays your trades through every firm's rules: which
account would have paid you the most?

## Next

- [Trading](../guides/trading.md): limit and stop orders, trailing stops, keyboard trading
- [Prop accounts](../guides/prop-accounts.md): payouts, auto-activate, auto-rebuy
- [Trade journal](../guides/journal.md): notes and screenshots on each trade
- [Getting market data](market-data.md): replay real NQ, ES or any futures
