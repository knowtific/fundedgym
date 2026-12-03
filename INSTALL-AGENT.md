# Installing FundedGym: instructions for an AI agent

You are an AI coding agent (Claude Code, Codex, Cursor or similar) asked to install FundedGym on
the user's machine. Follow these steps in order. This file is the whole procedure: you do not need
to read the source code.

FundedGym is a self-hosted bar-replay backtester for futures with simulated prop-firm accounts.
It runs as one Docker container with a web UI on a local port. Docs:
https://knowtific.github.io/fundedgym/docs/

## Rules

- **Ask the user, never guess, for these:** who may open it (this computer only, or other devices
  on their network too), and anything that installs software, needs `sudo`, or changes a firewall.
- **Secrets stay out of the chat and out of command lines.** Do not ask the user to paste a
  password or an API key into the conversation, do not put one on a command line, and do not print
  one. The installer generates the app password itself and stores it in a file; the user reads
  it there. The Databento key is entered by the user in the app (see step 7).
- Do not expose FundedGym to the internet (no port forwarding, tunnels or public IPs). It is a
  single-user app meant for one machine or a home network.
- Do not delete or overwrite an existing install folder. Running the installer again in the same
  folder is the supported upgrade, and it keeps the settings and data.
- If a step fails, stop, show the user the error, and use the Troubleshooting table below. Do not
  improvise around a failure with other tools.

## 1. Check the machine

Find the operating system, then check Docker:

```bash
docker version --format '{{.Server.Version}}'   # Docker is installed and running
docker compose version                          # Compose v2 is available
```

- **Both work:** continue.
- **`docker` not found:** tell the user Docker is required and ask before installing it.
  Linux: https://docs.docker.com/engine/install/ (then add the user to the `docker` group and
  have them log out and in). macOS and Windows: Docker Desktop, https://docs.docker.com/desktop/
  (the user installs and starts it). Wait for the user, then check again.
- **"Cannot connect to the Docker daemon" / "permission denied":** Docker is installed but not
  running, or this user may not use it. Ask the user to start Docker Desktop, or on Linux run
  `sudo systemctl start docker` / join the `docker` group (ask first: it needs `sudo`).
- **`docker compose` missing:** Docker is too old. Ask the user to update it.

Needs about 300 MB of disk. Works on amd64 and arm64 (including Apple Silicon and Raspberry Pi 4/5).

## 2. Ask the user one question

> Should FundedGym be reachable only from this computer, or also from other devices on your
> network (phone, tablet, another PC)? Other devices will need a password, which I'll have the
> installer generate and save for you.

- This computer only: use `--local-only`.
- Other devices too: use `--network`.

Also confirm the folder (default `~/fundedgym`, on Windows `%USERPROFILE%\fundedgym`) if the user
cares, and that port 8787 is fine. If an install already exists in that folder, tell the user this
will upgrade it.

## 3. Run the installer

**Linux and macOS:**

```bash
curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh \
  | bash -s -- --yes --json --network            # or --local-only
```

Add `--dir PATH` or `--port N` if the user chose them.

**Windows (PowerShell):**

```powershell
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/knowtific/fundedgym/main/install.ps1 -OutFile "$env:TEMP\fundedgym-install.ps1"
powershell -ExecutionPolicy Bypass -File "$env:TEMP\fundedgym-install.ps1" -Yes -Json -Network   # or -LocalOnly
```

Add `-Dir PATH` or `-Port N` if the user chose them.

The last line of output is one JSON object. Success looks like:

```json
{"ok":true,"started":true,"upgraded":false,"url":"http://localhost:8787","lan_url":"http://192.168.1.20:8787","dir":"/home/you/fundedgym","env_file":"/home/you/fundedgym/.env","password_generated":true,"access":"network","version":"latest","databento_key":false,"starts_on_boot":"yes","boot_fix":""}
```

On failure it is `{"ok":false,"error":"..."}`: see Troubleshooting. The summary never contains the
password or the key.

