import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENERGY_CONFIG } from '../../config/config.module.js';
import type {
  EnergyConfig,
  FroniusConfig,
  FroniusGen24Config,
} from '../../config/energy-config.js';
import { allMeters } from '../../config/energy-config.js';
import { EnergyState } from '../../energy/energy-state.service.js';
import type { MeterReading } from '../meter-reading.js';
import {
  FRONIUS_PATHS,
  parseInverterPhaseWeights,
  parseMeterData,
  parsePowerFlow,
  splitInverterPower,
} from './fronius-parser.js';

/** A Fronius eszközök (Smart Meter és GEN24 inverter) lekérdezése a Solar API-n, REST-en. */
@Injectable()
export class FroniusService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(FroniusService.name);
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly meters: FroniusConfig[];
  private readonly lastError = new Map<string, string>();
  private readonly weights = new Map<
    string,
    { value: [number, number, number] | null; fetchedAt: number }
  >();
  private readonly inFlight = new Set<string>();

  constructor(
    @Inject(ENERGY_CONFIG) config: EnergyConfig,
    private readonly state: EnergyState,
  ) {
    this.meters = allMeters(config).filter(
      (m): m is FroniusConfig =>
        m.type === 'fronius-meter' || m.type === 'fronius-gen24',
    );
  }

  onApplicationBootstrap(): void {
    for (const meter of this.meters) {
      const weights =
        meter.type === 'fronius-gen24'
          ? `, fázisarány: ${meter.phaseWeightsIntervalMs ? `${meter.phaseWeightsIntervalMs} ms-onként` : 'kikapcsolva'}`
          : '';
      this.logger.log(
        `Fronius lekérdezés: ${meter.name} (${meter.host}), ${meter.pollIntervalMs} ms-onként${weights}`,
      );
      void this.poll(meter);
      this.timers.push(
        setInterval(() => void this.poll(meter), meter.pollIntervalMs),
      );
    }
  }

  onApplicationShutdown(): void {
    for (const timer of this.timers) clearInterval(timer);
  }

  /** Egy mérő egy lekérdezése; a tesztek közvetlenül is hívhatják. */
  async poll(meter: FroniusConfig): Promise<void> {
    if (this.inFlight.has(meter.id)) return; // a lassú válasz ne halmozódjon
    this.inFlight.add(meter.id);
    try {
      const reading =
        meter.type === 'fronius-meter'
          ? await this.readMeter(meter)
          : await this.readInverter(meter);
      if (meter.invert)
        reading.power = reading.power.map((v) => -v) as MeterReading['power'];
      this.state.update(meter.id, reading);
      if (this.lastError.delete(meter.id))
        this.logger.log(`${meter.name}: a lekérdezés újra sikeres`);
    } catch (err) {
      const message = (err as Error).message;
      if (this.lastError.get(meter.id) !== message)
        this.logger.warn(
          `${meter.name} (${meter.host}): sikertelen lekérdezés: ${message}`,
        );
      this.lastError.set(meter.id, message);
    } finally {
      this.inFlight.delete(meter.id);
    }
  }

  private async readMeter(meter: FroniusConfig): Promise<MeterReading> {
    const response = await this.get(meter, FRONIUS_PATHS.meter);
    return {
      power: parseMeterData(
        response,
        meter.deviceId,
        meter.phases,
        meter.phase,
      ),
      at: Date.now(),
    };
  }

  private async readInverter(meter: FroniusGen24Config): Promise<MeterReading> {
    const flow = parsePowerFlow(
      await this.get(meter, FRONIUS_PATHS.powerFlow),
      meter.deviceId,
    );
    return {
      power: splitInverterPower(
        flow.inverterAc,
        meter.phases,
        meter.phase,
        await this.phaseWeights(meter),
      ),
      at: Date.now(),
      inverter: flow.extra,
    };
  }

  /**
   * A fázisonkénti arány a phaseWeightsIntervalMs szerint frissül (külön HTTP
   * kérés); 0-nál, vagy ha az inverter nem adja, egyenlő elosztás.
   */
  private async phaseWeights(
    meter: FroniusGen24Config,
  ): Promise<[number, number, number] | null> {
    if (meter.phases === 1 || meter.phaseWeightsIntervalMs === 0) return null;
    const now = Date.now();
    const cached = this.weights.get(meter.id);
    if (cached && now - cached.fetchedAt < meter.phaseWeightsIntervalMs)
      return cached.value;
    let value: [number, number, number] | null = null;
    try {
      value = parseInverterPhaseWeights(
        await this.get(meter, FRONIUS_PATHS.inverter3p(meter.deviceId)),
      );
    } catch {
      value = cached?.value ?? null; // átmeneti hibánál a korábbi arány marad
    }
    this.weights.set(meter.id, { value, fetchedAt: now });
    return value;
  }

  private async get(meter: FroniusConfig, path: string): Promise<unknown> {
    const response = await fetch(`${meter.host}${path}`, {
      signal: AbortSignal.timeout(meter.timeoutMs),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} – ${path}`);
    return response.json();
  }
}
