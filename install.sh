#!/usr/bin/env bash
# FundedGym installer: sets up the Docker image with a password (and, optionally, your Databento
# key), starts it, and waits until it answers. Run it again in the same folder to upgrade: your
# settings and data are kept.
#
#   curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh | bash
#
# Unattended (for scripts and AI agents): every question has a flag, and --yes takes the default
# for the rest. A password is generated when none is given; it is printed once and kept in .env.
#
#   curl -fsSL https://raw.githubusercontent.com/knowtific/fundedgym/main/install.sh | bash -s -- --yes --json
#
# Options:
#   --dir DIR               install folder (default: ~/fundedgym)
#   --port PORT             port on this machine (default: 8787)
#   --local-only            only this computer can open it (no password needed)
#   --network               other machines on your network can open it (password required; default)
#   --password PASS         the app password (letters, digits and - _ . @ + = only)
#   --password-file FILE    read the password from a file
#   --databento-key KEY     your Databento API key (db-...), optional
#   --databento-key-file F  read the Databento key from a file
#   --version TAG           image tag to run (default: latest)
#   --no-start              write the files but do not start
#   --no-pull               use the image already on this machine
#   --yes, -y               no questions: defaults for everything not given
#   --json                  print a JSON summary at the end (no secrets in it)
#   --help, -h              this help
set -euo pipefail

REPO_RAW="${FUNDEDGYM_RAW:-https://raw.githubusercontent.com/knowtific/fundedgym/main}"
DIR="${FUNDEDGYM_DIR:-$HOME/fundedgym}"
PORT=""
ACCESS=""
PASSWORD=""
DB_KEY=""
VERSION=""
START=1
PULL=1
YES=0
JSON=0

say() { [ "$JSON" = 1 ] && echo "$*" >&2 || echo "$*"; }
die() { echo "fundedgym install: $*" >&2; [ "$JSON" = 1 ] && printf '{"ok":false,"error":"%s"}\n' "${*//\"/\'}"; exit 1; }
usage() {
  cat <<'HELP'
FundedGym installer. Usage: install.sh [options]

  --dir DIR               install folder (default: ~/fundedgym)
  --port PORT             port on this machine (default: 8787)
  --local-only            only this computer can open it
  --network               other devices on your network can open it, with the password (default)
  --password PASS         the app password (8+ characters: letters, digits, - _ . @ + =)
  --password-file FILE    read the password from a file
  --databento-key KEY     your Databento API key (db-...), optional
  --databento-key-file F  read the Databento key from a file
  --version TAG           image tag to run (default: latest)
  --no-start              write the files but do not start
  --no-pull               use the image already on this machine
  --yes, -y               no questions: defaults for everything not given
  --json                  print a JSON summary at the end (no secrets in it)

Run it again in the same folder to upgrade: settings and data are kept.
HELP
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --local-only) ACCESS=local; shift ;;
    --network) ACCESS=network; shift ;;
    --password) PASSWORD="$2"; shift 2 ;;
    --password-file) PASSWORD="$(head -n1 "$2" | tr -d '\r\n')"; shift 2 ;;
    --databento-key) DB_KEY="$2"; shift 2 ;;
    --databento-key-file) DB_KEY="$(head -n1 "$2" | tr -d '\r\n')"; shift 2 ;;
    --version) VERSION="$2"; shift 2 ;;
    --no-start) START=0; shift ;;
    --no-pull) PULL=0; shift ;;
    -y|--yes) YES=1; shift ;;
    --json) JSON=1; YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option $1 (see --help)" ;;
  esac
done

# Questions come from the terminal even when the script itself arrives on stdin (curl | bash).
if [ "$YES" = 0 ]; then
  if [ -r /dev/tty ] && (exec 3</dev/tty) 2>/dev/null; then exec 3</dev/tty
  else say "No terminal to ask questions on: using defaults (same as --yes)."; YES=1; fi
fi
ask() { # ask VAR "question" "default"
  local reply=""
  if [ "$YES" = 1 ]; then printf -v "$1" '%s' "$3"; return; fi
  printf '%s [%s]: ' "$2" "$3" >&2
  IFS= read -r reply <&3 || true
  printf -v "$1" '%s' "${reply:-$3}"
}
ask_secret() { # ask_secret VAR "question"   (empty answer = keep default)
  local reply=""
  [ "$YES" = 1 ] && return
  printf '%s: ' "$2" >&2
  IFS= read -rs reply <&3 || true
  echo >&2
  [ -n "$reply" ] && printf -v "$1" '%s' "$reply"
  return 0
}

# ---- requirements ---------------------------------------------------------------------------
command -v docker >/dev/null 2>&1 || die "Docker is not installed. Get it from https://docs.docker.com/get-docker/ and run this again."
docker info >/dev/null 2>&1 || die "Docker is installed but not running (or this user may not use it). Start Docker, or add yourself to the docker group, and run this again."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing (docker compose). Update Docker and run this again."
if command -v curl >/dev/null 2>&1; then fetch() { curl -fsSL "$1" -o "$2"; }
elif command -v wget >/dev/null 2>&1; then fetch() { wget -qO "$2" "$1"; }
else die "curl or wget is needed."; fi