## 4. Verify

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8787/api/health   # expect 200
```

(Windows: `(Invoke-WebRequest -UseBasicParsing http://localhost:8787/api/health).StatusCode`.)
Use the port from the JSON `url`. With `--network`, the main page answers 401 without the
password: that is correct.

## 5. Make sure it comes back after a reboot

FundedGym restarts by itself whenever Docker starts, and every session is saved on the server, so
after a reboot the user opens the same address and continues. That only works if **Docker starts
with the computer**. Read `starts_on_boot` in the JSON:

- `"yes"`: nothing to do.
- `"no"` on Linux: `boot_fix` is `sudo systemctl enable docker`. Ask the user, then run it.
- `"no"` on macOS or Windows: `boot_fix` names the Docker Desktop setting ("Start Docker Desktop
  when you sign in"). Ask the user to switch it on.
- `"unknown"` (another Docker setup, such as Colima, OrbStack or WSL): tell the user that Docker
  must start with the computer for FundedGym to come back by itself.

## 6. Tell the user

Report, in plain words:

- **Open:** the `url` from the JSON (and the `lan_url` for other devices, when there is one).
- **Sign in:** any user name, and the app password. Do not print it. Tell them where it is:
  the `APP_PASSWORD=` line of the `env_file` from the JSON, for example
  `grep APP_PASSWORD ~/fundedgym/.env` (Windows: `Select-String APP_PASSWORD $HOME\fundedgym\.env`).
  With `--local-only` no password is asked in the browser.
- **Data:** everything FundedGym saves is in the `data` folder inside `dir`. That is what to back up.
- **After a reboot:** it starts again by itself (when Docker does) and their sessions are where
  they left them.
- **Upgrade later:** run the same installer command again.
- **Start with:** the "Your first session" guide,
  https://knowtific.github.io/fundedgym/docs/getting-started/first-session

## 7. Explain the data (always say this)

FundedGym opens with a **DEMO** symbol: a year of **made-up** prices, for trying every feature. It
ships no real market data, because exchange data licences do not allow passing it on. To practise
on real prices the user needs their own **Databento** account:

1. Sign up at https://databento.com and create an API key (it starts with `db-`).
2. In FundedGym, open **Data** in the top bar, paste the key and **Save key**.
3. Pick a market (every CME Group future is available, minis and micros) and a range. The price
   is shown before anything is downloaded. It is paid once per download, there is no
   subscription, and the bars stay on their machine.

The user enters the key in the app themselves. If they ask you to configure it for them, have
them write it into a file first, then run the installer again with `--databento-key-file FILE`
(Windows: `-DatabentoKeyFile FILE`) and delete the file afterwards. Never put the key itself on a
command line.

## Troubleshooting

| Error (in the JSON or the output) | What to do |
| --- | --- |
| `Docker is not installed` | Step 1: ask the user to install Docker, then run the installer again. |
| `Docker is installed but not running` | Ask the user to start Docker (Desktop) or the daemon. On Linux, the user may need to be in the `docker` group. |
| `port 8787 is already in use` | Pick a free port (try 8788, 8789…), tell the user, and run again with `--port`. |
| `could not pull the image` | Network or registry problem. Check `docker pull ghcr.io/knowtific/fundedgym:latest` and show the user its error. If ghcr.io is blocked, the same image is on Docker Hub: add `FUNDEDGYM_IMAGE=ahadyekta/fundedgym` to the install folder's `.env` and run the installer again. |
| `did not answer on port … within 60 s` | Show the user the end of `docker compose logs --tail 50` in the install folder. |
| `permission denied` on the `data` folder | Linux: the container runs as uid 1000. Ask before running `sudo chown -R 1000:1000 <dir>/data`. |
| Anything else | Show the error, link https://knowtific.github.io/fundedgym/docs/operations/troubleshooting and stop. |

## Uninstall (only if the user asks)

In the install folder: `docker compose down`. That stops FundedGym and keeps everything. Deleting
the folder also deletes all their sessions, journals and downloaded market data: ask first, and
suggest keeping a copy of the `data` folder.
