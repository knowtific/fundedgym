# Indicators

Press **/** or **Indicators** in the top bar, search, and click an indicator to add it to the
selected chart. Every indicator only uses bars up to the replay clock, so none of them can see
the future.

![Indicators](../images/indicators.png)

## The catalogue (30)

| Category | Indicators |
| --- | --- |
| Moving averages | Moving Average, Moving Average Exponential, Moving Average Weighted, Hull Moving Average, VWAP (session) |
| Bands & channels | Bollinger Bands, Keltner Channels, Donchian Channels |
| Oscillators | RSI, MACD, Stochastic, CCI, Williams %R, Momentum, Rate Of Change |
| Trend | Directional Movement Index (ADX), Parabolic SAR, Supertrend |
| Volatility | Average True Range |
| Volume | Volume, On Balance Volume, Money Flow Index |
| Levels & sessions | Previous Day High / Low / Close, Pivot Points Standard, Trading Sessions, Opening Range, Price at Time, Fair Value Gaps, Contract Roll Days, Imported Signals |

Definitions follow TradingView's built-ins, so values match what you are used to.

## Managing indicators

Hover an indicator's name in the chart legend for its buttons: **hide / show**, **settings**
(inputs and colours) and **remove**. Oscillators open in their own pane below the chart.

## Levels for intraday trading

![Levels](../images/levels.png)

| Indicator | What it draws | Settings |
| --- | --- | --- |
| **Opening Range** | A box over the first minutes after the open, then its high, low and middle for the rest of the day | Start (default 09:30), length in minutes (15) |
| **Price at Time** | The close of the 1-minute bar at a time of day, held for the rest of the day. 09:29 = the last price before the New York open (a "fair price") | Time (09:29). Exact on 1m to 30m charts |
| **Fair Value Gaps** | 3-candle gaps, shaded until price fills them | Minimum size, how far to extend, keep filled gaps, colours |
| **Previous Day High / Low / Close** | Yesterday's levels (the trading day starts 18:00 New York for CME futures) | |
| **Trading Sessions** | Boxes around Asia, London, New York AM and PM | Names, times and colours of four sessions |
| **Contract Roll Days** | A dashed line on CME equity-index roll days (8 days before each quarterly expiry), labelled e.g. "Roll Z25 → H26" | Colour |

## Imported Signals

Draws arrows from a CSV of signals: for example the trades file of your own backtester. Each
arrow appears only when the replay reaches its time, so you can practise reading your system's
signals live.

1. Add **Imported Signals**: its settings open.
2. Choose a file, or **Upload CSV…**.
3. Optionally hide skipped signals, or draw arrows at the candle instead of the file's price
   (for signals priced in another instrument).

The file needs a time with a timezone and a side per row; the columns are listed in
[Data format](../data-format.md#signal-files-chart-markers). Manage files in the
[Data window](data-window.md).
