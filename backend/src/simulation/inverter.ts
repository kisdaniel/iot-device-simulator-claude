import type { InverterState } from '@iot-sim/shared';

/** Új inverter: nincs termelés, üres akku helyett 50 %, 230 V fázisonként. */
export function defaultInverter(now: Date = new Date()): InverterState {
  return {
    pvPower: 0,
    batteryPower: 0,
    soc: 50,
    voltages: [230, 230, 230],
    energyTotalWh: 0,
    energyUpdatedAt: now.toISOString(),
  };
}

/**
 * Az inverter AC teljesítménye (W): a napelem és az akkumulátor összege, veszteség
 * nélkül. Pozitív: termel (a ház felé ad), negatív: az akkut a hálózatból tölti.
 */
export function inverterAcPower(
  state: InverterState,
  hasBattery = true,
): number {
  return state.pvPower + (hasBattery ? state.batteryPower : 0);
}

/** A leadott AC energia (E_Total) a megadott pillanatban; csak a termelés számít. */
export function inverterEnergyAt(
  state: InverterState,
  now: Date,
  hasBattery = true,
): number {
  const elapsed = Math.max(
    0,
    now.getTime() - Date.parse(state.energyUpdatedAt),
  );
  const power = Math.max(0, inverterAcPower(state, hasBattery));
  return state.energyTotalWh + (power * elapsed) / 3_600_000;
}

/** Rögzíti a számlálót a megadott pillanatig (teljesítményváltozás és mentés előtt). */
export function commitInverter(
  state: InverterState,
  now: Date,
  hasBattery = true,
): void {
  state.energyTotalWh = inverterEnergyAt(state, now, hasBattery);
  if (now.getTime() > Date.parse(state.energyUpdatedAt)) {
    state.energyUpdatedAt = now.toISOString();
  }
}
