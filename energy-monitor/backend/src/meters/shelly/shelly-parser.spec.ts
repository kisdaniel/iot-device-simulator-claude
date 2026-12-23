import type {
  Shelly3emMeterConfig,
  ShellyGen2MeterConfig,
} from '../../config/energy-config.js';
import { parseRpcNotification, ShellyDeviceState } from './shelly-parser.js';

const pm: ShellyGen2MeterConfig = {
  id: 'boiler',
  name: 'Bojler',
  type: 'shelly-gen2',
  phases: 1,
  phase: 'L2',
  invert: false,
  staleAfterMs: null,
  phaseMap: null,
  icon: null,
  topicPrefix: 'shelly1pmg3-x',
  component: 'switch:0',
};
const em3: Shelly3emMeterConfig = {
  id: 'hp',
  name: 'Hőszivattyú',
  type: 'shelly-3em-gen3',
  phases: 3,
  phase: null,
  invert: false,
  staleAfterMs: null,
  phaseMap: null,
  icon: null,
  topicPrefix: 'shelly3em63g3-x',
  profile: 'triphase',
};

describe('ShellyDeviceState', () => {
  it('switch:0 apower értéke a beállított fázisra kerül', () => {
    const state = new ShellyDeviceState(pm);
    expect(state.power()).toBeNull();
    expect(
      state.apply({
        'switch:0': { id: 0, output: true, apower: 1800.4, voltage: 230 },
      }),
    ).toBe(true);
    expect(state.power()).toEqual([0, 1800.4, 0]);
  });

  it('a részleges értesítést összefésüli, a nem figyelt komponenst kihagyja', () => {
    const state = new ShellyDeviceState(pm);
    state.apply({ 'switch:0': { apower: 100, voltage: 230 } });
    expect(state.apply({ 'switch:1': { apower: 5 } })).toBe(false);
    state.apply({ 'switch:0': { voltage: 231 } });
    expect(state.power()).toEqual([0, 100, 0]);
  });

  it('cover:0 (2PM redőnymódban) apower értékét olvassa', () => {
    const state = new ShellyDeviceState({ ...pm, component: 'cover:0' });
    // Valódi Cover.GetStatus szerkezet (Shelly Plus 2PM, redőnymód).
    state.apply({
      'cover:0': {
        id: 0,
        source: 'mqtt',
        state: 'opening',
        apower: 118.6,
        voltage: 236.1,
        current: 0.53,
        pf: 0.93,
        freq: 50,
        aenergy: { total: 1203.4 },
        current_pos: 42,
        target_pos: 100,
      },
    });
    expect(state.power()).toEqual([0, 118.6, 0]);
  });

  it('em1 komponensnél az act_power mezőt olvassa, invertálva', () => {
    const state = new ShellyDeviceState({
      ...pm,
      component: 'em1:1',
      invert: true,
      phase: 'L1',
    });
    state.apply({ 'em1:1': { act_power: 250 } });
    expect(state.power()).toEqual([-250, 0, 0]);
  });

  it('3EM-63T Gen3 háromfázisú profil: em:0 a/b/c_act_power', () => {
    const state = new ShellyDeviceState(em3);
    state.apply({
      'em:0': {
        a_act_power: 100,
        b_act_power: 200,
        c_act_power: -50,
        total_act_power: 250,
      },
    });
    expect(state.power()).toEqual([100, 200, -50]);
  });

  it('3EM-63T Gen3 monofázisú profil: em1:0..2 csak mindhárom után ad értéket', () => {
    const state = new ShellyDeviceState({ ...em3, profile: 'monophase' });
    state.apply({ 'em1:0': { act_power: 1 }, 'em1:1': { act_power: 2 } });
    expect(state.power()).toBeNull();
    state.apply({ 'em1:2': { act_power: 3 } });
    expect(state.power()).toEqual([1, 2, 3]);
  });
});

describe('parseRpcNotification', () => {
  it('NotifyStatus részleges, NotifyFullStatus teljes; a ts kimarad', () => {
    expect(
      parseRpcNotification({
        method: 'NotifyStatus',
        params: { ts: 1, 'switch:0': { apower: 3 } },
      }),
    ).toEqual({
      components: { 'switch:0': { apower: 3 } },
      full: false,
    });
    expect(
      parseRpcNotification({
        method: 'NotifyFullStatus',
        params: { 'em:0': {} },
      })?.full,
    ).toBe(true);
    expect(
      parseRpcNotification({ method: 'NotifyEvent', params: {} }),
    ).toBeNull();
  });
});
