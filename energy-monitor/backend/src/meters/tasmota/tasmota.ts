import { phaseIndex, type PhaseValues } from '@energy-monitor/shared';
import type { TasmotaMeterConfig } from '../../config/energy-config.js';
import { finiteOrNull } from '../meter-reading.js';

/**
 * Tasmota energiamérő. A FullTopic (alap: %prefix%/%topic%/) szerint:
 * - tele/<topic>/SENSOR: {"ENERGY": {"Power": 45, ...}} (TelePeriod-onként),
 * - stat/<topic>/STATUS10: {"StatusSNS": {"ENERGY": {...}}} (a "Status 10" parancs válasza).
 * Több csatornánál (pl. háromfázisú vagy kétcsatornás mérő) a Power tömb.
 * Forrás: https://tasmota.github.io/docs/MQTT/ és /Commands/#status
 */
export function tasmotaTopic(
  config: TasmotaMeterConfig,
  prefix: 'cmnd' | 'stat' | 'tele',
  command: string,
): string {
  return (
    config.fullTopic
      .replace('%prefix%', prefix)
      .replace('%topic%', config.topic) + command
  );
}

type Raw = Record<string, unknown>;

/** Az ENERGY blokk Power mezője (szám vagy tömb), a SENSOR vagy a STATUS10 üzenetből. */
export function energyPower(payload: unknown): number | number[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Raw;
  const sns = (
    root.StatusSNS && typeof root.StatusSNS === 'object' ? root.StatusSNS : root
  ) as Raw;
  const energy = sns.ENERGY;
  if (!energy || typeof energy !== 'object') return null;
  const power = (energy as Raw).Power;
  if (Array.isArray(power)) {
    const values = power.map(finiteOrNull);
    return values.every((v) => v !== null) ? (values as number[]) : null;
  }
  return finiteOrNull(power);
}

/** A mérő fázisonkénti teljesítménye az üzenetből, vagy null, ha nem értelmezhető. */
export function tasmotaPhasePower(
  config: TasmotaMeterConfig,
  payload: unknown,
): PhaseValues | null {
  const power = energyPower(payload);
  if (power === null) return null;
  const sign = config.invert ? -1 : 1;
  const result: PhaseValues = [0, 0, 0];
  if (config.phases === 3) {
    if (!Array.isArray(power) || power.length < 3) return null;
    for (let i = 0; i < 3; i++) result[i] = sign * power[i];
    return result;
  }
  const value = Array.isArray(power)
    ? power[config.channel]
    : config.channel === 0
      ? power
      : undefined;
  if (value === undefined) return null;
  result[phaseIndex(config.phase ?? 'L1')] = sign * value;
  return result;
}
