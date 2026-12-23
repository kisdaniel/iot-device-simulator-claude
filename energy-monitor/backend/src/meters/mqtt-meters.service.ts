import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { connect, type MqttClient } from 'mqtt';
import { ENERGY_CONFIG } from '../config/config.module.js';
import type {
  EnergyConfig,
  ShellyGen1MeterConfig,
  ShellyMeterConfig,
  TasmotaMeterConfig,
} from '../config/energy-config.js';
import { EnergyState } from '../energy/energy-state.service.js';
import { ShellyGen1DeviceState } from './shelly/shelly-gen1.js';
import {
  parseRpcNotification,
  ShellyDeviceState,
} from './shelly/shelly-parser.js';
import { tasmotaPhasePower, tasmotaTopic } from './tasmota/tasmota.js';

const RECONNECT_PERIOD_MS = 5000;

/**
 * Egyetlen MQTT-kapcsolaton figyeli a konfigurált Shelly és Tasmota mérőket.
 * Tasmota: tele/<topic>/SENSOR és stat/<topic>/STATUS10 (ENERGY.Power), valamint
 * időközönként "Status 10" parancs a cmnd/<topic>/Status topicra (lásd tasmota.ts).
 * Gen1: <előtag>/relay|emeter/<n>/power egyszerű számértékkel (lásd shelly-gen1.ts).
 * Gen2+:
 * - <előtag>/status/<komponens>: teljes komponensállapot (általános állapotüzenetek),
 * - <előtag>/events/rpc: NotifyStatus / NotifyFullStatus értesítések,
 * - időközönként Shelly.GetStatus kérés az <előtag>/rpc topicra, a válasz a
 *   <kliensazonosító>/rpc topicon jön (így a kikapcsolt értesítésű eszköz is mér).
 */
