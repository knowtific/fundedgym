# The Data window

**Data** in the top bar.

![The Data window](../images/data-window.png)

| Section | What it does |
| --- | --- |
| Bars on this server | Every symbol with its first and last month and the date of the last bar |
| Download newer bars from Databento | Your Databento API key, an exact cost estimate, then download and import. See [Getting market data](../getting-started/market-data.md#3-download-from-databento-in-the-app) |
| Signal files | CSV files for the [Imported Signals](indicators.md#imported-signals) indicator: upload, see how many signals each has and the dates they cover, delete |

The Databento key is never sent back to the browser: the window shows its last four
characters. If the server sets `DATABENTO_API_KEY`, the window says so and the key cannot be
changed there.
