# FundedGym: one Node.js process serving the web app and the API on port 8787.
#
#   docker build -t ghcr.io/knowtific/fundedgym:dev .
#
# Everything the app writes (bars, sessions, screenshots, settings) lives in /data: mount a
# volume there. The image itself holds no market data and no secrets.

# ---- build ---------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

# ---- runtime -------------------------------------------------------------------------
FROM node:22-alpine
ARG VERSION=dev
ARG REVISION=unknown
ARG CREATED=unknown
LABEL org.opencontainers.image.title="FundedGym" \
      org.opencontainers.image.description="Bar-replay backtester for futures with prop-firm accounts and a trade copier" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.vendor="Knowtific" \
      org.opencontainers.image.url="https://knowtific.github.io/fundedgym/" \
      org.opencontainers.image.source="https://github.com/knowtific/fundedgym" \
      org.opencontainers.image.documentation="https://github.com/knowtific/fundedgym/tree/main/docs" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.created="${CREATED}"
# tini forwards stop signals, so `docker stop` and upgrades shut the server down cleanly.
RUN apk add --no-cache tini
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=8787 FUNDEDGYM_VERSION=${VERSION}
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/packages/engine/dist packages/engine/dist
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir -p /data /import && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -qO- http://127.0.0.1:8787/api/health >/dev/null 2>&1 || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/server/dist/index.js"]
