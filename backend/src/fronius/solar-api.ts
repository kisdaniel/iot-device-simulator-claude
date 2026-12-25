import type { Device, EnergyChannelState } from '@iot-sim/shared';
import { createHash } from 'node:crypto';
import { readChannel } from '../simulation/channel.js';
import { inverterAcPower, inverterEnergyAt } from '../simulation/inverter.js';
import { round } from '../simulation/meter.js';

/**
 * A Fronius Solar API v1 válaszai a szimulált GEN24 inverterből és Smart Meterből.
 * A mezők a valós eszköz válaszait követik (lásd docs/technikai-specifikacio.md,
 * „Fronius Solar API”); minden válasz { Body: { Data }, Head } alakú.
 */

export type SolarApiResponse = { Body: { Data: unknown }; Head: SolarApiHead };

interface SolarApiHead {
  RequestArguments: Record<string, string>;
  Status: { Code: number; Reason: string; UserMessage: string };
  Timestamp: string;
}

/** A Solar API végpontjai, ahogy az útvonal végén szerepelnek. */
export const SOLAR_API_ENDPOINTS = [
  'GetPowerFlowRealtimeData.fcgi',
  'GetMeterRealtimeData.cgi',
  'GetInverterRealtimeData.cgi',
  'GetAPIVersion.cgi',
] as const;

/** A Timestamp a valós eszköz formájában: másodpercre, időzóna-eltolással. */
function timestamp(now: Date): string {
  return `${now.toISOString().slice(0, 19)}+00:00`;
}

function head(
  now: Date,
  args: Record<string, string>,
  code = 0,
  reason = '',
): SolarApiHead {
  return {
    RequestArguments: args,
    Status: { Code: code, Reason: reason, UserMessage: '' },
    Timestamp: timestamp(now),
  };
}

function error(
  now: Date,
  args: Record<string, string>,
  reason: string,
): SolarApiResponse {
  return { Body: { Data: {} }, Head: head(now, args, 255, reason) };
}

/** A lekérdezési paraméterek kis- és nagybetűtől független olvasása. */
export function queryParam(
  query: Record<string, unknown>,
  name: string,
): string | undefined {
  const key = Object.keys(query).find(
    (k) => k.toLowerCase() === name.toLowerCase(),
  );
  const value = key === undefined ? undefined : query[key];
  return typeof value === 'string' ? value : undefined;
}

/** Az inverter fázisszáma, akkumulátora és a mérő megléte. */
function config(device: Device) {
  const fronius = device.fronius;
  if (!fronius || !device.inverter)
    throw new Error(`A(z) ${device.id} eszköz nem Fronius inverter.`);
  return { fronius, inverter: device.inverter };
}

/** A Smart Meter fázisainak összteljesítménye (W, + vételezés); mérő nélkül null. */
function gridPower(device: Device): number | null {
  if (!device.fronius?.hasMeter || !device.channels) return null;
  return device.channels.reduce((sum, c) => sum + c.power, 0);
}

/** GetPowerFlowRealtimeData.fcgi: a telephely teljesítményfolyama. */
export function powerFlow(device: Device, now: Date): SolarApiResponse {
  const { fronius, inverter } = config(device);
  const ac = inverterAcPower(inverter, fronius.hasBattery);
  const grid = gridPower(device);
  const load = grid === null ? null : grid + ac;
  const autonomy =
    load === null || load <= 0
      ? null
      : Math.min(100, Math.max(0, ((load - Math.max(0, grid!)) / load) * 100));
  const selfConsumption =
    grid === null || ac <= 0
      ? null
      : Math.min(100, Math.max(0, ((ac - Math.max(0, -grid)) / ac) * 100));
  const mode = fronius.hasBattery
    ? 'bidirectional'
    : fronius.hasMeter
      ? 'meter'
      : 'produce-only';
  return {
    Body: {
      Data: {
        Inverters: {
          [String(fronius.inverterDeviceId)]: {
            Battery_Mode: fronius.hasBattery ? 'normal' : 'disabled',
            DT: 1,
            P: round(ac, 1),
            ...(fronius.hasBattery ? { SOC: round(inverter.soc, 1) } : {}),
          },
        },
        Site: {
          BackupMode: false,
          BatteryStandby: false,
          E_Day: null,
          E_Total: round(
            inverterEnergyAt(inverter, now, fronius.hasBattery),
            1,
          ),
          E_Year: null,
          Meter_Location: fronius.hasMeter ? 'grid' : 'unknown',
          Mode: mode,
          P_Akku: fronius.hasBattery ? round(inverter.batteryPower, 1) : null,
          P_Grid: grid === null ? null : round(grid, 1),
          // A fogyasztás a Fronius előjelével negatív.
          P_Load: load === null ? null : round(-load, 1),
          // Éjjel (nincs termelés) a valós eszköz null-t ad.
          P_PV: inverter.pvPower > 0 ? round(inverter.pvPower, 1) : null,
          rel_Autonomy: autonomy === null ? null : round(autonomy, 1),
          rel_SelfConsumption:
            selfConsumption === null ? null : round(selfConsumption, 1),
        },
        Version: '12',
      },
    },
    Head: head(now, {}),
  };
}

