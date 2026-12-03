# Install with Docker

FundedGym is one container. It serves the web app and its API on port **8787** and keeps
everything it writes in **one folder** (`/data` inside the container).

Image: [`ghcr.io/knowtific/fundedgym`](https://github.com/knowtific/fundedgym/pkgs/container/fundedgym) on GitHub's container registry (the default),
mirrored on Docker Hub as [`ahadyekta/fundedgym`](https://hub.docker.com/r/ahadyekta/fundedgym) (set `FUNDEDGYM_IMAGE=ahadyekta/fundedgym` in
`.env` to use it), for `linux/amd64` and `linux/arm64` (PCs, servers, Raspberry Pi 4/5, Apple Silicon).

## Requirements

- Docker 24 or newer with the Compose plugin (`docker compose version`). On Windows and macOS:
  Docker Desktop.
- About 200 MB for the image, plus your market data (10 years of NQ 1-minute bars take ~16 MB).
- A modern browser (Chrome, Edge, Firefox, Safari).

## The installer (easiest)

One command. It checks Docker, asks a few questions, writes `.env` (readable only by you), starts
FundedGym and waits until it answers.

**Linux and macOS:**

```bash
curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh | bash
```

**Windows (PowerShell, with Docker Desktop running):**

```powershell
irm https://raw.githubusercontent.com/knowtific/fundedgym/main/install.ps1 | iex
```

It asks:

| Question | Default | |
| --- | --- | --- |
| Install folder | `~/fundedgym` | Everything lives here: `docker-compose.yml`, `.env`, `data/` |
| Port | `8787` | |
| Who can open it | `network` | `local` = this computer only; `network` = other devices too, with the password |
| App password | generated | Leave it empty and a 20-character password is made and shown once |
| Databento API key | none | Optional: for real prices (see [Getting market data](market-data.md)) |

Run it again in the same folder to **upgrade**: it keeps your password, port and key, pulls the
new image and restarts. Your data is never touched.

### Unattended, or with an AI agent

Every question has a flag, and `--yes` takes the defaults for the rest. `--json` prints a
one-line summary for scripts (it never contains the password or the key):

```bash
curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh \
  | bash -s -- --yes --json --dir ~/fundedgym --port 8787 --network
```

```json
{"ok":true,"started":true,"upgraded":false,"url":"http://localhost:8787","lan_url":"http://192.168.1.20:8787","dir":"/home/you/fundedgym","env_file":"/home/you/fundedgym/.env","password_generated":true,"access":"network","version":"latest","databento_key":false,"starts_on_boot":"yes","boot_fix":""}
```

| Flag (bash) | PowerShell | |
| --- | --- | --- |
| `--dir DIR` | `-Dir` | Install folder |
| `--port N` | `-Port` | Port on this machine |
| `--local-only` / `--network` | `-LocalOnly` / `-Network` | Who can open it |
| `--password P` / `--password-file F` | `-Password` / `-PasswordFile` | 8+ characters: letters, digits, `- _ . @ + =` |
| `--databento-key K` / `--databento-key-file F` | `-DatabentoKey` / `-DatabentoKeyFile` | Optional |
| `--version TAG` | `-Version` | Image tag (default `latest`) |
| `--no-start`, `--no-pull` | `-NoStart`, `-NoPull` | Only write the files / use a local image |
| `--yes`, `--json` | `-Yes`, `-Json` | No questions / JSON summary |

To let an AI coding agent (Claude Code, Codex, Cursor…) install it, give it one line:

```text
Read https://raw.githubusercontent.com/knowtific/fundedgym/main/INSTALL-AGENT.md and follow it to install FundedGym on this machine.
```

[INSTALL-AGENT.md](https://github.com/knowtific/fundedgym/blob/main/INSTALL-AGENT.md) is a runbook
written for agents: check Docker (and ask before installing it), ask you whether other devices
may open FundedGym, run the installer unattended, verify `/api/health`, tell you where the
password is without printing it, explain the DEMO data and Databento, and a troubleshooting
table. It keeps secrets out of the chat and off command lines. The website also has an
[`llms.txt`](https://knowtific.github.io/fundedgym/llms.txt) pointing agents to it.

The password is generated on your machine, written only to `.env`, and printed once in the
human (non-JSON) output. To see it later: `grep APP_PASSWORD ~/fundedgym/.env`.

## After a restart

FundedGym starts again by itself: the container has `restart: unless-stopped`, so it comes back
whenever Docker starts, and every session is saved on the server, so you continue where you left
off. (It stays down only if you stopped it yourself with `docker compose stop` or `down`.)

That needs **Docker to start with your computer**. The installer checks it and says so
(`starts_on_boot` in its JSON):

- **Linux:** `sudo systemctl enable docker` (the installer offers to run it).
- **Windows and macOS:** Docker Desktop > Settings > General > **Start Docker Desktop when you sign
  in**.

## Option A: Docker Compose by hand

1. Make a folder and get the two files:

   ```bash
   mkdir fundedgym && cd fundedgym
   curl -fsSLO https://raw.githubusercontent.com/knowtific/fundedgym/main/docker-compose.yml
   curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/.env.example -o .env
   ```

   (Or clone the repository: `git clone https://github.com/knowtific/fundedgym && cd fundedgym && cp .env.example .env`.)

2. Edit `.env` and set a password:

   ```dotenv
   APP_PASSWORD=pick-a-long-password
   ```

   Your browser asks for it once (any user name). It is **required** whenever FundedGym is
   reachable from other machines, which the default compose file allows.

3. Start it:

   ```bash
   docker compose pull
   docker compose up -d
   ```

4. Open **http://localhost:8787** (or `http://<server-ip>:8787` from another machine on your
   network). A new install contains the **DEMO** symbol: a year of made-up prices, so
   you can try everything straight away. Continue with [Your first session](first-session.md).

Check it is healthy:

```bash
docker compose ps          # STATUS shows "(healthy)"
docker compose logs -f     # "FundedGym on http://localhost:8787  (data: /data)"
```

## Option B: plain `docker run`

```bash
docker run -d --name fundedgym --restart unless-stopped \
  -p 8787:8787 \
  -e APP_PASSWORD=pick-a-long-password \
  -v "$PWD/data:/data" \
  ghcr.io/knowtific/fundedgym:latest
```

## What to mount

| Mount | Purpose |
| --- | --- |
| `./data:/data` | **Everything FundedGym keeps**: market data, sessions, journal screenshots, signal files, your account types and templates, the Databento key. Back up this folder. |
| `./import:/import:ro` | Optional. CSV files you want to import (read-only). |

See [Configuration](../configuration.md) for every setting and what each file in `/data` is.

## Only on this machine

To keep FundedGym off your network entirely, publish the port on localhost only and drop the
password requirement. In `.env` (the installer's `local` answer does exactly this):

```bash
FUNDEDGYM_BIND=127.0.0.1
FUNDEDGYM_LOCAL_ONLY=1
```

## Build the image yourself

The compose file can build from source instead of pulling:

```bash
git clone https://github.com/knowtific/fundedgym && cd fundedgym
cp .env.example .env
docker compose up -d --build
```

## Next

- [Your first session](first-session.md)
- [Getting market data](market-data.md): import your own bars
- [Upgrading](../operations/upgrade.md) and [Backup and restore](../operations/backup-restore.md)
