# Install from source

For development, or to run FundedGym without Docker.

## Requirements

- Node.js 20 or newer (22 recommended) and npm.
- Git.

## Run it

```bash
git clone https://github.com/knowtific/fundedgym && cd fundedgym
npm install
npm run build        # engine, web app, server
APP_PASSWORD=pick-a-password npm run serve
```

Open http://localhost:8787. By default the server listens on `127.0.0.1` only. To open it to
your network set `HOST=0.0.0.0` (and keep `APP_PASSWORD` set: the server refuses to listen on
the network without one).

Data goes to `./data` (change it with `DATA_DIR=/path`). All settings are in
[Configuration](../configuration.md).

## Development mode

```bash
npm run dev          # engine watch + API + Vite dev server on http://localhost:5173
npm test             # unit tests (Vitest)
npm run typecheck
```

More in [Development](../development.md).

## Import data

```bash
npm run import -- --symbol NQ path/to/file.csv path/to/folder
```

See [Getting market data](market-data.md).
