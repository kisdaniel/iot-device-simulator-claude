import {
  type InverterExtra,
  phaseIndex,
  type PhaseId,
  type PhaseValues,
} from '@energy-monitor/shared';
import { finiteOrNull } from '../meter-reading.js';

/**
 * A Fronius Solar API v1 válaszainak feldolgozása.
 * Forrás: Fronius Solar API V1 (42,0410,2012), GEN24-en is érvényes végpontok:
 * - /solar_api/v1/GetPowerFlowRealtimeData.fcgi
 * - /solar_api/v1/GetMeterRealtimeData.cgi?Scope=System (Body.Data.<deviceId>)
 * - /solar_api/v1/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=<n>&DataCollection=3PInverterData
 */

type Raw = Record<string, unknown>;

export const FRONIUS_PATHS = {
  powerFlow: '/solar_api/v1/GetPowerFlowRealtimeData.fcgi',
  meter: '/solar_api/v1/GetMeterRealtimeData.cgi?Scope=System',
  inverter3p: (deviceId: number) =>
    `/solar_api/v1/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=${deviceId}&DataCollection=3PInverterData`,
};

export class FroniusResponseError extends Error {}

function asObject(value: unknown): Raw | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Raw)
    : null;
}

/** A mező értéke; a régebbi válaszokban {"Value": x, "Unit": "W"} alakú. */
export function froniusNumber(value: unknown): number | null {
  const obj = asObject(value);
  return finiteOrNull(obj ? obj.Value : value);
}

/** A Body.Data rész; hibakódnál (Head.Status.Code ≠ 0) kivételt dob. */
export function froniusData(response: unknown): Raw {
  const root = asObject(response);
  const head = asObject(root?.Head);
  const status = asObject(head?.Status);
  const code = status ? froniusNumber(status.Code) : 0;
  if (code !== null && code !== 0) {
    const reason =
      typeof status?.Reason === 'string' ? `: ${status.Reason}` : '';
    throw new FroniusResponseError(
      `A Fronius hibakódot adott (${code})${reason}`,
    );
  }
  const data = asObject(asObject(root?.Body)?.Data);
  if (!data)
    throw new FroniusResponseError('A Fronius válaszából hiányzik a Body.Data');
  return data;
}

/**
 * A mérő adatai: Scope=System válasznál a Body.Data.<deviceId> bejegyzés,
 * Scope=Device válasznál maga a Body.Data.
 */
export function meterEntry(data: Raw, deviceId: number): Raw {
  if ('PowerReal_P_Phase_1' in data || 'PowerReal_P_Sum' in data) return data;
  const entry = asObject(data[String(deviceId)]);
  if (!entry) {
    const ids = Object.keys(data).join(', ') || 'nincs';
    throw new FroniusResponseError(
      `Nincs ${deviceId} azonosítójú mérő a válaszban (elérhető: ${ids})`,
    );
  }
  return entry;
}

/**
 * A Smart Meter fázisonkénti hatásos teljesítménye (W). A betáplálási pontra
 * szerelt mérőnél pozitív = vételezés a hálózatból, negatív = betáplálás.
 */
export function parseMeterData(
  response: unknown,
  deviceId: number,
  phases: 1 | 3,
  phase: PhaseId | null,
): PhaseValues {
  const data = meterEntry(froniusData(response), deviceId);
  const result: PhaseValues = [0, 0, 0];
  if (phases === 1) {
    const value =
      froniusNumber(data.PowerReal_P_Phase_1) ??
      froniusNumber(data.PowerReal_P_Sum);
    if (value === null)
      throw new FroniusResponseError(
        'A mérő válaszából hiányzik a PowerReal_P_Phase_1',
      );
    result[phaseIndex(phase ?? 'L1')] = value;
    return result;
  }
  for (let i = 0; i < 3; i++) {
    const value = froniusNumber(data[`PowerReal_P_Phase_${i + 1}`]);
    if (value === null)
      throw new FroniusResponseError(
        `A mérő válaszából hiányzik a PowerReal_P_Phase_${i + 1}`,
      );
    result[i] = value;
  }
  return result;
}

export interface PowerFlow {
  /** Az inverter AC teljesítménye (W): pozitív = termel. */
  inverterAc: number;
  extra: InverterExtra;
}

/** Az inverter AC teljesítménye és a napelem/akkumulátor adatok a PowerFlow válaszból. */
export function parsePowerFlow(response: unknown, deviceId: number): PowerFlow {
  const data = froniusData(response);
  const site = asObject(data.Site) ?? {};
  const inverters = asObject(data.Inverters) ?? {};
  const inverter =
    asObject(inverters[String(deviceId)]) ??
    asObject(Object.values(inverters)[0]);

  const pv = froniusNumber(site.P_PV);
  const battery = froniusNumber(site.P_Akku);
  let inverterAc = inverter ? froniusNumber(inverter.P) : null;
  // Ha nincs inverterenkénti érték, a DC oldalból becsül (veszteség nélkül).
  if (inverterAc === null && (pv !== null || battery !== null))
    inverterAc = (pv ?? 0) + (battery ?? 0);
  if (inverterAc === null)
    throw new FroniusResponseError(
      'A PowerFlow válaszából hiányzik az inverter teljesítménye',
    );

  return {
    inverterAc,
    extra: {
      pv: pv === null ? (site.P_PV === null ? 0 : null) : pv,
      battery,
      soc: inverter ? froniusNumber(inverter.SOC) : null,
    },
  };
}

/** A 3PInverterData válaszból a fázisonkénti U·I szorzat (VA), vagy null. */
export function parseInverterPhaseWeights(
  response: unknown,
): [number, number, number] | null {
  const data = froniusData(response);
  const weights: number[] = [];
  for (let i = 1; i <= 3; i++) {
    const u = froniusNumber(data[`UAC_L${i}`]);
    const current = froniusNumber(data[`IAC_L${i}`]);
    if (u === null || current === null) return null;
    weights.push(Math.abs(u * current));
  }
  return weights as [number, number, number];
}

/**
 * Az inverter AC teljesítményének szétosztása a fázisokra. A Solar API csak az
 * összteljesítményt adja hatásos teljesítményként; a fázisonkénti U·I arányában
 * osztjuk szét, ennek hiányában egyenlően.
 */
export function splitInverterPower(
  total: number,
  phases: 1 | 3,
  phase: PhaseId | null,
  weights: [number, number, number] | null,
): PhaseValues {
  const result: PhaseValues = [0, 0, 0];
  if (phases === 1) {
    result[phaseIndex(phase ?? 'L1')] = total;
    return result;
  }
  const sum = weights ? weights[0] + weights[1] + weights[2] : 0;
  for (let i = 0; i < 3; i++)
    result[i] = sum > 0 ? (total * weights![i]) / sum : total / 3;
  return result;
}
