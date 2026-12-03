# Upgrading

Your data lives in the `/data` volume, not in the container, so upgrading replaces the program
and keeps every session, bar, setting and screenshot.

## Docker Compose

```bash
cd fundedgym
docker compose pull          # get the new image
docker compose up -d         # restart on it
docker compose ps            # "(healthy)" within a few seconds
```

Then reload the page in your browser.

Before a big upgrade, [back up](backup-restore.md) `./data` first. It takes seconds.

## Pin a version

`latest` moves with every release. To upgrade only when you decide, pin a version in `.env`:

```dotenv
FUNDEDGYM_TAG=0.1.0
```

Change the number and run `docker compose pull && docker compose up -d` when you want the next one.

## Roll back

Set `FUNDEDGYM_TAG` to the previous version and run `docker compose up -d`. If the newer version
changed saved data and the older one cannot read it, restore your backup of `./data`.

## Built from source

```bash
git pull
docker compose up -d --build      # Docker
# or, without Docker:
npm install && npm run build && npm run serve
```

## What changes between versions

Built-in firm rules are updated as firms change them. Accounts you already opened keep the rules
they were opened with; new accounts use the new rules. If you [edited a built-in
type](../guides/account-types.md#firms-change-their-rules-edit-them), your version stays in force
until you press **Reset to the firm's rules**.
