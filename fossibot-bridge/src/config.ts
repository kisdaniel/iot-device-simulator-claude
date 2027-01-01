import { readFileSync } from 'node:fs';
import type { LogLevel } from './log.js';

export interface BridgeConfig {
  /** A powerbox BLE MAC-címe nagybetűvel; szimulációnál null. */
  mac: string | null;
  simulate: boolean;
  mqtt: { url: string; username?: string; password?: string; clientId: string };
  /** A topic-előtag: <topic>/state, <topic>/status. */
  topic: string;
  pollIntervalMs: number;
  reconnectMaxMs: number;
  adapter: string | null;
  healthPort: number;
  logLevel: LogLevel;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Hibás beállítások:\n- ${problems.join('\n- ')}`);
  }
}

const MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;

/** A környezeti változók beolvasása és ellenőrzése; minden hibát egyszerre jelez. */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): BridgeConfig {
  const problems: string[] = [];
  const simulate = env.SIMULATE === '1' || env.SIMULATE === 'true';

  const int = (
    name: string,
    fallback: number,
    min: number,
    max: number,
  ): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      problems.push(
        `${name}: ${min} és ${max} közötti egész szám kell, ez érkezett: "${raw}"`,
      );
      return fallback;
    }
    return value;
  };

  let mac: string | null = null;
  if (env.FOSSIBOT_MAC) {
    mac = env.FOSSIBOT_MAC.trim().toUpperCase().replace(/-/g, ':');
    if (!MAC.test(mac))
      problems.push(
        `FOSSIBOT_MAC: AA:BB:CC:DD:EE:FF alakú cím kell, ez érkezett: "${env.FOSSIBOT_MAC}"`,
      );
  } else if (!simulate) {
    problems.push(
      'FOSSIBOT_MAC: kötelező (a cím megkereséséhez: npm run scan), kivéve SIMULATE=1 esetén',
    );
  }

  const url = env.MQTT_URL || 'mqtt://localhost:1883';
  if (!/^(mqtts?|wss?):\/\//.test(url))
    problems.push(
      `MQTT_URL: mqtt://, mqtts://, ws:// vagy wss:// cím kell, ez érkezett: "${url}"`,
    );

  let password = env.MQTT_PASSWORD || undefined;
  if (env.MQTT_PASSWORD_FILE) {
    try {
      password = readFileSync(env.MQTT_PASSWORD_FILE, 'utf8').trim();
    } catch (err) {
      problems.push(
        `MQTT_PASSWORD_FILE: a fájl nem olvasható (${(err as Error).message})`,
      );
    }
  }

  const id = (mac ?? 'simulated').replace(/:/g, '').toLowerCase();
  const topic = (env.MQTT_TOPIC || `fossibot/${id}`).replace(/\/+$/, '');
  if (/[+#]/.test(topic))
    problems.push('MQTT_TOPIC: nem tartalmazhat + vagy # karaktert');

  const levels: LogLevel[] = ['error', 'warn', 'info', 'debug'];
  let logLevel: LogLevel = 'info';
  if (env.LOG_LEVEL) {
    if ((levels as string[]).includes(env.LOG_LEVEL))
      logLevel = env.LOG_LEVEL as LogLevel;
    else problems.push(`LOG_LEVEL: megengedett értékek: ${levels.join(', ')}`);
  }

  const config: BridgeConfig = {
    mac,
    simulate,
    mqtt: {
      url,
      username: env.MQTT_USERNAME || undefined,
      password,
      clientId: env.MQTT_CLIENT_ID || `fossibot-bridge-${id}`,
    },
    topic,
    pollIntervalMs: int('POLL_INTERVAL_MS', 30_000, 1000, 3_600_000),
    reconnectMaxMs: int('RECONNECT_MAX_MS', 60_000, 2000, 3_600_000),
    adapter: env.BLE_ADAPTER || null,
    healthPort: int('HEALTH_PORT', 8080, 0, 65535),
    logLevel,
  };
  if (problems.length) throw new ConfigError(problems);
  return config;
}
