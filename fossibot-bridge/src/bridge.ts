import { connect, type MqttClient } from 'mqtt';
import type { BridgeConfig } from './config.js';
import { log } from './log.js';
import type { Telemetry } from './protocol.js';
import type { TelemetrySource } from './source.js';

/** A <topic>/state JSON-tartalma. */
export type BridgeState = { ts: string; connected: true } & Telemetry;
export type DisconnectedState = { ts: string; connected: false };

/** Amit a híd a külvilágnak (MQTT, health) mutat. */
export interface BridgeStatus {
  mqttConnected: boolean;
  bleConnected: boolean;
  lastTelemetryAt: string | null;
}

/** Kisebb felület az MQTT-hez, hogy a tesztek kiválthassák. */
export interface Publisher {
  publish(topic: string, payload: string, retain: boolean): void;
  readonly connected: boolean;
  end(): Promise<void>;
}

export function mqttPublisher(config: BridgeConfig): Publisher {
  const statusTopic = `${config.topic}/status`;
  const client: MqttClient = connect(config.mqtt.url, {
    clientId: config.mqtt.clientId,
    username: config.mqtt.username,
    password: config.mqtt.password,
    reconnectPeriod: 5000,
    will: {
      topic: statusTopic,
      payload: Buffer.from('offline'),
      retain: true,
      qos: 1,
    },
  });
  let lastError = '';
  client.on('connect', () => {
    lastError = '';
    log.info(`MQTT: kapcsolódva (${config.mqtt.url})`);
    client.publish(statusTopic, 'online', { retain: true, qos: 1 });
  });
  client.on('error', (err) => {
    if (err.message !== lastError) log.warn(`MQTT: ${err.message}`);
    lastError = err.message;
  });
  return {
    publish: (topic, payload, retain) =>
      client.publish(topic, payload, { retain, qos: 0 }),
    get connected() {
      return client.connected;
    },
    end: async () => {
      if (client.connected)
        await client
          .publishAsync(statusTopic, 'offline', { retain: true, qos: 1 })
          .catch(() => undefined);
      await client.endAsync();
    },
  };
}

/** A forrás (BLE vagy szimulátor) és az MQTT összekötése. */
export class Bridge {
  private bleConnected = false;
  private lastTelemetryAt: string | null = null;

  constructor(
    private readonly config: BridgeConfig,
    private readonly source: TelemetrySource,
    private readonly publisher: Publisher,
  ) {}

  start(): void {
    this.source.start({
      telemetry: (value) => this.onTelemetry(value),
      connection: (connected) => this.onConnection(connected),
    });
  }

  async stop(): Promise<void> {
    await this.source.stop();
    await this.publisher.end();
  }

  status(): BridgeStatus {
    return {
      mqttConnected: this.publisher.connected,
      bleConnected: this.bleConnected,
      lastTelemetryAt: this.lastTelemetryAt,
    };
  }

  private onTelemetry(value: Telemetry, now = new Date()): void {
    this.lastTelemetryAt = now.toISOString();
    const state: BridgeState = {
      ts: this.lastTelemetryAt,
      connected: true,
      ...value,
    };
    log.debug(
      `állapot: ${value.soc} %, be ${value.totalInput} W, ki ${value.totalOutput} W`,
    );
    this.publisher.publish(
      `${this.config.topic}/state`,
      JSON.stringify(state),
      true,
    );
  }

  private onConnection(connected: boolean): void {
    const changed = connected !== this.bleConnected;
    this.bleConnected = connected;
    if (!connected && changed) {
      const state: DisconnectedState = {
        ts: new Date().toISOString(),
        connected: false,
      };
      this.publisher.publish(
        `${this.config.topic}/state`,
        JSON.stringify(state),
        true,
      );
    }
  }
}
