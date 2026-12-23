import {
  type EnergySnapshot,
  phaseIndex,
  type PhaseId,
  type PhaseValues,
} from '@energy-monitor/shared';
import { Inject, Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import { ENERGY_CONFIG } from '../config/config.module.js';
import { allMeters, type EnergyConfig } from '../config/energy-config.js';
import type { MeterReading } from '../meters/meter-reading.js';
import { buildSnapshot } from './balance.js';

/** A mérők utolsó értékei és az MQTT-kapcsolat állapota; ebből készül a pillanatkép. */
@Injectable()
export class EnergyState {
  private readonly readings = new Map<string, MeterReading>();
  private mqttConnected = false;
  /** Minden új mért értéknél jelez (a mérő azonosítójával). */
  readonly changed$ = new Subject<string>();

  /** Mérő → fázisátrendezés (a konfiguráció phaseMap mezője). */
  private readonly phaseMaps = new Map<string, [PhaseId, PhaseId, PhaseId]>();

  constructor(@Inject(ENERGY_CONFIG) private readonly config: EnergyConfig) {
    for (const meter of allMeters(config))
      if (meter.phaseMap) this.phaseMaps.set(meter.id, meter.phaseMap);
  }

  /**
   * Új mért érték. A mérő saját fázissorrendjében érkezik; itt kerül a ház
   * fázisaira (phaseMap), így minden mérőtípusra és az összesítésre is érvényes.
   */
  update(meterId: string, reading: MeterReading): void {
    const map = this.phaseMaps.get(meterId);
    if (map) reading = { ...reading, power: remapPhases(reading.power, map) };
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

/** A mérő i. fázisának értéke a ház map[i] fázisára kerül. */
export function remapPhases(
  power: PhaseValues,
  map: [PhaseId, PhaseId, PhaseId],
): PhaseValues {
  const result: PhaseValues = [0, 0, 0];
  for (let i = 0; i < 3; i++) result[phaseIndex(map[i])] = power[i];
  return result;
}
