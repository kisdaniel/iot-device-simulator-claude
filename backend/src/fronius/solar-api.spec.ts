import type { Device } from '@iot-sim/shared';
import { readFileSync } from 'node:fs';
import { defaultChannel } from '../simulation/channel.js';
import { defaultInverter } from '../simulation/inverter.js';
import {
  inverterRealtime,
  meterRealtime,
  powerFlow,
  queryParam,
} from './solar-api.js';

const now = new Date('2026-12-23T07:19:50Z');

/** A valós Symo GEN24-ről rögzített minták (energy-monitor fixture-ök). */
function fixture(name: string): any {
  return JSON.parse(
    readFileSync(
      new URL(
        `../../../energy-monitor/backend/test/fixtures/${name}.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  );
}

function gen24(
  overrides: Partial<NonNullable<Device['fronius']>> = {},
): Device {
  const phase = (
    index: number,
    power: number,
    voltage: number,
    pf: number,
  ) => ({
    ...defaultChannel(index, now),
    power,
    voltage,
    powerFactor: pf,
    energyImportWh: index === 0 ? 16008418 : 0,
    energyExportWh: index === 0 ? 16294969 : 0,
  });
  return {
    id: 'f1',
    name: 'Symo GEN24',
    type: 'fronius-gen24',
    enabled: true,
    fronius: {
      deviceId: 'gen24-a1b2c3',
      phases: 3,
      inverterDeviceId: 1,
      hasMeter: true,
      meterDeviceId: 0,
      hasBattery: true,
      ...overrides,
    },
    switches: [],
    sensors: [],
    channels: [
      phase(0, 792.7, 233.2, 0.903),
      phase(1, 387.3, 241.7, 0.922),
      phase(2, -54.7, 236.9, 0.881),
    ],
    inverter: {
      ...defaultInverter(now),
      pvPower: 2150,
      batteryPower: -250,
      soc: 76.5,
      voltages: [235.67, 241.49, 235.75],
      energyTotalWh: 16294969,
    },
  };
}

/** A két objektum kulcsai rekurzívan (a Head.Timestamp és az értékek nélkül). */
function keys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return [prefix];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
    .sort();
}

describe('Fronius Solar API', () => {
  it('a GetMeterRealtimeData Scope=System ugyanazokat a mezőket adja, mint a valós mérő', () => {
    const response = meterRealtime(gen24(), { scope: 'system' }, now) as any;
    // A felhasználó által küldött teljes válasz mezőkészlete.
    const expected = [
      'Current_AC_Phase_1',
      'Current_AC_Phase_2',
      'Current_AC_Phase_3',
      'Current_AC_Sum',
      'Details.Manufacturer',
      'Details.Model',
      'Details.Serial',
      'Enable',
      'EnergyReactive_VArAC_Sum_Consumed',
      'EnergyReactive_VArAC_Sum_Produced',
      'EnergyReal_WAC_Minus_Absolute',
      'EnergyReal_WAC_Plus_Absolute',
      'EnergyReal_WAC_Sum_Consumed',
      'EnergyReal_WAC_Sum_Produced',
      'Frequency_Phase_Average',
      'Meter_Location_Current',
      'PowerApparent_S_Phase_1',
      'PowerApparent_S_Phase_2',
      'PowerApparent_S_Phase_3',
      'PowerApparent_S_Sum',
      'PowerFactor_Phase_1',
      'PowerFactor_Phase_2',
      'PowerFactor_Phase_3',
      'PowerFactor_Sum',
      'PowerReactive_Q_Phase_1',
      'PowerReactive_Q_Phase_2',
      'PowerReactive_Q_Phase_3',
      'PowerReactive_Q_Sum',
      'PowerReal_P_Phase_1',
      'PowerReal_P_Phase_2',
      'PowerReal_P_Phase_3',
      'PowerReal_P_Sum',
      'TimeStamp',
      'Visible',
      'Voltage_AC_PhaseToPhase_12',
      'Voltage_AC_PhaseToPhase_23',
      'Voltage_AC_PhaseToPhase_31',
      'Voltage_AC_Phase_1',
      'Voltage_AC_Phase_2',
      'Voltage_AC_Phase_3',
    ].sort();
    expect(keys(response.Body.Data['0'])).toEqual(expected);
    expect(keys(response.Head)).toEqual(
      keys(fixture('fronius-meter-system').Head),
    );
    expect(response.Head.RequestArguments).toEqual({ Scope: 'System' });
    expect(response.Body.Data['0']).toMatchObject({
      PowerReal_P_Phase_1: 792.7,
      PowerReal_P_Phase_3: -54.7,
      PowerReal_P_Sum: 1125.3,
      PowerFactor_Phase_3: -0.881,
      Voltage_AC_Phase_2: 241.7,
      EnergyReal_WAC_Sum_Consumed: 16008418,
      EnergyReal_WAC_Sum_Produced: 16294969,
      Details: { Manufacturer: 'Fronius', Model: 'Smart Meter TS 65A-3' },
    });
    expect(response.Body.Data['0'].Current_AC_Phase_3).toBeLessThan(0);
    expect(response.Body.Data['0'].Voltage_AC_PhaseToPhase_12).toBeCloseTo(
      411,
      0,
    );
  });

  it('Scope=Device&DeviceId=0 a mérő adatait közvetlenül a Data-ban adja', () => {
    const response = meterRealtime(
      gen24(),
      { Scope: 'Device', DeviceId: '0' },
      now,
    ) as any;
    expect(response.Body.Data.PowerReal_P_Sum).toBe(1125.3);
    expect(
      (meterRealtime(gen24(), { Scope: 'Device', DeviceId: '5' }, now) as any)
        .Head.Status.Code,
    ).toBe(255);
  });

  it('a 3PInverterData a valós válasz szerkezetét adja, az AC teljesítmény egyenlő osztásával', () => {
    const response = inverterRealtime(
      gen24(),
      { Scope: 'Device', DataCollection: '3PInverterData', DeviceId: '1' },
      now,
    ) as any;
    const real = fixture('fronius-inverter-3p');
    expect(keys(response.Body)).toEqual(keys(real.Body));
    expect(response.Head.RequestArguments).toEqual(real.Head.RequestArguments);
    // (2150 − 250) / 3 / 235,67 V
    expect(response.Body.Data.IAC_L1.Value).toBeCloseTo(1900 / 3 / 235.67, 6);
    expect(response.Body.Data.UAC_L2).toEqual({ Unit: 'V', Value: 241.49 });
  });

  it('a 3PInverterData hiányzó paraméterre és egyfázisú inverterre hibakódot ad', () => {
    expect(
      (
        inverterRealtime(
          gen24(),
          { Scope: 'Device', DeviceId: '1' },
          now,
        ) as any
      ).Head.Status.Code,
    ).toBe(255);
    expect(
      (
        inverterRealtime(
          gen24({ phases: 1 }),
          { Scope: 'Device', DataCollection: '3PInverterData', DeviceId: '1' },
          now,
        ) as any
      ).Head.Status.Code,
    ).toBe(255);
  });

  it('a GetPowerFlowRealtimeData a valós válasz mezőivel, a Fronius előjeleivel', () => {
    const response = powerFlow(gen24(), now) as any;
    const real = fixture('fronius-powerflow');
    expect(keys(response.Body.Data.Inverters['1'])).toEqual(
      keys(real.Body.Data.Inverters['1']),
    );
    for (const key of keys(real.Body.Data.Site))
      expect(keys(response.Body.Data.Site)).toContain(key);
    expect(response.Body.Data.Inverters['1']).toMatchObject({
      P: 1900,
      SOC: 76.5,
      DT: 1,
    });
    expect(response.Body.Data.Site).toMatchObject({
      Mode: 'bidirectional',
      P_PV: 2150,
      P_Akku: -250,
      P_Grid: 1125.3,
      P_Load: -3025.3,
      Meter_Location: 'grid',
    });
  });

  it('mérő és akku nélkül a P_Grid, P_Load és P_Akku null, éjjel a P_PV is', () => {
    const device = gen24({ hasMeter: false, hasBattery: false });
    device.inverter!.pvPower = 0;
    const site = (powerFlow(device, now) as any).Body.Data.Site;
    expect(site).toMatchObject({
      Mode: 'produce-only',
      P_PV: null,
      P_Akku: null,
      P_Grid: null,
      P_Load: null,
    });
    expect(
      (meterRealtime(device, { Scope: 'System' }, now) as any).Body.Data,
    ).toEqual({});
  });

  it('a lekérdezési paraméter neve kis- és nagybetűtől független', () => {
    expect(queryParam({ scope: 'system' }, 'Scope')).toBe('system');
    expect(queryParam({ DEVICEID: '1' }, 'DeviceId')).toBe('1');
  });
});
