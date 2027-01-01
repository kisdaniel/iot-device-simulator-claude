import { createServer, type Server } from 'node:http';
import type { BridgeStatus } from './bridge.js';

/**
 * GET /health: 200, ha az MQTT kapcsolódva van, különben 503. A BLE állapota a
 * válaszban van, de nem teszi hibássá (a kikapcsolt powerbox nem a híd hibája).
 */
export function startHealthServer(
  port: number,
  status: () => BridgeStatus,
): Server {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const s = status();
    res.writeHead(s.mqttConnected ? 200 : 503, {
      'content-type': 'application/json',
    });
    res.end(
      JSON.stringify({
        status: s.mqttConnected ? 'ok' : 'mqtt-disconnected',
        ...s,
      }),
    );
  });
  server.listen(port);
  return server;
}
