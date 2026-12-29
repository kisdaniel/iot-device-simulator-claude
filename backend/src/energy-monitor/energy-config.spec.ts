import type { Device } from '@iot-sim/shared';
import { parse } from 'yaml';
import { defaultChannel } from '../simulation/channel.js';
import { defaultInverter } from '../simulation/inverter.js';
import { defaultMeter } from '../simulation/meter.js';
import { buildEnergyMonitorConfig } from './energy-config.js';

const now = new Date('2026-12-01T10:00:00Z');
const options = {
  mqtt: { url: 'mqtt://mosquitto:1883' },
  simulatorUrl: 'http://simulator:3000',
};

const shellyBase = {
  generation: 3 as const,
  topicPrefix: null,
  rpcNtf: true,
  statusNtf: true,
  enableControl: true,
  addon: { enabled: false, sensorCount: 0 },
};

const devices: Device[] = [
  {
    id: 'sw',
    name: 'Nappali',
    type: 'shelly-2pm',
    enabled: true,
    shelly: { ...shellyBase, deviceId: 'shelly2pmg3-a8032abe54dd' },
    switches: [0, 1].map((index) => ({
      index,
      output: false,
      source: 'init',
      meter: defaultMeter(now),
    })),
    sensors: [],
  },
  {
    id: 'em',
    name: 'Hőszivattyú',
    type: 'shelly-3em-63',
    enabled: true,
    shelly: {
      ...shellyBase,
      deviceId: 'shelly3em63g3-a0b1c2d3e4f6',
      emProfile: 'triphase',
    },
    switches: [],
    sensors: [],
    channels: [0, 1, 2].map((i) => defaultChannel(i, now)),
  },
  {
    id: 'tas',
    name: 'Mosógép',
    type: 'tasmota',
    enabled: false,
    tasmota: {
      mac: 'A1B2C3D4E5F6',
      topic: 'tasmota_E5F6',
      fullTopic: '%prefix%/%topic%/',
      groupTopic: 'tasmotas',
      relayCount: 1,
      hasEnergy: true,
      sensorCount: 0,
      discovery: false,
      telePeriod: 300,
      publishOnChange: true,
      powerRetain: false,
    },
    switches: [
      { index: 0, output: false, source: 'init', meter: defaultMeter(now) },
    ],
    sensors: [],
  },
  {
    id: 'fr',
    name: 'Symo GEN24',
    type: 'fronius-gen24',
    enabled: true,
    fronius: {
      deviceId: 'gen24-hazi',
      phases: 3,
      inverterDeviceId: 1,
      hasMeter: true,
      meterDeviceId: 0,
      hasBattery: true,
    },
    switches: [],
    sensors: [],
    channels: [0, 1, 2].map((i) => defaultChannel(i, now)),
    inverter: defaultInverter(now),
  },
];

