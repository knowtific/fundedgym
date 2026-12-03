# Replay and charts

![The workspace](../images/workspace.png)

## The replay clock

The replay moves in 1-minute bars. Charts on any timeframe only ever show bars up to the
clock (top right): a 1-hour candle grows minute by minute as you step, exactly as it would
have live. Nothing after the clock is ever sent to the chart, indicators included.

![Replay controls](../images/replay-bar.png)

| Control | What it does |
| --- | --- |
| ◀ (**←**) | One step back |
| ▶ / ❚❚ (**Space**) | Play / pause |
| ▶❚ (**→**) | One step forward |
| **Step** | How far one step moves: to the close of the next 1m, 5m, 15m, 30m, 1h, 4h, daily or weekly candle |
| Speed | Steps per second while playing (1 to 300) |
| **Next session** (**Shift + →**) | Jump to the next session open, running every bar in between (stops and targets still fill) |
| Session | What "session" means: `NY open 09:30` or `Globex open 18:00` |
| ⇥ | Scroll every chart to the latest bar |

## Timeframes

1m, 5m, 15m, 30m, 1h, 4h, D and W in the top bar. With several charts, the buttons set the
timeframe of the **selected** chart (click a chart to select it).

A daily candle is one trading day (18:00 to 17:00 New York for CME futures). A weekly candle runs
from the Sunday evening open to Friday's close and is dated on its Monday. A daily or weekly chart
loads months of history behind the replay clock (8 for daily, 24 for weekly), and scrolling left
past the start loads older months.

## Layouts

The grid button in the top bar shows 1 to 4 chart layouts. Each chart keeps its own timeframe
and indicators; drawings are shared by all of them (a trend line drawn on the 1m chart is on
the 1h chart too).

![Two charts](../images/multi-chart.png)

Save a layout you like as a [template](templates.md).

## The chart

- Scroll and drag to pan, mouse wheel to zoom, drag the price scale to stretch it.
- The legend (top left) shows open/high/low/close and each indicator's value under the cursor.
- **Buy / Sell** buttons in the legend send a market order with the order panel's settings.
- Your position, its stop and target, and working orders are lines on the chart: drag them to
  move them, right-click for more.
