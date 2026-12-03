#!/usr/bin/env bash
# The product page's display font: Archivo cut down to what the headings use, so the hero
# headline (the page's largest paint) does not wait for the whole 90 KB variable font.
#   weight 700-800, width 100-125 %, Basic Latin + Latin-1 + typographic quotes and the ellipsis.
# Output: site/assets/fonts/archivo-display.woff2 (committed). Needs python3 and npm install.
#
#   bash scripts/site/display-font.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
venv="$(mktemp -d)"
trap 'rm -rf "$venv"' EXIT
python3 -m venv "$venv"
"$venv/bin/pip" install --quiet fonttools brotli
src=node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2
mkdir -p site/assets/fonts
"$venv/bin/fonttools" varLib.instancer "$src" wght=700:800 wdth=100:125 -o "$venv/inst.ttf" --quiet
"$venv/bin/pyftsubset" "$venv/inst.ttf" \
  --unicodes='U+0020-007E,U+00A0-00FF,U+2018-201D,U+2026' \
  --layout-features='kern,liga,calt' --flavor=woff2 \
  --output-file=site/assets/fonts/archivo-display.woff2
ls -l "$src" site/assets/fonts/archivo-display.woff2
