#!/usr/bin/env bash
# Build the FundedGym image for amd64 + arm64 and push it to every registry in IMAGES:
# GitHub's container registry (the default the installer and docs use) and Docker Hub (a mirror,
# for people who search there). Usually the "Docker image" GitHub Action does this on a version tag;
# this script is the same thing by hand.
#
#   echo "$GITHUB_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin   # write:packages
#   echo "$DOCKERHUB_TOKEN" | docker login -u ahadyekta --password-stdin
#   scripts/docker/publish.sh          # pushes <image>:<version> and :latest to both
#
# Env: IMAGES (space-separated, default "ghcr.io/knowtific/fundedgym docker.io/ahadyekta/fundedgym"),
#      PLATFORMS (default linux/amd64,linux/arm64), LATEST=0 to skip :latest (a pre-release).
set -euo pipefail
cd "$(dirname "$0")/../.."
IMAGES="${IMAGES:-ghcr.io/knowtific/fundedgym docker.io/ahadyekta/fundedgym}"
PLATFORMS="${PLATFORMS:-linux/amd64,linux/arm64}"
VERSION="$(node -p "require('./package.json').version")"
REVISION="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

tags=()
for image in $IMAGES; do
  tags+=(-t "$image:$VERSION")
  [ "${LATEST:-1}" = "1" ] && tags+=(-t "$image:latest")
done

# A builder that can produce several platforms (arm64 through QEMU on an amd64 machine).
docker buildx inspect fundedgym-multi >/dev/null 2>&1 || docker buildx create --name fundedgym-multi --use >/dev/null
docker buildx use fundedgym-multi

echo "Building FundedGym $VERSION ($REVISION) for $PLATFORMS"
docker buildx build \
  --platform "$PLATFORMS" \
  --build-arg VERSION="$VERSION" \
  --build-arg REVISION="$REVISION" \
  --build-arg CREATED="$CREATED" \
  "${tags[@]}" \
  --push .
echo "Pushed: ${tags[*]//-t /}"
