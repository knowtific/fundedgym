# Backup and restore

Everything FundedGym keeps is in one folder: `./data` next to `docker-compose.yml` (or the
named volume / `DATA_DIR` you chose). Back it up and you can rebuild everything.

## Back up

```bash
cd fundedgym
docker compose stop                                  # a consistent copy
tar -czf fundedgym-backup-$(date +%F).tar.gz data .env
docker compose start
```

Stopping is optional (sessions are written atomically), but makes sure nothing is mid-save.

Without the market data (it can be re-imported, and it is the bulk of the size):

```bash
tar -czf fundedgym-settings-$(date +%F).tar.gz --exclude='data/bars' data .env
```

## Restore

```bash
cd fundedgym
docker compose down
tar -xzf fundedgym-backup-2026-12-03.tar.gz          # recreates ./data and .env
docker compose up -d
```

## Move to another machine

Copy `docker-compose.yml`, `.env` and `data/` to the new machine, then `docker compose up -d`.

## What not to share

`data/bars` is your licensed market data and `databento.json` holds your API key: don't put
either anywhere public.
