import type {
  EnergyNode,
  EnergySnapshot,
  PhaseValues,
} from '@energy-monitor/shared';
import { EnergyAccumulator, HOUR_MS } from './accumulator.js';

function node(
  id: string,
  kind: EnergyNode['kind'],
  power: PhaseValues,
  extra: Partial<EnergyNode> = {},
): EnergyNode {
  return {
    id,
    name: id,
    kind,
    meterType: null,
    phases: 3,
    phase: null,
    icon: null,
    power,
    total: power[0] + power[1] + power[2],
    online: true,
    updatedAt: null,
    ...extra,
  };
}

function snapshot(
  grid: PhaseValues,
  overrides: Partial<EnergySnapshot> = {},
): EnergySnapshot {
  return {
    ts: '',
    mqttConnected: true,
    grid: node('main', 'grid', grid),
    sources: [
      node('inv', 'source', [1000, 1000, 1000], {
        inverter: { pv: 3600, battery: -400, soc: 50 },
      }),
    ],
    consumers: [
      node('boiler', 'consumer', [1800, 0, 0], { phases: 1, phase: 'L1' }),
    ],
    rest: node('rest', 'rest', [0, 500, 400]),
    house: { power: [600, 1300, 900], total: 2800 },
    ...overrides,
  };
}

const T0 = Date.parse('2026-12-23T12:00:00Z');

describe('EnergyAccumulator', () => {
  it('a teljesítményt az eltelt idővel szorozza, fázisonként és mérleg szerint irányonként', () => {
    const acc = new EnergyAccumulator(10_000);
    const snap = snapshot([-400, 300, -100]); // nettó −200 W
    acc.sample(snap, T0 - 1000);
    for (let s = 0; s < 3600; s++) acc.sample(snap, T0 + s * 1000); // 1 óra, végig a T0 órában
    const hour = acc.pending().get(T0)!;
    const grid = hour.get('main')!;
    expect(grid.pos.map(Math.round)).toEqual([0, 300, 0]);
    expect(grid.neg.map(Math.round)).toEqual([400, 0, 100]);
    expect(Math.round(grid.posSum)).toBe(0);
    expect(Math.round(grid.negSum)).toBe(200);
    expect(Math.round(hour.get('boiler')!.posSum)).toBe(1800);
    expect(Math.round(hour.get('inv-pv')!.posSum)).toBe(3600);
    expect(Math.round(hour.get('inv-battery')!.negSum)).toBe(400);
    expect(Math.round(hour.get('house')!.posSum)).toBe(2800);
    expect(Math.round(hour.get('rest')!.pos[1])).toBe(500);
  });

  it('a túl hosszú kihagyást nem integrálja, az elérhetetlen mérőt kihagyja', () => {
    const acc = new EnergyAccumulator(10_000);
    const offlineSource = snapshot([100, 0, 0], {
      sources: [node('inv', 'source', [0, 0, 0], { online: false })],
    });
    acc.sample(offlineSource, T0);
    acc.sample(offlineSource, T0 + 60_000); // 60 s kihagyás → nem számít
    acc.sample(offlineSource, T0 + 61_000);
    const hour = acc.pending().get(T0)!;
    expect(hour.get('main')!.posSum).toBeCloseTo(100 / 3600, 6);
    expect(hour.has('inv')).toBe(false);
    expect(hour.has('house')).toBe(false); // forrás nélkül a mérleg nem teljes
  });

  it('óránként külön gyűjt; drain után üres, restore visszateszi', () => {
    const acc = new EnergyAccumulator(10_000);
    const snap = snapshot([3600, 0, 0]);
    acc.sample(snap, T0 + HOUR_MS - 1000);
    acc.sample(snap, T0 + HOUR_MS); // a következő órába esik
    expect([...acc.pending().keys()]).toEqual([T0 + HOUR_MS]);
    const drained = acc.drain();
    expect(acc.pending().size).toBe(0);
    acc.restore(drained);
    expect(
      acc
        .pending()
        .get(T0 + HOUR_MS)!
        .get('main')!.pos[0],
    ).toBeCloseTo(1, 6);
  });

  it('szigetüzem: grid nélkül is számolja a házat és a nem mért részt', () => {
    const acc = new EnergyAccumulator(10_000);
    const snap = snapshot([0, 0, 0], { grid: null });
    for (let t = 0; t <= 360; t++) acc.sample(snap, T0 + t * 1000); // 6 perc, másodpercenként
    const hour = acc.pending().get(T0)!;
    expect(hour.has('main')).toBe(false);
    expect(hour.get('house')!.posSum).toBeCloseTo(280, 6);
  });
});