/** A Smart Meter tízjegyű sorozatszáma, az eszközazonosítóból képezve (állandó). */
function meterSerial(deviceId: string): string {
  const hash = createHash('sha1').update(deviceId).digest();
  return String(hash.readUInt32BE(0) % 10_000_000_000).padStart(10, '0');
}

/**
 * Egy Smart Meter bejegyzés. Fázisonként: előjeles áram és teljesítménytényező
 * (visszatáplálásnál negatív), látszólagos és meddő teljesítmény; összegek és
 * vonali feszültségek. A meddő energiát a szimulátor nem követi (0).
 */
export function meterEntry(device: Device, now: Date): Record<string, unknown> {
  const { fronius } = config(device);
  const channels: EnergyChannelState[] = device.channels ?? [];
  const entry: Record<string, unknown> = {};
  let current = 0;
  let active = 0;
  let apparent = 0;
  let reactive = 0;
  let imported = 0;
  let exported = 0;
  let frequency = 0;
  const voltages: number[] = [];
  for (const state of channels) {
    const r = readChannel(state, now);
    const n = state.index + 1;
    const sign = r.power < 0 ? -1 : 1;
    const q = -Math.sqrt(Math.max(0, r.apparentPower ** 2 - r.power ** 2));
    entry[`Current_AC_Phase_${n}`] = round(sign * r.current, 3);
    entry[`PowerApparent_S_Phase_${n}`] = round(r.apparentPower, 1);
    entry[`PowerFactor_Phase_${n}`] = round(r.powerFactor, 3);
    entry[`PowerReactive_Q_Phase_${n}`] = round(q, 1);
    entry[`PowerReal_P_Phase_${n}`] = round(r.power, 1);
    entry[`Voltage_AC_Phase_${n}`] = round(r.voltage, 1);
    current += sign * r.current;
    active += r.power;
    apparent += r.apparentPower;
    reactive += q;
    imported += r.energyImport;
    exported += r.energyExport;
    frequency += r.frequency;
    voltages.push(r.voltage);
  }
  if (voltages.length === 3) {
    // Szimmetrikus, 120°-os fázisszög mellett U_ab² = U_a² + U_b² + U_a·U_b.
    const lineToLine = (a: number, b: number) =>
      round(Math.sqrt(a * a + b * b + a * b), 1);
    entry.Voltage_AC_PhaseToPhase_12 = lineToLine(voltages[0], voltages[1]);
    entry.Voltage_AC_PhaseToPhase_23 = lineToLine(voltages[1], voltages[2]);
    entry.Voltage_AC_PhaseToPhase_31 = lineToLine(voltages[2], voltages[0]);
  }
  return {
    ...entry,
    Current_AC_Sum: round(current, 3),
    Details: {
      Manufacturer: 'Fronius',
      Model:
        channels.length === 3
          ? 'Smart Meter TS 65A-3'
          : 'Smart Meter TS 100A-1',
      Serial: meterSerial(fronius.deviceId),
    },
    Enable: 1,
    EnergyReactive_VArAC_Sum_Consumed: 0,
    EnergyReactive_VArAC_Sum_Produced: 0,
    EnergyReal_WAC_Minus_Absolute: round(exported, 0),
    EnergyReal_WAC_Plus_Absolute: round(imported, 0),
    EnergyReal_WAC_Sum_Consumed: round(imported, 0),
    EnergyReal_WAC_Sum_Produced: round(exported, 0),
    Frequency_Phase_Average: channels.length
      ? round(frequency / channels.length, 1)
      : 50,
    Meter_Location_Current: 0,
    PowerApparent_S_Sum: round(apparent, 1),
    PowerFactor_Sum: apparent > 0 ? round(active / apparent, 3) : 1,
    PowerReactive_Q_Sum: round(reactive, 1),
    PowerReal_P_Sum: round(active, 1),
    TimeStamp: Math.floor(now.getTime() / 1000),
    Visible: 1,
  };
}

