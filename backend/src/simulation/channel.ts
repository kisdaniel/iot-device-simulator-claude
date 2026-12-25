import type { EnergyChannelState } from '@iot-sim/shared';

/** Új csatorna: nincs teljesítmény, 230 V, cos φ = 1, 50 Hz, nullázott számlálók. */
export function defaultChannel(
  index: number,
  now: Date = new Date(),
): EnergyChannelState {
  return {
    index,
    power: 0,
    voltage: 230,
    powerFactor: 1,
    frequency: 50,
    currentOverride: null,
    energyImportWh: 0,
    energyExportWh: 0,
    energyUpdatedAt: now.toISOString(),
  };
}

/** A csatorna pillanatnyi, jelentendő értékei (kerekítés nélkül). */
export interface ChannelReading {
  /** W, előjeles: + vételezés, − visszatáplálás */
  power: number;
  /** VA, mindig nemnegatív */
  apparentPower: number;
  /** A, mindig nemnegatív */
  current: number;
  voltage: number;
  /** Előjeles, mint a Shelly `pf` mezője: visszatáplálásnál negatív. */
  powerFactor: number;
  frequency: number;
  /** Wh */
  energyImport: number;
  /** Wh */
  energyExport: number;
}

/**
 * A számlálók a megadott pillanatban: a rögzített értékek, plusz az azóta eltelt idő
 * a pillanatnyi teljesítménnyel, az előjel szerint a vételezett vagy a visszatáplált
 * számlálón. Az eltelt idő nem lehet negatív.
 */
export function channelEnergyAt(
  state: EnergyChannelState,
  now: Date,
): { energyImport: number; energyExport: number } {
  const elapsed = Math.max(
    0,
    now.getTime() - Date.parse(state.energyUpdatedAt),
  );
  const wh = (Math.abs(state.power) * elapsed) / 3_600_000;
  return {
    energyImport: state.energyImportWh + (state.power > 0 ? wh : 0),
    energyExport: state.energyExportWh + (state.power < 0 ? wh : 0),
  };
}

/** Rögzíti a számlálókat a megadott pillanatig (teljesítményváltozás és mentés előtt). */
export function commitChannel(state: EnergyChannelState, now: Date): void {
  const energy = channelEnergyAt(state, now);
  state.energyImportWh = energy.energyImport;
  state.energyExportWh = energy.energyExport;
  if (now.getTime() > Date.parse(state.energyUpdatedAt)) {
    state.energyUpdatedAt = now.toISOString();
  }
}

/** I = |P| / (U · cos φ), vagy a kézzel megadott érték; S = U · I. */
export function readChannel(
  state: EnergyChannelState,
  now: Date = new Date(),
): ChannelReading {
  const divisor = state.voltage * state.powerFactor;
  const current =
    state.currentOverride ??
    (divisor > 0 ? Math.abs(state.power) / divisor : 0);
  const energy = channelEnergyAt(state, now);
  return {
    power: state.power,
    apparentPower: state.voltage * current,
    current,
    voltage: state.voltage,
    powerFactor: state.power < 0 ? -state.powerFactor : state.powerFactor,
    frequency: state.frequency,
    ...energy,
  };
}