say ""
say "FundedGym installer"
say "  Bar replay for futures, with prop-firm accounts. Docs: https://knowtific.github.io/fundedgym/docs/"
say ""

ask DIR "Install folder" "$DIR"
DIR="${DIR/#\~/$HOME}"
mkdir -p "$DIR/data" "$DIR/import"
cd "$DIR"
ENV_FILE="$DIR/.env"
UPGRADE=0
[ -f "$ENV_FILE" ] && UPGRADE=1

env_get() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1 | sed "s/^'\(.*\)'\$/\1/" || true; }
env_set() { # env_set KEY VALUE  (single-quoted: compose reads it literally)
  local line="$1='$2'"
  touch "$ENV_FILE"
  if grep -q "^$1=" "$ENV_FILE"; then
    grep -v "^$1=" "$ENV_FILE" > "$ENV_FILE.tmp" || true
    printf '%s\n' "$line" >> "$ENV_FILE.tmp"
    mv "$ENV_FILE.tmp" "$ENV_FILE"
  else
    printf '%s\n' "$line" >> "$ENV_FILE"
  fi
}

if [ "$UPGRADE" = 1 ]; then say "Found an existing install in $DIR: upgrading it, settings kept."; fi

# ---- questions ------------------------------------------------------------------------------
[ -n "$PORT" ] || PORT="$(env_get FUNDEDGYM_PORT)"
ask PORT "Port" "${PORT:-8787}"
case "$PORT" in ''|*[!0-9]*) die "the port must be a number" ;; esac
# A fresh install needs a free port (on an upgrade it is FundedGym itself that holds it).
if [ "$UPGRADE" = 0 ] && (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  die "port $PORT is already in use on this machine: choose another with --port"
fi

if [ -z "$ACCESS" ]; then
  if [ "$(env_get FUNDEDGYM_LOCAL_ONLY)" = 1 ]; then ACCESS=local; elif [ "$UPGRADE" = 1 ]; then ACCESS=network; fi
fi
if [ -z "$ACCESS" ]; then
  ask ACCESS "Who can open it: 'local' (this computer only) or 'network' (other devices too, with a password)" "network"
fi
case "$ACCESS" in local|network) ;; *) die "answer local or network" ;; esac

GENERATED=0
if [ -z "$PASSWORD" ]; then PASSWORD="$(env_get APP_PASSWORD)"; [ "$PASSWORD" = change-me ] && PASSWORD=""; fi
if [ -z "$PASSWORD" ]; then
  ask_secret PASSWORD "App password (leave empty to generate one)"
fi
if [ -z "$PASSWORD" ]; then
  PASSWORD="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20 || true)"
  GENERATED=1
fi
case "$PASSWORD" in *[!A-Za-z0-9._@+=-]*) die "use only letters, digits and - _ . @ + = in the password" ;; esac
[ "${#PASSWORD}" -ge 8 ] || die "the password needs at least 8 characters"

[ -n "$DB_KEY" ] || DB_KEY="$(env_get DATABENTO_API_KEY)"
if [ -z "$DB_KEY" ] && [ "$YES" = 0 ]; then
  say ""
  say "Real prices: FundedGym ships only made-up DEMO prices, because exchange data licences forbid"
  say "sharing real ones. With your own Databento key you buy bars once (no subscription) and keep them."
  ask_secret DB_KEY "Databento API key (db-..., optional, Enter to skip; you can add it in the app later)"
fi
# Same shape the server accepts. Anything else (a quote, a newline) would corrupt .env.
if [ -n "$DB_KEY" ]; then
  # Pure shell, so a newline cannot slip through the way it would past a line-based grep.
  key_rest="${DB_KEY#db-}"
  case "$DB_KEY" in db-*) ;; *) key_rest="!" ;; esac
  case "$key_rest" in *[!A-Za-z0-9]*) key_rest="!" ;; esac
  if [ "${#key_rest}" -lt 20 ] || [ "${#key_rest}" -gt 64 ]; then
    die "that does not look like a Databento key (db- followed by 20-64 letters and digits)"
  fi
fi

[ -n "$VERSION" ] || VERSION="$(env_get FUNDEDGYM_TAG)"
VERSION="${VERSION:-latest}"

# ---- files ----------------------------------------------------------------------------------
say ""
say "Downloading docker-compose.yml…"
fetch "$REPO_RAW/docker-compose.yml" "$DIR/docker-compose.yml" || die "could not download $REPO_RAW/docker-compose.yml"

umask 077
env_set APP_PASSWORD "$PASSWORD"
env_set FUNDEDGYM_PORT "$PORT"
env_set FUNDEDGYM_TAG "$VERSION"
if [ "$ACCESS" = local ]; then env_set FUNDEDGYM_BIND 127.0.0.1; env_set FUNDEDGYM_LOCAL_ONLY 1
else env_set FUNDEDGYM_BIND 0.0.0.0; env_set FUNDEDGYM_LOCAL_ONLY 0; fi
[ -n "$DB_KEY" ] && env_set DATABENTO_API_KEY "$DB_KEY"
chmod 600 "$ENV_FILE"