/** GetMeterRealtimeData.cgi: Scope=System (minden mérő) vagy Scope=Device&DeviceId=N. */
export function meterRealtime(
  device: Device,
  query: Record<string, unknown>,
  now: Date,
): SolarApiResponse {
  const { fronius } = config(device);
  const scope = (queryParam(query, 'Scope') ?? '').toLowerCase();
  if (scope === 'system') {
    return {
      Body: {
        Data: fronius.hasMeter
          ? { [String(fronius.meterDeviceId)]: meterEntry(device, now) }
          : {},
      },
      Head: head(now, { Scope: 'System' }),
    };
  }
  const id = queryParam(query, 'DeviceId');
  const args = { DeviceClass: 'Meter', DeviceId: id ?? '', Scope: 'Device' };
  if (scope !== 'device')
    return error(
      now,
      { Scope: scope },
      "Parameter 'Scope' missing or invalid.",
    );
  if (!fronius.hasMeter || id !== String(fronius.meterDeviceId))
    return error(now, args, `Device ${id ?? ''} not found.`);
  return { Body: { Data: meterEntry(device, now) }, Head: head(now, args) };
}

/**
 * GetInverterRealtimeData.cgi, Scope=Device: CommonInverterData vagy 3PInverterData.
 * A háromfázisú adat az AC teljesítményt egyenlően osztja a fázisokra (I = P/3/U).
 */
export function inverterRealtime(
  device: Device,
  query: Record<string, unknown>,
  now: Date,
): SolarApiResponse {
  const { fronius, inverter } = config(device);
  const id = queryParam(query, 'DeviceId') ?? '';
  const collection = queryParam(query, 'DataCollection');
  const args = {
    ...(collection ? { DataCollection: collection } : {}),
    DeviceId: id,
    Scope: queryParam(query, 'Scope') ?? '',
  };
  if (!collection)
    return error(now, args, "Parameter 'DataCollection' missing.");
  if (id !== String(fronius.inverterDeviceId))
    return error(now, args, `Device ${id} not found.`);
  const ac = inverterAcPower(inverter, fronius.hasBattery);
  const v = (Value: number | null, Unit: string) => ({ Unit, Value });
  if (collection === '3PInverterData') {
    if (fronius.phases !== 3)
      return error(now, args, 'DataCollection not supported by this device.');
    const data: Record<string, unknown> = {};
    inverter.voltages.forEach((u, i) => {
      data[`IAC_L${i + 1}`] = v(u > 0 ? Math.abs(ac) / 3 / u : 0, 'A');
    });
    inverter.voltages.forEach((u, i) => {
      data[`UAC_L${i + 1}`] = v(u, 'V');
    });
    return { Body: { Data: data }, Head: head(now, args) };
  }
  if (collection === 'CommonInverterData') {
    const u = inverter.voltages[0];
    const current =
      fronius.phases === 3 ? Math.abs(ac) / 3 / u : Math.abs(ac) / u;
    return {
      Body: {
        Data: {
          DAY_ENERGY: v(null, 'Wh'),
          FAC: v(50, 'Hz'),
          IAC: v(u > 0 ? round(current, 3) : 0, 'A'),
          PAC: v(round(ac, 1), 'W'),
          TOTAL_ENERGY: v(
            round(inverterEnergyAt(inverter, now, fronius.hasBattery), 1),
            'Wh',
          ),
          UAC: v(u, 'V'),
          YEAR_ENERGY: v(null, 'Wh'),
        },
      },
      Head: head(now, args),
    };
  }
  return error(now, args, `DataCollection '${collection}' not supported.`);
}

/** GetAPIVersion.cgi: a Solar API verziója (az útvonal alapja). */
export function apiVersion(): Record<string, unknown> {
  return {
    APIVersion: 1,
    BaseURL: '/solar_api/v1/',
    CompatibilityRange: '1.8-1',
  };
}

/** Egy kérés kiszolgálása; ismeretlen végpontra null (404). */
export function solarApi(
  device: Device,
  endpoint: string,
  query: Record<string, unknown>,
  now: Date,
): unknown {
  switch (endpoint) {
    case 'GetPowerFlowRealtimeData.fcgi':
      return powerFlow(device, now);
    case 'GetMeterRealtimeData.cgi':
      return meterRealtime(device, query, now);
    case 'GetInverterRealtimeData.cgi':
      return inverterRealtime(device, query, now);
    case 'GetAPIVersion.cgi':
      return apiVersion();
    default:
      return null;
  }
}
