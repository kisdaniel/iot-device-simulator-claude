import { parseEnergyConfig } from '../config/energy-config.js';
import type { MeterReading } from '../meters/meter-reading.js';
import { buildSnapshot } from './balance.js';

const config = parseEnergyConfig({
  staleAfterMs: 10_000,
  grid: { id: 'main', type: 'fronius-meter', host: 'http://h' },
  sources: [{ id: 'inv', type: 'fronius-gen24', host: 'http://h' }],
  consumers: [
    { id: 'boiler', type: 'shelly-gen2', phase: 'L1', topicPrefix: 'a' },
    {
      id: 'tv',
      type: 'shelly-gen2',
      phase: 'L2',
      topicPrefix: 'b',
      icon: 'tv',
    },
  ],
});
const NOW = 1_000_000;

describe('buildSnapshot', () => {
  it('fázisonként számolja a ház fogyasztását és a nem mért részt', () => {
    const readings = new Map<string, MeterReading>([
      ['main', { power: [-500, 100, 200], at: NOW }],
      [
        'inv',
        {
          power: [1000, 1000, 1000],
          at: NOW,
          inverter: { pv: 3200, battery: null, soc: null },
        },
      ],
      ['boiler', { power: [400, 0, 0], at: NOW }],
      ['tv', { power: [0, 150, 0], at: NOW - 5000 }],
    ]);
    const snap = buildSnapshot(config, readings, NOW, true);
    expect(snap.house).toEqual({ power: [500, 1100, 1200], total: 2800 });
    expect(snap.rest.power).toEqual([100, 950, 1200]);
    expect(snap.grid!.total).toBe(-200);
    expect(snap.sources[0].inverter?.pv).toBe(3200);
    expect(snap.consumers.every((c) => c.online)).toBe(true);
    expect(snap.consumers.map((c) => c.icon)).toEqual([null, 'tv']);
    expect(snap.rest.icon).toBeNull();
  });

  it('a negatív nem mért részt fázisonként 0-ra vágja', () => {
    const readings = new Map<string, MeterReading>([
      ['main', { power: [300, 100, 0], at: NOW }],
      ['boiler', { power: [350, 0, 0], at: NOW }],
    ]);
    expect(buildSnapshot(config, readings, NOW, true).rest.power).toEqual([
      0, 100, 0,
    ]);
  });

  it('az elavult mérő elérhetetlen és 0 W-tal számít', () => {
    const readings = new Map<string, MeterReading>([
      ['main', { power: [100, 100, 100], at: NOW }],
      ['boiler', { power: [400, 0, 0], at: NOW - 20_000 }],
    ]);
    const snap = buildSnapshot(config, readings, NOW, false);
    expect(snap.consumers[0]).toMatchObject({ online: false, total: 0 });
    expect(snap.consumers[1]).toMatchObject({ online: false, updatedAt: null });
    expect(snap.sources[0].online).toBe(false);
    expect(snap.rest.power).toEqual([100, 100, 100]);
  });
  it('mérőnkénti staleAfterMs felülírja a globálisat (Gen1 alapból 90 s)', () => {
    const cfg = parseEnergyConfig({
      staleAfterMs: 30_000,
      grid: { id: 'main', type: 'fronius-meter', host: 'http://h' },
      consumers: [{ id: 'g1', type: 'shelly-gen1', topicPrefix: 'shellies/x' }],
    });
    const readings = new Map<string, MeterReading>([
      ['g1', { power: [50, 0, 0], at: NOW - 60_000 }],
    ]);
    expect(buildSnapshot(cfg, readings, NOW, true).consumers[0]).toMatchObject({
      online: true,
      total: 50,
    });
  });

  it('szigetüzem: grid nélkül a ház fogyasztása az inverter kimenete', () => {
    const island = parseEnergyConfig({
      sources: [{ id: 'inv', type: 'fronius-gen24', host: 'http://h' }],
      consumers: [
        { id: 'boiler', type: 'shelly-gen2', phase: 'L1', topicPrefix: 'a' },
      ],
    });
    expect(island.grid).toBeNull();
    const readings = new Map<string, MeterReading>([
      ['inv', { power: [1000, 500, 500], at: NOW }],
      ['boiler', { power: [800, 0, 0], at: NOW }],
    ]);
    const snap = buildSnapshot(island, readings, NOW, true);
    expect(snap.grid).toBeNull();
    expect(snap.house).toEqual({ power: [1000, 500, 500], total: 2000 });
    expect(snap.rest.power).toEqual([200, 500, 500]);
  });
});
