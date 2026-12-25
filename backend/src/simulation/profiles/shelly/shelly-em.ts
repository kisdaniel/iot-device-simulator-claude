import type { Device, EnergyChannelState } from '@iot-sim/shared';
import { readChannel } from '../../channel.js';
import { round } from '../../meter.js';

/**
 * A Shelly 3EM-63 Gen3 mérőkomponensei. `triphase` profilban egy `em:0` (fázisonként
 * a_/b_/c_ előtaggal és összegekkel) és egy `emdata:0`; `monophase` profilban
 * csatornánként `em1:N` és `em1data:N`. Mezők:
 * https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/EM,
 * …/EMData, …/EM1 és …/EM1Data.
 */

const PHASE_KEYS = ['a', 'b', 'c'] as const;

export function emProfile(device: Device): 'triphase' | 'monophase' {
  return device.shelly?.emProfile ?? 'triphase';
}

function channels(device: Device): EnergyChannelState[] {
  return device.channels ?? [];
}

/** EM.GetStatus (`em:0`). */
export function emStatus(device: Device, now: Date): Record<string, unknown> {
  const status: Record<string, unknown> = { id: 0 };
  let current = 0;
  let power = 0;
  let apparent = 0;
  for (const state of channels(device)) {
    const key = PHASE_KEYS[state.index];
    if (!key) continue;
    const r = readChannel(state, now);
    status[`${key}_current`] = round(r.current, 3);
    status[`${key}_voltage`] = round(r.voltage, 1);
    status[`${key}_act_power`] = round(r.power, 1);
    status[`${key}_aprt_power`] = round(r.apparentPower, 1);
    status[`${key}_pf`] = round(r.powerFactor, 2);
    status[`${key}_freq`] = round(r.frequency, 1);
    current += r.current;
    power += r.power;
    apparent += r.apparentPower;
  }
  return {
    ...status,
    n_current: null,
    total_current: round(current, 3),
    total_act_power: round(power, 3),
    total_aprt_power: round(apparent, 3),
    user_calibrated_phase: [],
  };
}

/** EMData.GetStatus (`emdata:0`): Wh, fázisonként és összesítve. */
export function emDataStatus(
  device: Device,
  now: Date,
): Record<string, unknown> {
  const status: Record<string, unknown> = { id: 0 };
  let imported = 0;
  let exported = 0;
  for (const state of channels(device)) {
    const key = PHASE_KEYS[state.index];
    if (!key) continue;
    const r = readChannel(state, now);
    status[`${key}_total_act_energy`] = round(r.energyImport, 2);
    status[`${key}_total_act_ret_energy`] = round(r.energyExport, 2);
    imported += r.energyImport;
    exported += r.energyExport;
  }
  return {
    ...status,
    total_act: round(imported, 2),
    total_act_ret: round(exported, 2),
  };
}

/** EM1.GetStatus (`em1:N`). */
export function em1Status(
  state: EnergyChannelState,
  now: Date,
): Record<string, unknown> {
  const r = readChannel(state, now);
  return {
    id: state.index,
    current: round(r.current, 3),
    voltage: round(r.voltage, 1),
    act_power: round(r.power, 1),
    aprt_power: round(r.apparentPower, 1),
    pf: round(r.powerFactor, 2),
    freq: round(r.frequency, 1),
    calibration: 'factory',
  };
}

/** EM1Data.GetStatus (`em1data:N`). */
export function em1DataStatus(
  state: EnergyChannelState,
  now: Date,
): Record<string, unknown> {
  const r = readChannel(state, now);
  return {
    id: state.index,
    total_act_energy: round(r.energyImport, 2),
    total_act_ret_energy: round(r.energyExport, 2),
  };
}

/**
 * Az eszköz összes mérőkomponense (komponensazonosító → állapot), a profil szerint.
 * A `data` kapcsolóval csak a pillanatnyi, ill. csak a számlálókomponensek kérhetők.
 */
export function emComponents(
  device: Device,
  now: Date,
  part: 'all' | 'power' | 'data' = 'all',
): Record<string, Record<string, unknown>> {
  if (channels(device).length === 0) return {};
  const power = part !== 'data';
  const data = part !== 'power';
  const result: Record<string, Record<string, unknown>> = {};
  if (emProfile(device) === 'triphase') {
    if (power) result['em:0'] = emStatus(device, now);
    if (data) result['emdata:0'] = emDataStatus(device, now);
    return result;
  }
  for (const state of channels(device)) {
    if (power) result[`em1:${state.index}`] = em1Status(state, now);
  }
  for (const state of channels(device)) {
    if (data) result[`em1data:${state.index}`] = em1DataStatus(state, now);
  }
  return result;
}

/** EM.GetConfig: a 3EM-63 alapértékei (63 A-es beépített áramváltó). */
export function emConfig(): Record<string, unknown> {
  return {
    id: 0,
    name: null,
    blink_mode_selector: 'active_energy',
    phase_selector: 'all',
    monitor_phase_sequence: false,
    reverse: {},
    ct_type: '63A',
  };
}

/** EM1.GetConfig. */
export function em1Config(state: EnergyChannelState): Record<string, unknown> {
  return { id: state.index, name: null, reverse: false, ct_type: '63A' };
}
