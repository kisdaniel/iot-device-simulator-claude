import type { Device } from '@iot-sim/shared';
import { defaultChannel } from '../../channel.js';
import { emComponents, emDataStatus, emStatus } from './shelly-em.js';

const now = new Date('2026-12-01T10:00:00Z');

function meter(profile: 'triphase' | 'monophase'): Device {
  return {
    id: 'm',
    name: 'Főmérő',
    type: 'shelly-3em-63',
    enabled: true,
    shelly: {
      generation: 3,
      deviceId: 'shelly3em63g3-a0b1c2d3e4f5',
      topicPrefix: null,
      rpcNtf: true,
      statusNtf: true,
      enableControl: true,
      addon: { enabled: false, sensorCount: 0 },
      emProfile: profile,
    },
    switches: [],
    sensors: [],
    channels: [
      { ...defaultChannel(0, now), power: 792.7, energyImportWh: 1000 },
      { ...defaultChannel(1, now), power: 387.3 },
      { ...defaultChannel(2, now), power: -54.7, energyExportWh: 20 },
    ],
  };
}

describe('Shelly 3EM-63 komponensek', () => {
  it('em:0 fázisonként és összesítve', () => {
    const status = emStatus(meter('triphase'), now);
    expect(status).toMatchObject({
      id: 0,
      a_act_power: 792.7,
      b_act_power: 387.3,
      c_act_power: -54.7,
      c_pf: -1,
      total_act_power: 1125.3,
      a_voltage: 230,
    });
    expect(status.a_current).toBeCloseTo(3.447, 3);
  });

  it('emdata:0 a vételezett és a visszatáplált energiával', () => {
    expect(emDataStatus(meter('triphase'), now)).toEqual({
      id: 0,
      a_total_act_energy: 1000,
      a_total_act_ret_energy: 0,
      b_total_act_energy: 0,
      b_total_act_ret_energy: 0,
      c_total_act_energy: 0,
      c_total_act_ret_energy: 20,
      total_act: 1000,
      total_act_ret: 20,
    });
  });

  it('a profil dönti el a komponenseket', () => {
    expect(Object.keys(emComponents(meter('triphase'), now))).toEqual([
      'em:0',
      'emdata:0',
    ]);
    const mono = emComponents(meter('monophase'), now);
    expect(Object.keys(mono)).toEqual([
      'em1:0',
      'em1:1',
      'em1:2',
      'em1data:0',
      'em1data:1',
      'em1data:2',
    ]);
    expect(mono['em1:2']).toMatchObject({ id: 2, act_power: -54.7 });
    expect(mono['em1data:0']).toEqual({
      id: 0,
      total_act_energy: 1000,
      total_act_ret_energy: 0,
    });
  });
});
