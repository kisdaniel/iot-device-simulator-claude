import { EnergyAccumulator, HOUR_MS } from './accumulator.js';
import { EnergyStore } from './energy-store.js';

describe('EnergyStore (SQLite)', () => {
  it('az ismételt írás hozzáad, a lekérdezés órák szerint szűr és összegez', () => {
    const store = new EnergyStore(':memory:');
    const h0 = Date.parse('2026-12-23T10:00:00Z');
    const totals = (pos: number) => ({
      pos: [pos, 0, 0] as [number, number, number],
      neg: [0, 0, 2] as [number, number, number],
      posSum: pos,
      negSum: 2,
    });
    store.add(new Map([[h0, new Map([['main', totals(100)]])]]));
    store.add(new Map([[h0, new Map([['main', totals(50)]])]]));
    store.add(new Map([[h0 + HOUR_MS, new Map([['main', totals(10)]])]]));

    expect(store.sum(h0, h0 + HOUR_MS).get('main')).toEqual({
      pos: [150, 0, 0],
      neg: [0, 0, 4],
      posSum: 150,
      negSum: 4,
    });
    expect(store.sum(h0, h0 + 2 * HOUR_MS).get('main')?.posSum).toBe(160);
    expect(store.sum(h0 + 2 * HOUR_MS, h0 + 3 * HOUR_MS).size).toBe(0);
    store.close();
  });

  it('a gyűjtő kimenetét közvetlenül el tudja tárolni', () => {
    const store = new EnergyStore(':memory:');
    const acc = new EnergyAccumulator(10_000);
    expect(() => store.add(acc.drain())).not.toThrow();
    store.close();
  });
});
