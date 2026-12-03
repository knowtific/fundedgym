# Troubleshooting

First look at the logs: `docker compose logs --tail 50 fundedgym` (or the terminal running
`npm run serve`). In the browser, the developer console (F12) shows client errors.

## Starting up

**The container stops at once; the log says "Refusing to listen on 0.0.0.0 without APP_PASSWORD".**
Set `APP_PASSWORD` in `.env` and `docker compose up -d` again. (Or make it local-only: see
[Install with Docker](../getting-started/install-docker.md#only-on-this-machine).)

**The log says "Refusing to start: APP_PASSWORD is still the example value" or "shorter than 8
characters".** Put a real password of 8 or more characters in `.env`, then `docker compose up -d`.

**"port is already allocated" / "address already in use".** Another program uses 8787. Set
`FUNDEDGYM_PORT=8788` in `.env` and open http://localhost:8788.

**"permission denied" on `/data`.** The container runs as uid 1000. Fix the folder's owner:
`sudo chown -R 1000:1000 ./data`.

**`docker compose ps` shows "(unhealthy)".** Read the logs. The health check calls
`/api/health` inside the container; it fails while the server is not running.

**`APP_PASSWORD_FILE=… cannot be read`.** The secret file is not mounted where the variable says.

**After a reboot it does not open.** Docker did not start with the computer. Linux:
`sudo systemctl enable docker`, then `sudo systemctl start docker`. Windows and macOS: start Docker
Desktop, and switch on Settings > General > **Start Docker Desktop when you sign in**. FundedGym
then starts by itself, unless you had stopped it with `docker compose stop`: run
`docker compose up -d` once.

## In the browser

**It keeps asking for the password.** Any user name, and the password from `.env`. After
changing `.env`, restart the container (`docker compose up -d`).

**"Too many wrong passwords. Try again in a few minutes."** 10 wrong passwords in 10 minutes lock
new logins for 5 minutes. Wait, or restart the container (`docker compose restart`) to clear it.
Tabs that were already logged in keep working. If it keeps happening, something on your network
is guessing the password: keep FundedGym off the internet or behind a VPN.

**"This FundedGym only answers on localhost."** A local-only install was opened through another
name or address (a LAN IP, a custom host name). Open http://localhost:8787 on the same computer,
or set `APP_PASSWORD` to use it from other machines.

**Requests fail with HTTP 403 or 415 from a script.** State-changing API calls must send
`Content-Type: application/json` (or `text/csv` for signals, `image/png` for screenshots), never
`text/plain` or a form type, and must not come from another website.

**The top bar says "Not saved".** The browser cannot reach the server (it restarted, or the
network dropped). It retries every 2 seconds; your work is kept in the page until then.

**Keyboard shortcuts do nothing.** A text field or a window has the focus: click the chart.
Trading keys (Shift + B…) also need **Keyboard trading** ticked in the order panel.

**The chart stays empty or "Loading bars…".** The start date has no data: pick a date inside the
range shown under the form ("Data available …"). Weekends and holidays move to the next trading day.

## Data

**My imported symbol does not appear.** Reload the page. Check the import printed
"done: N rows". The symbol is the `--symbol` you passed.

**"timestamp without a timezone" / rows refused.** Add `Z` or an offset to the times
(`2026-06-01T13:30:00Z`). FundedGym refuses to guess, because a wrong guess shifts every session.

**"contains more than one instrument".** A raw Databento file mixed several contracts. Request a
continuous symbol (`NQ.v.0`) or split the file per contract.

**Sessions start at the wrong time.** The symbol's timezone is wrong: unknown symbols default to
New York. Re-import with `--timezone`, or fix `bars/<SYMBOL>/symbol.json`.

**Databento: "Add your Databento API key first" / "HTTP 401".** The key is missing or wrong:
save it again in the Data window, or check `DATABENTO_API_KEY`.

**Databento: an error about the end date.** Databento has not published that day yet. Pick an
earlier **To** date (it is not included in the download).

## Trading and prop accounts

**"Order rejected: more than N contracts".** The prop account's contract limit (or its scaling
level). The order still went to your base account.

**"Locked for today (daily loss limit)".** The account hit its daily loss limit; it trades again
next session.

**"No new orders after 16:59 until the next session".** The firm requires being flat by its
close (Apex 16:59, Topstep 16:10 New York).

**"Not copied to …".** A prop account refused an action (it is locked, failed, or never had the
position). The base account is not affected.

**The Payout button is disabled.** Hover it, or open the account's detail: it shows exactly what
is missing (qualifying days, profit goal, minimum balance, consistency…).

**Results differ from the firm's dashboard.** FundedGym uses 1-minute bars and pessimistic fill
rules (see [Trading → How orders fill](../guides/trading.md#how-orders-fill)). Also check the
account type's rules against the firm's current ones; you can [edit
them](../guides/account-types.md#firms-change-their-rules-edit-them).

## Start over

To reset everything, stop FundedGym and move `./data` away (don't delete it until you are sure):

```bash
docker compose down && mv data data.old && docker compose up -d
```

A fresh install starts with the DEMO data again.

## Still stuck

Open an [issue](https://github.com/knowtific/fundedgym/issues) with the logs, what you did, and
the version you run:

```bash
docker inspect ghcr.io/knowtific/fundedgym:latest --format '{{index .Config.Labels "org.opencontainers.image.version"}}'
```

Never paste your password, API key or market data.
