import {
  defaultChannel,
  channelEnergyAt,
  commitChannel,
  readChannel,
} from './channel.js';

describe('energiamérő-csatorna', () => {
  const t0 = new Date('2026-12-01T10:00:00Z');
  const oneHour = new Date(t0.getTime() + 3_600_000);

  it('vételezéskor a vételezett, visszatápláláskor a visszatáplált számláló nő', () => {
    const state = { ...defaultChannel(0, t0), power: 1200 };
    expect(channelEnergyAt(state, oneHour)).toEqual({
      energyImport: 1200,
      energyExport: 0,
    });
    commitChannel(state, oneHour);
    state.power = -600;
    const later = new Date(oneHour.getTime() + 1_800_000);
    expect(channelEnergyAt(state, later)).toEqual({
      energyImport: 1200,
      energyExport: 300,
    });
  });

  it('az áram |P| / (U · cos φ), visszatáplálásnál a pf negatív', () => {
    const state = {
      ...defaultChannel(1, t0),
      power: -920,
      voltage: 230,
      powerFactor: 0.8,
    };
    const r = readChannel(state, t0);
    expect(r.current).toBeCloseTo(5);
    expect(r.apparentPower).toBeCloseTo(1150);
    expect(r.powerFactor).toBe(-0.8);
  });

  it('a kézzel megadott áram felülírja a számoltat', () => {
    const state = { ...defaultChannel(0, t0), power: 100, currentOverride: 2 };
    expect(readChannel(state, t0).current).toBe(2);
  });
});
