# Trading

You trade a **base account** (the simulation account of the session). Every order you place
is also copied into the [prop accounts](prop-accounts.md) whose copy switch is on.

## The order panel

**Trade** in the top bar shows or hides it.

![Order panel](../images/order-panel.png)

| Setting | Meaning |
| --- | --- |
| Sell / Buy | The side; both show the last price |
| Market / Limit / Stop | Order type. Limit and stop orders need a price (the ± buttons move it a tick) |
| **Size by** | **Contracts**: a fixed number. **Risk $**: as many contracts as a loss of that many dollars at your stop allows. **Risk %**: the same, as a percentage of the account balance |
| Distances in | Points, ticks, or $ (whole position; per contract when sizing by risk) |
| Stop loss / Take profit | The bracket, as a distance from the entry. The prices and dollar amounts are shown under each |
| Risk : reward | Of the bracket |
| **Break-even at +X, stop to entry + Y** | Once the trade is X up, the stop moves to the entry plus Y (once) |
| **Trailing stop X, start after + Y** | Once the trade is Y up, the stop follows the best price at X behind, never moving back |
| Keyboard trading | Turns the Shift + key shortcuts on or off |

Risk sizing rounds **down**, so the real risk never exceeds what you set, and refuses an order
smaller than one contract instead of over-risking. The risk shown is the loss at the stop,
before commission and slippage.

The **Buy / Sell** buttons in the chart legend send a market order with these settings.

## Keyboard trading

| Keys | Action |
| --- | --- |
| Shift + B / Shift + S | Buy / sell at market (panel's size and bracket) |
| Shift + C | Close the position |
| Shift + F | Flatten: close the position and cancel every order |
| Shift + E | Move the stop to break-even |
| Shift + T | Start / stop trailing the stop |

Holding a key down sends one order, not a burst.

## Your position and orders

![Position on the chart](../images/position.png)

- The position line shows side, size and open P&L. The stop line reads **SL**, **BE** or
  **TRAIL** depending on what last moved it.
- **Drag** the stop, target or a working order to change it. **Right-click** a line for: move
  stop to break-even, trail, remove stop or target, close, flatten, cancel order.

The bottom panel:

![Positions](../images/positions-table.png)

| Tab | Contents |
| --- | --- |
| Positions | The open position. Edit the stop or target price in place; **BE**, **Trail**, **Close ½**, **Close** |
| Orders | Working limit and stop orders: edit price, stop and target, cancel |
| History | Every closed trade. Click one to open its [journal](journal.md); **Export CSV** |
| Summary | Headline numbers; **Full results report** opens [Results](results.md) |
| Prop accounts | See [Prop accounts](prop-accounts.md) |

**Flatten** (top right of the panel) closes everything.

## How orders fill

The replay has 1-minute bars, so FundedGym fills orders by fixed, pessimistic rules:

- An order placed at the clock fills **at the close** of the bar on screen (plus slippage for
  market orders).
- Limit and stop orders, stops and targets are checked from the **next** bar. A gap through a
  price fills at the bar's open (worse for stops, better for limits).
- If one bar reaches both the stop and the target, the **stop** fills first and the trade is
  marked "stop and target in one bar".
- A trade entered inside a bar can be stopped in that bar, but not take its target there.
- Break-even and trailing stops move after the bar's high (or low for shorts) is known: they
  are checked against the old level first. If the bar then closes through the new level, the
  trade exits there in that bar.
- Slippage (ticks, set per session) applies to market and stop fills, including stop-loss
  exits. Limits and targets fill at their price. Commission is charged per contract per side.