URL="http://localhost:$PORT"
if [ "$START" = 1 ]; then
  if [ "$PULL" = 1 ]; then
    IMAGE="$(env_get FUNDEDGYM_IMAGE)"
    say "Pulling the image (${IMAGE:-ghcr.io/knowtific/fundedgym}:$VERSION)…"
    docker compose pull --quiet || die "could not pull the image"
  fi
  say "Starting…"
  docker compose up -d --remove-orphans >/dev/null 2>&1 || docker compose up -d --remove-orphans || die "could not start (see: docker compose logs)"
  ok=0
  for _ in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || wget -qO- "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi
    sleep 1
  done
  [ "$ok" = 1 ] || die "FundedGym did not answer on port $PORT within 60 s. See: cd $DIR && docker compose logs"
fi

# ---- after a reboot -------------------------------------------------------------------------
# The container restarts by itself ("restart: unless-stopped") whenever Docker starts, and the
# sessions are saved on the server, so after a reboot everything is back as soon as Docker is.
# That needs Docker itself to start with the computer: check it, and offer to fix it.
BOOT=unknown
BOOT_FIX=""
if command -v systemctl >/dev/null 2>&1 && systemctl cat docker.service >/dev/null 2>&1; then
  if [ "$(systemctl is-enabled docker 2>/dev/null)" = enabled ]; then BOOT=yes
  else BOOT=no; BOOT_FIX="sudo systemctl enable docker"; fi
elif [ "$(uname -s)" = Darwin ]; then
  for f in "$HOME/Library/Group Containers/group.com.docker/settings-store.json" "$HOME/Library/Group Containers/group.com.docker/settings.json"; do
    [ -f "$f" ] || continue
    if grep -qiE '"autostart"[[:space:]]*:[[:space:]]*true' "$f"; then BOOT=yes
    elif grep -qiE '"autostart"[[:space:]]*:[[:space:]]*false' "$f"; then BOOT=no; fi
    break
  done
  [ "$BOOT" = no ] && BOOT_FIX="Docker Desktop > Settings > General > Start Docker Desktop when you sign in"
fi
if [ "$BOOT" = no ] && [ "$YES" = 0 ] && [ "$BOOT_FIX" = "sudo systemctl enable docker" ]; then
  say ""
  say "Docker does not start when this computer starts, so FundedGym would not either."
  ask ENABLE "Enable it now? This runs: sudo systemctl enable docker (y/n)" "y"
  case "$ENABLE" in
    y|Y|yes) if sudo systemctl enable docker </dev/tty; then BOOT=yes; BOOT_FIX=""; fi ;;
  esac
fi

# ---- summary --------------------------------------------------------------------------------
LAN=""
if [ "$ACCESS" = network ] && command -v hostname >/dev/null 2>&1; then
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  [ -n "$ip" ] && LAN="http://$ip:$PORT"
fi
if [ "$JSON" = 1 ]; then
  printf '{"ok":true,"started":%s,"upgraded":%s,"url":"%s","lan_url":"%s","dir":"%s","env_file":"%s","password_generated":%s,"access":"%s","version":"%s","databento_key":%s,"starts_on_boot":"%s","boot_fix":"%s"}\n' \
    "$([ "$START" = 1 ] && echo true || echo false)" "$([ "$UPGRADE" = 1 ] && echo true || echo false)" "$URL" "$LAN" "$DIR" "$ENV_FILE" \
    "$([ "$GENERATED" = 1 ] && echo true || echo false)" "$ACCESS" "$VERSION" "$([ -n "$DB_KEY" ] && echo true || echo false)" "$BOOT" "$BOOT_FIX"
  exit 0
fi
say ""
[ "$START" = 1 ] && say "FundedGym is running." || say "FundedGym is set up (not started: run 'docker compose up -d' in $DIR)."
say "  Open:      $URL"
[ -n "$LAN" ] && say "  Network:   $LAN"
say "  Sign in:   any user name, and the password below"
if [ "$GENERATED" = 1 ]; then say "  Password:  $PASSWORD   (generated; also saved in $ENV_FILE)"
else say "  Password:  the one you chose (saved in $ENV_FILE)"; fi
say "  Data:      $DIR/data   (back this folder up)"
case "$BOOT" in
  yes) say "  Restarts:  by itself when this computer restarts; your sessions are saved." ;;
  no) say "  Restarts:  NOT after a reboot, because Docker does not start with the computer. Fix: $BOOT_FIX" ;;
  *) say "  Restarts:  by itself whenever Docker starts. Make sure Docker starts with your computer." ;;
esac
say ""
say "  DEMO prices are made up. For real ones: Data -> Databento in the app (your own key)."
say "  Upgrade later: run this installer again, or: cd $DIR && docker compose pull && docker compose up -d"
