#!/usr/bin/env bash
# Smoke-test a FundedGym image the way a new user runs it: empty data volume, a password, then
# check health, the password and the other protections, the DEMO data, the user it runs as, and
# that nothing private or no market data is inside the image.
#
#   scripts/docker/test-image.sh [image]      (default ghcr.io/knowtific/fundedgym:latest)
#   PLATFORM=linux/arm64 scripts/docker/test-image.sh   (the arm64 image, through QEMU)
set -euo pipefail
IMAGE="${1:-ghcr.io/knowtific/fundedgym:latest}"
NAME="fundedgym-test-$$"
PORT="${PORT:-18787}"
DATA="$(mktemp -d)"
PASS="fundedgym-test-$$"   # the server refuses passwords under 8 characters
fail() { echo "FAIL: $*"; docker logs "$NAME" 2>&1 | tail -20; exit 1; }
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$DATA" 2>/dev/null || docker run --rm -v "$DATA:/d" alpine rm -rf /d/* >/dev/null 2>&1 || true; }
trap cleanup EXIT
chmod 777 "$DATA"

docker run -d ${PLATFORM:+--platform "$PLATFORM"} --name "$NAME" -p "127.0.0.1:$PORT:8787" -e APP_PASSWORD="$PASS" -v "$DATA:/data" "$IMAGE" >/dev/null
for i in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME" 2>/dev/null)" = healthy ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME")" = healthy ] || fail "container never became healthy"
echo "ok  healthy"

code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/symbols")
[ "$code" = 401 ] || fail "API answered without the password (HTTP $code)"
echo "ok  password required"

curl -sf -u "x:$PASS" "http://127.0.0.1:$PORT/api/symbols" | grep -q '"DEMO"' || fail "no DEMO data on a fresh volume"
echo "ok  fresh install has DEMO data"
curl -sf -u "x:$PASS" "http://127.0.0.1:$PORT/" | grep -qi '<html' || fail "web app not served"
echo "ok  web app served"

U="http://127.0.0.1:$PORT"
curl -s -D - -o /dev/null -u "x:$PASS" "$U/" | grep -qi "^content-security-policy: default-src 'self'" || fail "no Content-Security-Policy header"
curl -s -D - -o /dev/null -u "x:$PASS" "$U/" | grep -qi '^x-frame-options: DENY' || fail "no X-Frame-Options header"
echo "ok  security headers"
code=$(curl -s -o /dev/null -w '%{http_code}' -u "x:$PASS" -X POST -H 'Content-Type: text/plain' --data '{}' "$U/api/sessions")
[ "$code" = 415 ] || fail "a form-style cross-site POST was not refused (HTTP $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -u "x:$PASS" -X POST -H 'Sec-Fetch-Site: cross-site' -H 'Content-Type: application/json' --data '{}' "$U/api/sessions")
[ "$code" = 403 ] || fail "a cross-site POST was not refused (HTTP $code)"
echo "ok  cross-site requests refused"
code=$(head -c 3000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}' -u "x:$PASS" -X PUT -H 'Transfer-Encoding: chunked' -H 'Content-Type: application/json' --data-binary @- "$U/api/templates")
[ "$code" = 413 ] || fail "an oversized chunked upload was not cut off (HTTP $code)"
echo "ok  upload size limits"

[ "$(docker exec "$NAME" id -u)" != 0 ] || fail "runs as root"
echo "ok  runs as an unprivileged user"
docker exec "$NAME" sh -c 'test ! -e /app/private && test ! -e /app/data && test ! -e /app/.env && ! ls /app/apps/web/dist | grep -qi "\.csv$"' || fail "private files or data inside the image"
echo "ok  no private files or data in the image"

docker restart "$NAME" >/dev/null
sleep 4
curl -sf -u "x:$PASS" "http://127.0.0.1:$PORT/api/symbols" | grep -q '"DEMO"' || fail "data lost on restart"
echo "ok  data survives a restart"

out=$(docker run --rm ${PLATFORM:+--platform "$PLATFORM"} -e APP_PASSWORD=change-me "$IMAGE" 2>&1 || true)
echo "$out" | grep -q 'Refusing to start' || fail "started with the example password change-me"
echo "ok  refuses the example password"
echo "PASS $IMAGE"
