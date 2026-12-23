import type {
  EnergyNode,
  EnergySnapshot,
  EnergySummary,
  PhaseValues,
} from '@energy-monitor/shared';
import {
  buildLayout,
  busSegmentFlows,
  energySnapshot,
  flowDuration,
  formatEnergy,
  formatPower,
  gridFlowTotals,
} from './schematic-layout';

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
    power,
    total: power[0] + power[1] + power[2],
    online: true,
    updatedAt: null,
    ...extra,
  };
}

const snapshot: EnergySnapshot = {
  ts: '2026-12-23T08:00:00Z',
  mqttConnected: true,
  grid: node('main', 'grid', [-300, 100, 0]),
  sources: [
    node('inv', 'source', [500, 500, 500], { inverter: { pv: 2000, battery: -400, soc: 60 } }),
  ],
  consumers: [node('boiler', 'consumer', [800, 0, 0], { phases: 1, phase: 'L1' })],
  rest: node('rest', 'rest', [0, 600, 500]),
  house: { power: [200, 600, 500], total: 1300 },
};

describe('formatPower', () => {
  it('W alatt egész wattban, felette kW két tizedessel, magyar tizedesvesszővel', () => {
    expect(formatPower(523.4)).toBe('523 W');
    expect(formatPower(2345)).toBe('2,35 kW');
    expect(formatPower(-80)).toBe('−80 W');
    expect(formatPower(80, true)).toBe('+80 W');
  });
});

describe('flowDuration', () => {
  it('elhanyagolható teljesítménynél nincs animáció, nagyobbnál gyorsabb', () => {
    expect(flowDuration(2)).toBeNull();
    expect(flowDuration(-3000)!).toBeLessThan(flowDuration(100)!);
  });
});

describe('busSegmentFlows', () => {
  it('a sínszakaszokon a hálózat és a betáplálások összege folyik', () => {
    const segments = busSegmentFlows(
      [-300, 0, 0],
      [
        { x: 600, inject: [-800, 0, 0] },
        { x: 400, inject: [500, 0, 0] },
      ],
    );
    expect(segments.map((s) => s.flow[0])).toEqual([-300, 200]);
  });
});

describe('buildLayout', () => {
  it('egyfázisú nézetben elemenként egy vezeték, összegzett értékkel', () => {
    const layout = buildLayout(snapshot, 1);
    expect(layout.boxes.map((b) => b.kind)).toEqual([
      'grid',
      'meter',
      'pv',
      'inverter',
      'battery',
      'consumer',
      'rest',
    ]);
    expect(layout.wires.filter((w) => w.id.startsWith('inv-ac')).map((w) => w.power)).toEqual([
      1500,
    ]);
    expect(layout.wires.find((w) => w.id === 'inv-battery-dc')?.power).toBe(-400);
    expect(layout.boxes.find((b) => b.kind === 'battery')?.lines).toEqual(['töltés', '60 %']);
  });

  it('háromfázisú nézetben a háromfázisú elemnek három, az egyfázisúnak a saját fázisán egy vezetéke van', () => {
    const layout = buildLayout(snapshot, 3);
    expect(layout.wires.filter((w) => w.id.startsWith('inv-ac')).map((w) => w.power)).toEqual([
      500, 500, 500,
    ]);
    expect(layout.wires.filter((w) => w.id.startsWith('boiler-drop')).map((w) => w.id)).toEqual([
      'boiler-drop-0',
    ]);
    expect(layout.busLabels.map((l) => l.text)).toEqual(['L1', 'L2', 'L3']);
  });

  it('az elérhetetlen mérő dobozát offline jelöli', () => {
    const offline = { ...snapshot, consumers: [{ ...snapshot.consumers[0], online: false }] };
    expect(buildLayout(offline, 1).boxes.find((b) => b.id === 'boiler')?.online).toBe(false);
  });
});

