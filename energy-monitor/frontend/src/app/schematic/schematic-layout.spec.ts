import {
  type EnergyNode,
  type EnergySnapshot,
  type EnergySummary,
  ICON_PRESETS,
  type PhaseValues,
} from '@energy-monitor/shared';
import { resolveIcon } from './icons';
import { buildMobileLayout } from './mobile-layout';
import {
  buildLayout,
  busSegmentFlows,
  consumerRows,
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
    icon: null,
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
  it('minden szakaszon a tőle jobbra lévő csatlakozások együttes igénye folyik', () => {
    // 500 W forrás a 400-as, 800 W fogyasztó a 600-as ponton: balról 300 W kell, középen 800 W jobbra.
    const segments = busSegmentFlows(350, [
      { x: 600, inject: [-800, 0, 0] },
      { x: 400, inject: [500, 0, 0] },
    ]);
    expect(segments.map((s) => [s.from, s.to, s.flow[0]])).toEqual([
      [350, 400, 300],
      [400, 600, 800],
    ]);
  });
});

describe('fogyasztók több sorban', () => {
  const many: EnergySnapshot = {
    ...snapshot,
    consumers: Array.from({ length: 8 }, (_, i) =>
      node(`c${i}`, 'consumer', [100, 0, 0], { phases: 1, phase: 'L1' }),
    ),
  };

  it('consumerRows: a szélességhez igazítva, egyenletesen oszt sorokra', () => {
    expect(consumerRows(9, Number.POSITIVE_INFINITY)).toEqual({ rows: 1, perRow: 9 });
    // 1100 px: (1100 − 400 − 40) / 160 = 4 hely → 9 elem 3 sorban, soronként 3.
    expect(consumerRows(9, 1100)).toEqual({ rows: 3, perRow: 3 });
    expect(consumerRows(3, 300)).toEqual({ rows: 2, perRow: 2 }); // legalább 2 egy sorban
  });

  it('keskeny helyen több sorba tör, gerinccel köti össze, és lefelé a lenti sorok igénye folyik', () => {
    const layout = buildLayout(many, 1, null, 1100); // 9 elem (8 fogyasztó + egyéb) → 3 × 3
    const rows = new Set(
      layout.boxes.filter((b) => b.kind === 'consumer' || b.kind === 'rest').map((b) => b.y),
    );
    expect(rows.size).toBe(3);
    const trunk = layout.wires.filter((w) => w.id.startsWith('trunk-'));
    expect(trunk.map((w) => w.id)).toEqual(['trunk-1-0', 'trunk-2-0']);
    // Az egyéb (rest) a 3. sorban van, 1100 W: 2. sor 300 W + 3. sor 200 W + 1100 W.
    expect(trunk.map((w) => w.power)).toEqual([1600, 1300]);
    expect(layout.width).toBeLessThanOrEqual(1100);
  });

  it('háromfázisú nézetben a gerinc is három vonal, sávonként külön x helyen', () => {
    const layout = buildLayout(many, 3, null, 1100);
    const trunk = layout.wires.filter((w) => w.id.startsWith('trunk-1-'));
    expect(trunk.map((w) => w.d.split(' ')[0])).toEqual(['M350', 'M364', 'M378']);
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
      grid: { ...snapshot.grid!, power: [10, 20, 30] as PhaseValues },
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
    expect(view.grid!.power).toEqual([3000, 0, -2000]);
    expect(view.grid!.total).toBe(1000);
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

describe('ikonok', () => {
  it('a konfigurált ikon kerül a dobozra, enélkül az alapértelmezett', () => {
    const withIcon = {
      ...snapshot,
      consumers: [{ ...snapshot.consumers[0], icon: 'mosogep' }],
    };
    const boxes = buildLayout(withIcon, 1).boxes;
    expect(boxes.find((b) => b.id === 'boiler')?.icon).toBe('mosogep');
    expect(boxes.find((b) => b.kind === 'rest')?.icon).toBe('bi-question-circle');
    expect(boxes.find((b) => b.kind === 'inverter')?.icon).toBe('bi-cpu');
  });

  it('resolveIcon: saját rajz, beépített karakter, és minden beépített név feloldható', () => {
    expect(resolveIcon('mosogep').kind).toBe('svg');
    expect(resolveIcon('lampa')).toEqual({ kind: 'glyph', char: '\uF46B' });
    for (const name of ICON_PRESETS) {
      const icon = resolveIcon(name);
      expect(icon.kind === 'svg' ? icon.paths.length : icon.char.length).toBeGreaterThan(0);
    }
  });
});

describe('szigetüzem (nincs hálózati mérő)', () => {
  const island: EnergySnapshot = { ...snapshot, grid: null };

  it('a hálózat és a főmérő helyén jelzőmező, a sín a forrásokról táplálkozik', () => {
    const layout = buildLayout(island, 1);
    expect(layout.boxes.map((b) => b.kind)).not.toContain('meter');
    expect(layout.boxes[0]).toMatchObject({ kind: 'island', title: 'Szigetüzem' });
    expect(layout.wires.some((w) => w.id.startsWith('grid-'))).toBe(false);
    expect(layout.wires.find((w) => w.id === 'bus-0-0-0')).toBeDefined();
  });

  it('mobilon is a jelzőmezővel kezdődik', () => {
    const layout = buildMobileLayout(island, 3, null, 390);
    expect(layout.boxes[0].kind).toBe('island');
    expect(layout.boxes[1].kind).toBe('inverter');
  });
});
