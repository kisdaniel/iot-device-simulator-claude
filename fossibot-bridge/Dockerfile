# syntax=docker/dockerfile:1
# Építés a tároló gyökeréből: docker build -f fossibot-bridge/Dockerfile -t fossibot-bridge:latest .
# Több architektúrára (pl. Raspberry Pi = linux/arm64):
#   docker buildx build -f fossibot-bridge/Dockerfile --platform linux/amd64,linux/arm64 -t <registry>/fossibot-bridge:<tag> --push .
#
# Futtatás: a híd a gép BlueZ-ét használja D-Buson át, ezért a gép D-Bus könyvtárát
# kell csatolni (privileged, host hálózat és NET_ADMIN nem kell):
#   docker run -d --restart unless-stopped -v /run/dbus:/run/dbus:ro \
#     -e FOSSIBOT_MAC=AA:BB:CC:DD:EE:FF -e MQTT_URL=mqtt://192.168.1.10:1883 fossibot-bridge

# --- 1. lépcső: fordítás és éles függőségek ---------------------------------
# Nincs natív modul (node-ble → dbus-next tisztán JavaScript), ezért minden a build
# gép saját architektúráján fut, emuláció nélkül.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY fossibot-bridge/package.json fossibot-bridge/
RUN npm ci --ignore-scripts --workspace fossibot-bridge
COPY fossibot-bridge fossibot-bridge
RUN npm run build -w fossibot-bridge \
    && npm ci --ignore-scripts --omit=dev --workspace fossibot-bridge \
    && mkdir -p fossibot-bridge/node_modules

# --- 2. lépcső: futási kép ---------------------------------------------------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    HEALTH_PORT=8080
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/fossibot-bridge/node_modules fossibot-bridge/node_modules
COPY --from=build /app/fossibot-bridge/package.json fossibot-bridge/package.json
COPY --from=build /app/fossibot-bridge/dist fossibot-bridge/dist
# Rootként fut: a BlueZ alapértelmezett D-Bus-szabályai csak a rootnak (és a gép
# "bluetooth" csoportjának) engedik a Bluetooth elérését. Nem rootként futtatáshoz a
# gépen kell D-Bus-szabályt adni (lásd fossibot-bridge/README.md).
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "const p=process.env.HEALTH_PORT||8080;if(p==='0')process.exit(0);fetch('http://localhost:'+p+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
WORKDIR /app/fossibot-bridge
CMD ["node", "dist/main.js"]
