import type { EnergySnapshot } from '@energy-monitor/shared';
import { Inject, Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import { ENERGY_CONFIG } from '../config/config.module.js';
import type { EnergyConfig } from '../config/energy-config.js';
import type { MeterReading } from '../meters/meter-reading.js';
import { buildSnapshot } from './balance.js';

/** A mérők utolsó értékei és az MQTT-kapcsolat állapota; ebből készül a pillanatkép. */
@Injectable()
export class EnergyState {
  private readonly readings = new Map<string, MeterReading>();
  private mqttConnected = false;
  /** Minden új mért értéknél jelez (a mérő azonosítójával). */
  readonly changed$ = new Subject<string>();

  constructor(@Inject(ENERGY_CONFIG) private readonly config: EnergyConfig) {}

  update(meterId: string, reading: MeterReading): void {
    this.readings.set(meterId, reading);
    this.changed$.next(meterId);
  }

  setMqttConnected(connected: boolean): void {
    this.mqttConnected = connected;
  }

  reading(meterId: string): MeterReading | undefined {
    return this.readings.get(meterId);
  }

  snapshot(now = Date.now()): EnergySnapshot {
    return buildSnapshot(this.config, this.readings, now, this.mqttConnected);
  }
}
