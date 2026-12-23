import { readFileSync } from 'node:fs';
import type { AuthConfig, MqttConfig } from './energy-config.js';

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export interface AppEnv {
  port: number;
  /** A mérők konfigurációs fájlja (YAML vagy JSON). */
  configFile: string;
  logLevel: LogLevel;
  /** Az adatbázis könyvtára; ":memory:" = memóriabeli (tesztekhez). */
  dataDir: string;
  /** A konfigurációs fájl MQTT-beállításait felülíró értékek. */
  mqttOverride: Partial<MqttConfig>;
  /** A jelszóvédelem környezeti változókból (pl. Kubernetes Secret) felülírt értékei. */
  authOverride: Partial<AuthConfig>;
}

export class EnvValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(`Hibás környezeti változók:\n- ${problems.join('\n- ')}`);
  }
}

type Env = Record<string, string | undefined>;

/** Beolvassa és ellenőrzi a környezeti változókat. */
export function loadEnv(env: Env = process.env): AppEnv {
  const problems: string[] = [];

  let port = 3100;
  if (env.PORT) {
    port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problems.push(
        `PORT: 1 és 65535 közötti egész szám kell, ez érkezett: "${env.PORT}"`,
      );
      port = 3100;
    }
  }

  const levels: LogLevel[] = ['error', 'warn', 'info', 'debug'];
  let logLevel: LogLevel = 'info';
  if (env.LOG_LEVEL) {
    if ((levels as string[]).includes(env.LOG_LEVEL))
      logLevel = env.LOG_LEVEL as LogLevel;
    else
      problems.push(
        `LOG_LEVEL: megengedett értékek: ${levels.join(', ')}; ez érkezett: "${env.LOG_LEVEL}"`,
      );
  }

  const mqttOverride: Partial<MqttConfig> = {};
  if (env.MQTT_URL) mqttOverride.url = env.MQTT_URL;
  if (env.MQTT_USERNAME) mqttOverride.username = env.MQTT_USERNAME;
  if (env.MQTT_PASSWORD) mqttOverride.password = env.MQTT_PASSWORD;
  if (env.MQTT_PASSWORD_FILE) {
    try {
      mqttOverride.password = readFileSync(
        env.MQTT_PASSWORD_FILE,
        'utf8',
      ).trim();
    } catch (err) {
      problems.push(
        `MQTT_PASSWORD_FILE: a fájl nem olvasható (${(err as Error).message})`,
      );
    }
  }
  if (env.MQTT_CLIENT_ID) mqttOverride.clientId = env.MQTT_CLIENT_ID;

  const authOverride: Partial<AuthConfig> = {};
  const fromFile = (name: string): string | undefined => {
    const file = env[`${name}_FILE`];
    if (!file) return env[name] || undefined;
    try {
      return readFileSync(file, 'utf8').trim();
    } catch (err) {
      problems.push(
        `${name}_FILE: a fájl nem olvasható (${(err as Error).message})`,
      );
      return undefined;
    }
  };
  const hash = fromFile('AUTH_PASSWORD_HASH');
  const password = fromFile('AUTH_PASSWORD');
  const secret = fromFile('AUTH_SESSION_SECRET');
  // A környezeti jelszó a fájlbeli mindkét formát felülírja.
  if (hash) Object.assign(authOverride, { passwordHash: hash, password: null });
  if (password)
    Object.assign(authOverride, { password, passwordHash: hash ?? null });
  if (secret) authOverride.sessionSecret = secret;

  if (problems.length > 0) throw new EnvValidationError(problems);
  return {
    port,
    configFile: env.ENERGY_CONFIG || './config/energy.yaml',
    dataDir: env.DATA_DIR || './data',
    logLevel,
    mqttOverride,
    authOverride,
  };
}
