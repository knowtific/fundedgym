# Configuration

FundedGym is configured with environment variables. With Docker Compose they come from the
`.env` file next to `docker-compose.yml` (copy `.env.example`), which Compose reads
automatically. Never commit `.env`.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_PASSWORD` | none | Password for the whole app (HTTP basic auth; any user name). **Required** when the server listens on the network, and then at least 8 characters and not the example `change-me` |
| `APP_PASSWORD_FILE` | | Read the password from this file instead (Docker / Kubernetes secrets) |
| `DATABENTO_API_KEY` | none | Your Databento key. Optional: you can paste it in the Data window instead. When set here, the app cannot change or forget it |
| `DATABENTO_API_KEY_FILE` | | Read the key from this file |
| `FUNDEDGYM_LOCAL_ONLY` | `0` | `1` lets the container listen without a password because the host only publishes the port on `127.0.0.1` |
| `DATA_DIR` | `/data` (image), `./data` (source) | Where everything is stored |
| `HOST` | `0.0.0.0` (image), `127.0.0.1` (source) | Address to listen on |
| `PORT` | `8787` | Port inside the container |
| `WEB_DIST` | `apps/web/dist` | The built web app (only for unusual setups) |

Docker Compose only (in `.env`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `FUNDEDGYM_PORT` | `8787` | Port on the host |
| `FUNDEDGYM_BIND` | `0.0.0.0` | Host address the port is published on. `127.0.0.1` = this computer only (then set `FUNDEDGYM_LOCAL_ONLY=1`) |
| `FUNDEDGYM_CONTAINER` | `fundedgym` | Container name, to run two installs side by side |
| `FUNDEDGYM_IMAGE` | `ghcr.io/knowtific/fundedgym` | Image to run. The same image is on Docker Hub as `ahadyekta/fundedgym` |
| `FUNDEDGYM_TAG` | `latest` | Version to run. Pin it (e.g. `0.1.0`) to upgrade only when you choose |

## Secrets and API keys

FundedGym has two secrets: the **app password** and, if you use it, your **Databento API key**.

**The simple way: `.env`.** Compose reads `.env` and passes `APP_PASSWORD` and
`DATABENTO_API_KEY` to the container. Keep the file private (`chmod 600 .env`).

**The Databento key in the app.** Leave `DATABENTO_API_KEY` empty and paste the key in
**Data → Download newer bars**. It is stored in `DATA_DIR/databento.json` (file mode 600) on
the server and never sent back to the browser.

**Docker secrets.** Every secret also has a `_FILE` form, so it never appears in
`docker inspect` or the environment:

```yaml
services:
  fundedgym:
    image: ghcr.io/knowtific/fundedgym:latest
    environment:
      APP_PASSWORD_FILE: /run/secrets/fundedgym_password
      DATABENTO_API_KEY_FILE: /run/secrets/databento_key
    secrets: [fundedgym_password, databento_key]
    volumes: ["./data:/data"]
    ports: ["8787:8787"]
secrets:
  fundedgym_password:
    file: ./secrets/password.txt
  databento_key:
    file: ./secrets/databento.txt
```

The password protects everything, including your market data: sharing an unprotected instance
means redistributing your data vendor's data. The server refuses to listen on the network
without one, or with the example `change-me`, or with one shorter than 8 characters.

## Security

What the server does for you, with no setting to turn on:

- **Password guessing is slowed down.** After 10 wrong passwords within 10 minutes from one
  address, that address gets "Too many wrong passwords" (HTTP 429) for 5 minutes. A browser that
  has already logged in keeps working during that time, so someone guessing cannot lock you out
  of a tab you have open.
- **Other websites cannot use your login.** A page on another site cannot make your browser change
  anything in FundedGym (start a Databento download, delete a session). Such requests get HTTP 403
  or 415.
- **Without a password it only answers to `localhost`.** A local-only install (`FUNDEDGYM_LOCAL_ONLY=1`,
  or running from source on `127.0.0.1`) refuses requests addressed to any other name (HTTP 421),
  which stops a web page from reaching it through DNS rebinding. Open it as
  http://localhost:8787, not through another host name.
- **Uploads have size limits** (signals 20 MB, screenshots 8 MB, everything else 2 MB), enforced
  while the upload arrives.
- **Strict browser headers:** the page cannot be framed by another site, and loads only its own
  scripts.

To report a security problem, see [SECURITY.md](https://github.com/knowtific/fundedgym/blob/main/SECURITY.md).

## Volumes

| Container path | Mount | Purpose |
| --- | --- | --- |
| `/data` | `./data:/data` (or a named volume) | Everything FundedGym keeps. **Back it up.** |
| `/import` | `./import:/import:ro` | Optional. CSV files to import |

The container runs as the unprivileged user `node` (uid 1000). If your `./data` folder belongs
to another user and the logs say "permission denied", run
`sudo chown -R 1000:1000 ./data`.

## What is stored where

Everything lives in `DATA_DIR`:

| Path | Contents |
| --- | --- |
| `bars/<SYMBOL>/symbol.json` | The symbol's settings (tick size, point value, timezone, sessions) |
| `bars/<SYMBOL>/<YYYY-MM>.json.gz` | One month of 1-minute bars (compact, gzipped) |
| `sessions/<id>.json` | One practice session: clock, charts, indicators, drawings, trades, prop accounts, journal |
| `shots/<id>.png` | Journal screenshots |
| `signals/<name>.csv` | Imported signal files |
| `account-types.json` | Your account types and your edits of the built-in ones |
| `templates.json` | Layout templates and default drawing styles |
| `databento.json` | The Databento key, if you saved it in the app |
| `import-tmp/` | Temporary Databento downloads (removed after import) |

## Ports and the network

The default compose file publishes port 8787 on every interface, so other machines on your
network can use FundedGym (with the password). For a reverse proxy (Caddy, nginx, Traefik) with
HTTPS, point it at `http://fundedgym:8787` and keep `APP_PASSWORD` set. To keep it on one
machine, see [Install with Docker → Only on this machine](getting-started/install-docker.md#only-on-this-machine).