describe('főmérő: vételezés és betáplálás külön', () => {
  it('a vételező és a betápláló fázisokat külön összegzi', () => {
    expect(gridFlowTotals([-300, 100, 50])).toEqual({ import: 150, export: 300 });
    expect(gridFlowTotals([10, 20, 30])).toEqual({ import: 60, export: 0 });
  });

  it('a főmérő dobozában nyíllal jelöli az irányokat, csak a meglévőket', () => {
    const meter = buildLayout(snapshot, 1).boxes.find((b) => b.kind === 'meter')!;
    expect(meter.flows).toEqual([
      {
        direction: 'import',
        icon: 'bi-arrow-right',
        color: expect.any(String),
        text: 'Vételezés 100 W',
      },
      {
        direction: 'export',
        icon: 'bi-arrow-left',
        color: expect.any(String),
        text: 'Betáplálás 300 W',
      },
    ]);
    const onlyImport = {
      ...snapshot,
      grid: { ...snapshot.grid, power: [10, 20, 30] as PhaseValues },
    };
    expect(
      buildLayout(onlyImport, 3)
        .boxes.find((b) => b.kind === 'meter')!
        .flows.map((f) => f.direction),
    ).toEqual(['import']);
  });
});

describe('összesítő nézet (energia)', () => {
  const t = (pos: PhaseValues, neg: PhaseValues, posSum: number, negSum: number) => ({
    pos,
    neg,
    posSum,
    negSum,
  });
  const summary: EnergySummary = {
    period: 'day',
    from: '2026-12-22T23:00:00Z',
    to: '2026-12-23T12:00:00Z',
    timeZone: 'Europe/Budapest',
    nodes: {
      // Fázisonként: L1-en 3 kWh vételezés, L3-on 2 kWh betáplálás; mérleg szerint 2,5 / 1,5 kWh.
      main: t([3000, 0, 0], [0, 0, 2000], 2500, 1500),
      inv: t([4000, 4000, 4000], [0, 0, 0], 12000, 0),
      'inv-pv': t([0, 0, 0], [0, 0, 0], 13000, 0),
      'inv-battery': t([0, 0, 0], [0, 0, 0], 800, 1200),
      boiler: t([5000, 0, 0], [0, 0, 0], 5000, 0),
      house: t([7000, 4000, 2000], [0, 0, 0], 13000, 0),
      rest: t([2000, 4000, 2000], [0, 0, 0], 8000, 0),
    },
  };

  it('formatEnergy: Wh, kWh, MWh magyar formában', () => {
    expect(formatEnergy(523.4)).toBe('523 Wh');
    expect(formatEnergy(12345)).toBe('12,35 kWh');
    expect(formatEnergy(1_234_000)).toBe('1,23 MWh');
  });

  it('a pillanatképpel azonos szerkezetű nézetet ad nettó energiával', () => {
    const view = energySnapshot(snapshot, summary);
    expect(view.grid.power).toEqual([3000, 0, -2000]);
    expect(view.grid.total).toBe(1000);
    expect(view.sources[0].inverter).toEqual({ pv: 13000, battery: -400, soc: null });
    expect(view.house.total).toBe(13000);
  });

  it('a főmérő energiamérleg nézetben a mérleg, 3 fázis nézetben a fázisok szerinti összeget mutatja', () => {
    const meter = (mode: 1 | 3) =>
      buildLayout(snapshot, mode, summary).boxes.find((b) => b.kind === 'meter')!;
    expect(meter(1).flows.map((f) => f.text)).toEqual([
      'Vételezés 2,50 kWh',
      'Betáplálás 1,50 kWh',
    ]);
    expect(meter(3).flows.map((f) => f.text)).toEqual([
      'Vételezés 3,00 kWh',
      'Betáplálás 2,00 kWh',
    ]);
    expect(meter(1).value).toBe('+1,00 kWh');
  });

  it('az akkunál a kisütés és a töltés külön látszik, a feliratok kWh-ban', () => {
    const layout = buildLayout(snapshot, 1, summary);
    expect(layout.boxes.find((b) => b.kind === 'battery')!.lines).toEqual([
      'kisütés 800 Wh',
      'töltés 1,20 kWh',
    ]);
    expect(layout.wires.find((w) => w.id === 'boiler-drop-0')!.label).toBe('5,00 kWh');
  });
});
