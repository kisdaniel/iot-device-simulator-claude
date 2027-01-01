import { BleSource } from './ble-source.js';
import { Bridge, mqttPublisher } from './bridge.js';
import { ConfigError, loadConfig } from './config.js';
import { startHealthServer } from './health.js';
import { log, setLogLevel } from './log.js';
import { SimulatedSource } from './simulated-source.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
setLogLevel(config.logLevel);

const source = config.simulate ? new SimulatedSource() : new BleSource(config);
const bridge = new Bridge(config, source, mqttPublisher(config));
log.info(
  `Fossibot híd indul: ${config.simulate ? 'szimuláció' : config.mac} → ${config.mqtt.url} (${config.topic}/state)`,
);
bridge.start();
const health = config.healthPort
  ? startHealthServer(config.healthPort, () => bridge.status())
  : null;

let stopping = false;
const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  log.info(`Leállás (${signal})`);
  health?.close();
  await bridge
    .stop()
    .catch((err: Error) => log.warn(`Leállási hiba: ${err.message}`));
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
