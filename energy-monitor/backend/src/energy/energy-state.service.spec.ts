import { parseEnergyConfig } from '../config/energy-config.js';
import { EnergyState, remapPhases } from './energy-state.service.js';

describe('fázisátrendezés (phaseMap)', () => {
  it('a mérő i. fázisa a ház phaseMap[i] fázisára kerül', () => {
    expect(remapPhases([100, 200, 300], ['L2', 'L3', 'L1'])).toEqual([
      300, 100, 200,
    ]);
  });

  it('az EnergyState a konfigurált mérőnél átrendez, a többinél nem', () => {
    const config = parseEnergyConfig({
      grid: {
        id: 'main',
        type: 'fronius-meter',
        host: 'http://h',
        phaseMap: ['L3', 'L1', 'L2'],
      },
      sources: [{ id: 'inv', type: 'fronius-gen24', host: 'http://h' }],
    });
    const state = new EnergyState(config);
    state.update('main', { power: [1, 2, 3], at: 0 });
    state.update('inv', { power: [1, 2, 3], at: 0 });
    expect(state.reading('main')?.power).toEqual([2, 3, 1]);
    expect(state.reading('inv')?.power).toEqual([1, 2, 3]);
  });
});
