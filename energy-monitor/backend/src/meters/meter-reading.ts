import type { InverterExtra, PhaseValues } from '@energy-monitor/shared';

/** Egy mérő utolsó mért értéke, a megosztott típusok előjeleivel. */
export interface MeterReading {
  power: PhaseValues;
  /** A mérés ideje (ms, Unix). */
  at: number;
  inverter?: InverterExtra;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
