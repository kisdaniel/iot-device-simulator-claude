import {
  parseEnergyConfig,
  type TasmotaMeterConfig,
} from '../../config/energy-config.js';
import { EnergyState } from '../../energy/energy-state.service.js';
import { MqttMetersService } from '../mqtt-meters.service.js';
import { tasmotaPhasePower, tasmotaTopic } from './tasmota.js';

const config = (meter: Record<string, unknown>) =>
  parseEnergyConfig({
    grid: { id: 'main', type: 'fronius-meter', host: 'http://h' },
    consumers: [
      { id: 't', type: 'tasmota', topic: 'tasmota_BE54DC', ...meter },
    ],
  });
const meter = (m: Record<string, unknown>) =>
  config(m).consumers[0] as TasmotaMeterConfig;

// Valódi Tasmota SENSOR üzenet (egyfázisú mérő, pl. Sonoff POW / Athom dugalj).
const SENSOR = {
  Time: '2026-12-23T18:30:00',
  ENERGY: {
    TotalStartTime: '2026-01-01T00:00:00',
    Total: 12.345,
    Yesterday: 0.9,
    Today: 0.42,
    Power: 45,
    ApparentPower: 52,
    ReactivePower: 26,
    Factor: 0.87,
    Voltage: 231,
    Current: 0.225,
  },
};

describe('Tasmota', () => {
  it('a FullTopic szerint épít topicot', () => {
    expect(tasmotaTopic(meter({}), 'tele', 'SENSOR')).toBe(
      'tele/tasmota_BE54DC/SENSOR',
    );
    expect(
      tasmotaTopic(
        meter({ fullTopic: 'home/%topic%/%prefix%/' }),
        'cmnd',
        'Status',
      ),
    ).toBe('home/tasmota_BE54DC/cmnd/Status');
  });

  it('egyfázisú: ENERGY.Power a beállított fázisra; a STATUS10 választ is érti', () => {
    expect(tasmotaPhasePower(meter({ phase: 'L2' }), SENSOR)).toEqual([
      0, 45, 0,
    ]);
    expect(tasmotaPhasePower(meter({}), { StatusSNS: SENSOR })).toEqual([
      45, 0, 0,
    ]);
    expect(
      tasmotaPhasePower(meter({}), { Time: 'x', DS18B20: { Temperature: 21 } }),
    ).toBeNull();
  });

  it('többcsatornás eszköz: a channel szerinti elem; háromfázisú: a tömb első három eleme', () => {
    const multi = { ENERGY: { Power: [10, 20, 30] } };
    expect(
      tasmotaPhasePower(meter({ channel: 1, phase: 'L3' }), multi),
    ).toEqual([0, 0, 20]);
    expect(
      tasmotaPhasePower(meter({ phases: 3, invert: true }), multi),
    ).toEqual([-10, -20, -30]);
    expect(tasmotaPhasePower(meter({ phases: 3 }), SENSOR)).toBeNull(); // nincs tömb
    expect(tasmotaPhasePower(meter({ channel: 1 }), SENSOR)).toBeNull(); // nincs 1. csatorna
  });

  it('az MQTT szolgáltatás a SENSOR és a STATUS10 topicról is olvas, phaseMap-pel', () => {
    const cfg = config({ phases: 3, phaseMap: ['L3', 'L1', 'L2'] });
    const state = new EnergyState(cfg);
    const service = new MqttMetersService(cfg, state);
    service.onMessage(
      'tele/tasmota_BE54DC/SENSOR',
      JSON.stringify({ ENERGY: { Power: [1, 2, 3] } }),
      100,
    );
    expect(state.reading('t')).toEqual({ power: [2, 3, 1], at: 100 });
    service.onMessage(
      'stat/tasmota_BE54DC/STATUS10',
      JSON.stringify({ StatusSNS: { ENERGY: { Power: [4, 5, 6] } } }),
      200,
    );
    expect(state.reading('t')).toEqual({ power: [5, 6, 4], at: 200 });
    service.onMessage(
      'tele/tasmota_BE54DC/STATE',
      JSON.stringify({ POWER: 'ON' }),
      300,
    );
    expect(state.reading('t')?.at).toBe(200);
  });
});
