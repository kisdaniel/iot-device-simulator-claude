# syntax=docker/dockerfile:1
# Építés a tároló gyökeréből: docker build -f energy-monitor/Dockerfile -t energy-monitor:latest .
# Több architektúrára (pl. Raspberry Pi 4 = linux/arm64):
#   docker buildx build -f energy-monitor/Dockerfile --platform linux/amd64,linux/arm64 -t <registry>/energy-monitor:<tag> --push .

# --- 1. lépcső: fordítás -------------------------------------------------
# A JavaScript-build platformfüggetlen, ezért a build gép saját architektúráján fut (emuláció nélkül).
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY energy-monitor/shared/package.json energy-monitor/shared/
COPY energy-monitor/backend/package.json energy-monitor/backend/
COPY energy-monitor/frontend/package.json energy-monitor/frontend/
RUN npm ci --ignore-scripts \
    --workspace energy-monitor/shared --workspace energy-monitor/backend --workspace energy-monitor/frontend
COPY energy-monitor energy-monitor
RUN npm run build -w energy-monitor/shared \
    && npm run build -w energy-monitor/backend \
    && npm run build -w energy-monitor/frontend

# --- 2. lépcső: éles függőségek a cél-architektúrán (better-sqlite3 natív modul) ---
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY energy-monitor/shared/package.json energy-monitor/shared/
COPY energy-monitor/backend/package.json energy-monitor/backend/
COPY energy-monitor/frontend/package.json energy-monitor/frontend/
RUN npm ci --omit=dev --workspace energy-monitor/backend --workspace energy-monitor/shared \
    && mkdir -p energy-monitor/backend/node_modules

# --- 3. lépcső: futási kép -------------------------------------------------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3100 \
    ENERGY_CONFIG=/config/energy.yaml \
    DATA_DIR=/data \
    PUBLIC_DIR=/app/public
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/energy-monitor/backend/node_modules energy-monitor/backend/node_modules
COPY --from=build /app/energy-monitor/shared/package.json energy-monitor/shared/package.json
COPY --from=build /app/energy-monitor/shared/dist energy-monitor/shared/dist
COPY --from=build /app/energy-monitor/backend/package.json energy-monitor/backend/package.json
COPY --from=build /app/energy-monitor/backend/dist energy-monitor/backend/dist
COPY --from=build /app/energy-monitor/frontend/dist/energy-monitor/browser public
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3100) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "energy-monitor/backend/dist/main.js"]
