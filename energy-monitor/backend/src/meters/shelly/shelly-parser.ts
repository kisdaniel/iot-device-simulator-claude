import { phaseIndex, type PhaseValues } from '@energy-monitor/shared';
import type { ShellyMeterConfig } from '../../config/energy-config.js';
import { finiteOrNull } from '../meter-reading.js';

type Raw = Record<string, unknown>;

/**
 * A Shelly Gen2+ komponensek teljesítménymezője:
 * switch:N, cover:N és pm1:N → apower, em1:N → act_power, em:N → a/b/c_act_power.
 * Forrás: https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/
 */
export function singlePhasePower(
  component: string,
  status: Raw,
): number | null {
  const kind = component.split(':')[0];
  if (kind === 'switch' || kind === 'cover' || kind === 'pm1')
    return finiteOrNull(status.apower);
  if (kind === 'em1') return finiteOrNull(status.act_power);
  return null;
}

/** Az em:N komponens fázisonkénti hatásos teljesítménye (W). */
export function emPhasePower(
  status: Raw,
): [number | null, number | null, number | null] {
  return [
    finiteOrNull(status.a_act_power),
    finiteOrNull(status.b_act_power),
    finiteOrNull(status.c_act_power),
  ];
}

/** A mérőhöz szükséges komponensek azonosítói. */
export function requiredComponents(config: ShellyMeterConfig): string[] {
  if (config.type === 'shelly-gen2') return [config.component];
  return config.profile === 'triphase' ? ['em:0'] : ['em1:0', 'em1:1', 'em1:2'];
}

/**
 * Egy Shelly eszköz komponenseinek utolsó ismert állapota. Az állapotüzenetek
 * (status/<komponens>) teljes, a NotifyStatus értesítések részleges állapotot
 * hoznak; ezeket mezőnként összefésüli.
 */
export class ShellyDeviceState {
  private readonly components = new Map<string, Raw>();

  constructor(readonly config: ShellyMeterConfig) {}

  /**
   * Komponensállapotok beolvasása (komponensazonosító → állapot).
   * Igazat ad, ha a mérő valamelyik figyelt komponense változott.
   */
  apply(patch: Raw, replace = false): boolean {
    const watched = requiredComponents(this.config);
    let touched = false;
    for (const [key, value] of Object.entries(patch)) {
      if (!watched.includes(key) || !value || typeof value !== 'object')
        continue;
      const previous = replace ? {} : (this.components.get(key) ?? {});
      this.components.set(key, { ...previous, ...(value as Raw) });
      touched = true;
    }
    return touched;
  }

  /** Fázisonkénti teljesítmény, vagy null, ha még nincs minden szükséges érték. */
  power(): PhaseValues | null {
    const sign = this.config.invert ? -1 : 1;
    const result: PhaseValues = [0, 0, 0];

    if (this.config.type === 'shelly-gen2') {
      const status = this.components.get(this.config.component);
      const value = status
        ? singlePhasePower(this.config.component, status)
        : null;
      if (value === null) return null;
      result[phaseIndex(this.config.phase ?? 'L1')] = sign * value;
      return result;
    }

    if (this.config.profile === 'triphase') {
      const status = this.components.get('em:0');
      if (!status) return null;
      const phases = emPhasePower(status);
      if (phases.some((v) => v === null)) return null;
      return phases.map((v) => sign * (v as number)) as PhaseValues;
    }

    for (let i = 0; i < 3; i++) {
      const status = this.components.get(`em1:${i}`);
      const value = status ? finiteOrNull(status.act_power) : null;
      if (value === null) return null;
      result[i] = sign * value;
    }
    return result;
  }
}

/**
 * Az events/rpc topicon érkező értesítésből a komponensállapotok.
 * NotifyStatus: részleges, NotifyFullStatus: teljes állapot.
 */
export function parseRpcNotification(
  payload: unknown,
): { components: Raw; full: boolean } | null {
  if (!payload || typeof payload !== 'object') return null;
  const message = payload as Raw;
  if (
    message.method !== 'NotifyStatus' &&
    message.method !== 'NotifyFullStatus'
  )
    return null;
  const params = message.params;
  if (!params || typeof params !== 'object') return null;
  const { ts: _ts, ...components } = params as Raw;
  return { components, full: message.method === 'NotifyFullStatus' };
}