describe('energiamonitor-konfiguráció', () => {
  it('a Fronius Smart Meter lesz a hálózati mérő, az inverter a forrás, a többi fogyasztó', () => {
    const result = buildEnergyMonitorConfig(
      devices,
      options,
      'Europe/Budapest',
      now,
    );
    const config = parse(result.yaml);
    expect(result.gridId).toBe('fr');
    expect(config.mqtt).toEqual({
      url: 'mqtt://mosquitto:1883',
      clientId: 'energy-monitor',
    });
    expect(config.energy).toEqual({
      enabled: true,
      timeZone: 'Europe/Budapest',
    });
    expect(config.grid).toEqual({
      id: 'symo-gen24-smart-meter',
      name: 'Symo GEN24 – Smart Meter',
      type: 'fronius-meter',
      phases: 3,
      host: 'http://simulator:3000/api/fronius/gen24-hazi',
      deviceId: 0,
      pollIntervalMs: 2000,
      timeoutMs: 1500,
    });
    expect(config.sources).toEqual([
      {
        id: 'symo-gen24',
        name: 'Symo GEN24',
        type: 'fronius-gen24',
        phases: 3,
        host: 'http://simulator:3000/api/fronius/gen24-hazi',
        deviceId: 1,
        pollIntervalMs: 2000,
        timeoutMs: 1500,
        phaseWeightsIntervalMs: 20000,
      },
    ]);
    expect(config.consumers).toEqual([
      {
        id: 'nappali-kimenet-1',
        name: 'Nappali – Kimenet 1',
        type: 'shelly-gen2',
        phases: 1,
        phase: 'L1',
        topicPrefix: 'shelly2pmg3-a8032abe54dd',
        component: 'switch:0',
      },
      expect.objectContaining({
        id: 'nappali-kimenet-2',
        component: 'switch:1',
      }),
      {
        id: 'hoszivattyu',
        name: 'Hőszivattyú',
        type: 'shelly-3em-gen3',
        phases: 3,
        topicPrefix: 'shelly3em63g3-a0b1c2d3e4f6',
        profile: 'triphase',
      },
      {
        id: 'mosogep',
        name: 'Mosógép',
        type: 'tasmota',
        phases: 1,
        phase: 'L1',
        topic: 'tasmota_E5F6',
        fullTopic: '%prefix%/%topic%/',
      },
    ]);
    expect(
      result.warnings.some((w) => w.startsWith('Mosógép: le van kapcsolva')),
    ).toBe(true);
    expect(result.gridCandidates.map((c) => c.id)).toEqual(['em', 'tas', 'fr']);
  });

  it('választható hálózati mérő, fázis-hozzárendelés és szigetüzem', () => {
    const withEm = parse(
      buildEnergyMonitorConfig(
        devices,
        { ...options, gridId: 'em', phases: { 'sw:1': 'L3' } },
        'UTC',
        now,
      ).yaml,
    );
    expect(withEm.grid).toMatchObject({
      type: 'shelly-3em-gen3',
      id: 'hoszivattyu',
    });
    expect(
      withEm.consumers.find((c: any) => c.component === 'switch:1').phase,
    ).toBe('L3');
    expect(
      withEm.consumers.some((c: any) => c.type === 'shelly-3em-gen3'),
    ).toBe(false);

    const island = buildEnergyMonitorConfig(
      devices,
      { ...options, gridId: null },
      'UTC',
      now,
    );
    expect(parse(island.yaml).grid).toBeNull();
    expect(island.warnings.some((w) => w.includes('szigetüzem'))).toBe(true);
  });

  it('alapból az eszköznél elmentett fázist használja, a felületi választás felülírja', () => {
    const phased = devices.map((d) =>
      d.id === 'sw' ? { ...d, phase: 'L3' as const } : d,
    );
    const config = parse(
      buildEnergyMonitorConfig(phased, options, 'UTC', now).yaml,
    );
    const sw = config.consumers.filter((c: any) => c.type === 'shelly-gen2');
    expect(sw.map((c: any) => c.phase)).toEqual(['L3', 'L3']);
    const overridden = parse(
      buildEnergyMonitorConfig(
        phased,
        { ...options, phases: { 'sw:0': 'L1' } },
        'UTC',
        now,
      ).yaml,
    );
    expect(
      overridden.consumers
        .filter((c: any) => c.type === 'shelly-gen2')
        .map((c: any) => c.phase),
    ).toEqual(['L1', 'L3']);
  });

  it('a kiválasztott eszközökre szűr, és felhasználónévnél jelzi a jelszó helyét', () => {
    const result = buildEnergyMonitorConfig(
      devices,
      {
        ...options,
        ids: ['sw'],
        mqtt: { url: 'mqtt://mosquitto:1883', username: 'iot' },
      },
      'UTC',
      now,
    );
    const config = parse(result.yaml);
    expect(config.mqtt.username).toBe('iot');
    expect(result.yaml).toContain('MQTT_PASSWORD');
    expect(config.consumers).toHaveLength(2);
    expect(config.sources).toEqual([]);
    expect(result.meters.map((m) => m.key)).toEqual(['sw:0', 'sw:1']);
  });
});
