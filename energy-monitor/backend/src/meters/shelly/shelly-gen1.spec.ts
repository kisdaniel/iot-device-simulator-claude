import {
  parseEnergyConfig,
  type ShellyGen1MeterConfig,
} from '../../config/energy-config.js';
import { EnergyState } from '../../energy/energy-state.service.js';
import { MqttMetersService } from '../mqtt-meters.service.js';
import { ShellyGen1DeviceState } from './shelly-gen1.js';

const gen1 = (meter: Record<string, unknown>) =>
  parseEnergyConfig({
    grid: { id: 'main', type: 'fronius-meter', host: 'http://h' },
    consumers: [
      {
        id: 'p1',
        type: 'shelly-gen1',
        topicPrefix: 'shellies/shelly-power-1',
        ...meter,
      },
    ],
  });

describe('ShellyGen1DeviceState', () => {
  it('relé: <előtag>/relay/<n>/power a beállított fázisra', () => {
    const device = new ShellyGen1DeviceState(
      gen1({ phase: 'L2', channel: 1 }).consumers[0] as ShellyGen1MeterConfig,
    );
    expect([...device.topics.keys()]).toEqual([
      'shellies/shelly-power-1/relay/1/power',
    ]);
    expect(device.apply('shellies/shelly-power-1/relay/1/power', '34.54')).toBe(
      true,
    );
    expect(device.power()).toEqual([0, 34.54, 0]);
    expect(device.apply('shellies/shelly-power-1/relay/1/power', 'on')).toBe(
      false,
    );
  });

  it('háromfázisú emeter (Shelly 3EM): emeter/0..2 = L1..L3, csak mindhárom után', () => {
    const device = new ShellyGen1DeviceState(
      gen1({ phases: 3, meter: 'emeter', invert: true })
        .consumers[0] as ShellyGen1MeterConfig,
    );
    device.apply('shellies/shelly-power-1/emeter/0/power', '100');
    device.apply('shellies/shelly-power-1/emeter/1/power', '-20.5');
    expect(device.power()).toBeNull();
    device.apply('shellies/shelly-power-1/emeter/2/power', '0');
    expect(device.power()).toEqual([-100, 20.5, -0]);
  });
});

describe('shelly-gen1 konfiguráció', () => {
  it('alapértékek: relay, 0. csatorna, egyfázisú, 90 s elavulás', () => {
    expect(gen1({}).consumers[0]).toMatchObject({
      meter: 'relay',
      channel: 0,
      phases: 1,
      phase: 'L1',
      staleAfterMs: 90_000,
    });
  });

  it('háromfázisú relé hibás', () => {
    expect(() => gen1({ phases: 3 })).toThrow(/csak emeterrel/);
  });
});

describe('MqttMetersService – Gen1 üzenetek', () => {
  it('a valódi Shelly Gen1 üzenetsorból a teljesítményt olvassa, a többit kihagyja', () => {
    const config = gen1({ phase: 'L3' });
    const state = new EnergyState(config);
    const service = new MqttMetersService(config, state);
    const messages: [string, string][] = [
      ['shellies/shelly-power-1/relay/0/power', '34.54'],
      ['shellies/shelly-power-1/relay/0/energy', '70860'],
      ['shellies/shelly-power-1/relay/0', 'on'],
      ['shellies/shelly-power-1/temperature', '27.32'],
      ['shellies/shelly-power-1/relay/0/power', '63.84'],
    ];
    messages.forEach(([topic, payload], i) =>
      service.onMessage(topic, payload, 1000 + i),
    );
    expect(state.reading('p1')).toEqual({ power: [0, 0, 63.84], at: 1004 });
  });
});