@Injectable()
export class MqttMetersService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MqttMetersService.name);
  /** Topic-előtag → az eszközön figyelt mérők (egy 2PM két kimenete két mérő lehet). */
  private readonly devices = new Map<string, ShellyDeviceState[]>();
  /** Folyamatban lévő RPC-kérések: kérésazonosító → topic-előtag. */
  private readonly pending = new Map<number, string>();
  /** Gen1 topic → az ezen mérő eszközök (egy topicot több mérő is figyelhet). */
  private readonly gen1Topics = new Map<string, ShellyGen1DeviceState[]>();
  /** Tasmota válasz-/telemetria-topic → az ezen mérő eszközök. */
  private readonly tasmotaTopics = new Map<string, TasmotaMeterConfig[]>();
  /** Tasmota parancs-topicok a lekérdezéshez (eszközönként egy). */
  private readonly tasmotaCommands = new Set<string>();
  private client: MqttClient | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private tasmotaTimer: NodeJS.Timeout | null = null;
  private nextRpcId = 1;
  private lastError: string | null = null;

  constructor(
    @Inject(ENERGY_CONFIG) private readonly config: EnergyConfig,
    private readonly state: EnergyState,
  ) {
    const meters = [config.grid, ...config.sources, ...config.consumers].filter(
      (m): m is ShellyMeterConfig =>
        m.type === 'shelly-gen2' || m.type === 'shelly-3em-gen3',
    );
    for (const meter of meters) {
      const list = this.devices.get(meter.topicPrefix) ?? [];
      list.push(new ShellyDeviceState(meter));
      this.devices.set(meter.topicPrefix, list);
    }
    const gen1 = [config.grid, ...config.sources, ...config.consumers].filter(
      (m): m is ShellyGen1MeterConfig => m.type === 'shelly-gen1',
    );
    for (const meter of gen1) {
      const device = new ShellyGen1DeviceState(meter);
      for (const topic of device.topics.keys()) {
        const list = this.gen1Topics.get(topic) ?? [];
        list.push(device);
        this.gen1Topics.set(topic, list);
      }
    }
    const tasmota = [
      config.grid,
      ...config.sources,
      ...config.consumers,
    ].filter((m): m is TasmotaMeterConfig => m.type === 'tasmota');
    for (const meter of tasmota) {
      for (const topic of [
        tasmotaTopic(meter, 'tele', 'SENSOR'),
        tasmotaTopic(meter, 'stat', 'STATUS10'),
        tasmotaTopic(meter, 'stat', 'STATUS8'), // régebbi firmware
      ]) {
        const list = this.tasmotaTopics.get(topic) ?? [];
        list.push(meter);
        this.tasmotaTopics.set(topic, list);
      }
      this.tasmotaCommands.add(tasmotaTopic(meter, 'cmnd', 'Status'));
    }
  }

  private get responseTopic(): string {
    return `${this.config.mqtt.clientId}/rpc`;
  }

  onApplicationBootstrap(): void {
    // Akkor is csatlakozunk, ha nincs Shelly mérő: az állapotjelzés a felületen így is értelmes.
    const { url, username, password, clientId } = this.config.mqtt;
    this.logger.log(
      `Csatlakozás az MQTT brokerhez: ${url} (${this.devices.size} Shelly Gen2+ eszköz, ${this.gen1Topics.size} Shelly Gen1 topic, ${this.tasmotaCommands.size} Tasmota eszköz)`,
    );
    this.client = connect(url, {
      clientId,
      username: username ?? undefined,
      password: password ?? undefined,
      reconnectPeriod: RECONNECT_PERIOD_MS,
      connectTimeout: 10_000,
      clean: true,
    });
    this.client.on('connect', () => this.onConnect());
    this.client.on('close', () => this.state.setMqttConnected(false));
    this.client.on('error', (err) => {
      if (err.message !== this.lastError)
        this.logger.warn(`MQTT hiba: ${err.message}`);
      this.lastError = err.message;
    });
    this.client.on('message', (topic, payload) =>
      this.onMessage(topic, payload),
    );

    if (
      this.config.tasmotaPollIntervalMs > 0 &&
      this.tasmotaCommands.size > 0
    ) {
      this.tasmotaTimer = setInterval(
        () => this.pollTasmota(),
        this.config.tasmotaPollIntervalMs,
      );
    }
    if (this.config.shellyPollIntervalMs > 0 && this.devices.size > 0) {
      this.pollTimer = setInterval(
        () => this.pollAll(),
        this.config.shellyPollIntervalMs,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.tasmotaTimer) clearInterval(this.tasmotaTimer);
    await this.client?.endAsync();
  }

  private onConnect(): void {
    this.lastError = null;
    this.logger.log('MQTT kapcsolat létrejött');
    this.state.setMqttConnected(true);
    const topics = [this.responseTopic];
    for (const prefix of this.devices.keys())
      topics.push(`${prefix}/status/+`, `${prefix}/events/rpc`);
    topics.push(...this.gen1Topics.keys(), ...this.tasmotaTopics.keys());
    this.client?.subscribe(topics, { qos: 0 }, (err) => {
      if (err) this.logger.warn(`Feliratkozási hiba: ${err.message}`);
      else {
        this.pollAll();
        if (this.config.tasmotaPollIntervalMs > 0) this.pollTasmota();
      }
    });
  }

  /** "Status 10" (érzékelők, benne az ENERGY) minden Tasmota eszköznek. */
  pollTasmota(): void {
    if (!this.client?.connected) return;
    for (const topic of this.tasmotaCommands) this.client.publish(topic, '10');
  }

  /** Shelly.GetStatus kérés minden eszköznek. */
  pollAll(): void {
    if (!this.client?.connected) return;
    this.pending.clear();
    for (const prefix of this.devices.keys()) {
      const id = this.nextRpcId++;
      this.pending.set(id, prefix);
      this.client.publish(
        `${prefix}/rpc`,
        JSON.stringify({
          id,
          src: this.config.mqtt.clientId,
          method: 'Shelly.GetStatus',
        }),
      );
    }
  }

  /** Bejövő üzenet feldolgozása; a tesztek közvetlenül is hívhatják. */
  onMessage(topic: string, payload: Buffer | string, now = Date.now()): void {
    const tasmota = this.tasmotaTopics.get(topic);
    if (tasmota) {
      let message: unknown;
      try {
        message = JSON.parse(payload.toString());
      } catch {
        return;
      }
      for (const meter of tasmota) {
        const power = tasmotaPhasePower(meter, message);
        if (power) this.state.update(meter.id, { power, at: now });
      }
      return;
    }

    const gen1 = this.gen1Topics.get(topic);
    if (gen1) {
      const text = payload.toString();
      for (const device of gen1) {
        if (!device.apply(topic, text)) continue;
        const power = device.power();
        if (power) this.state.update(device.config.id, { power, at: now });
      }
      return;
    }

    let message: unknown;
    try {
      message = JSON.parse(payload.toString());
    } catch {
      return; // pl. <előtag>/online = true – nem JSON objektum, nem érdekes
    }
    if (!message || typeof message !== 'object') return;

    if (topic === this.responseTopic) {
      const response = message as {
        id?: number;
        result?: Record<string, unknown>;
      };
      const prefix =
        typeof response.id === 'number'
          ? this.pending.get(response.id)
          : undefined;
      if (prefix === undefined || !response.result) return;
      this.pending.delete(response.id!);
      this.applyTo(prefix, response.result, true, now);
      return;
    }

    if (topic.endsWith('/events/rpc')) {
      const prefix = topic.slice(0, -'/events/rpc'.length);
      const notification = parseRpcNotification(message);
      if (notification)
        this.applyTo(prefix, notification.components, notification.full, now);
      return;
    }

    const at = topic.lastIndexOf('/status/');
    if (at > 0) {
      const prefix = topic.slice(0, at);
      const component = topic.slice(at + '/status/'.length);
      this.applyTo(prefix, { [component]: message }, true, now);
    }
  }

  private applyTo(
    prefix: string,
    components: Record<string, unknown>,
    full: boolean,
    now: number,
  ): void {
    for (const device of this.devices.get(prefix) ?? []) {
      if (!device.apply(components, full)) continue;
      const power = device.power();
      if (power) this.state.update(device.config.id, { power, at: now });
    }
  }
}
