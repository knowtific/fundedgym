# Sessions

A **session** is one practice run: a symbol, a start date, and everything you did in it. The
replay position, charts, indicators, drawings, trades, prop accounts and journal are all saved
in it, automatically, every couple of seconds.

![Sessions](../images/sessions.png)

## Start, continue, delete

- **Sessions** (top bar) opens the window. FundedGym also opens it at start-up.
- **Continue** picks up exactly where you left off: same bar, same open position and orders,
  same accounts. You can close the browser in the middle of a trade.
- **New session**: see [Your first session](../getting-started/first-session.md#1-start-a-session)
  for every field.
- The bin icon deletes a session, with its journal screenshots. This cannot be undone.

The top bar shows **Saved**, **Saving…** or **Not saved** (the server could not be reached;
it retries).

## Going back in time

**←** steps back. If you had traded after that point, FundedGym asks first: going back deletes
the orders and trades made after the new clock, like replaying the day again. Prop accounts
opened later are removed the same way.

## Where sessions live

On the server, one file per session in `DATA_DIR/sessions/`. See
[Configuration](../configuration.md#what-is-stored-where).
