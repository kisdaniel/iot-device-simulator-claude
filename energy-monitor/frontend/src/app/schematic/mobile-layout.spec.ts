import type { EnergyNode, EnergySnapshot, PhaseValues } from '@energy-monitor/shared';
import { buildMobileLayout, MOBILE_BREAKPOINT } from './mobile-layout';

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
  ts: '2026-12-24T00:00:00Z',
  mqttConnected: true,
  grid: node('main', 'grid', [-300, 100, 0]),
  sources: [
    node('inv', 'source', [500, 500, 500], { inverter: { pv: 2000, battery: -400, soc: 60 } }),
  ],
  consumers: [
    node('boiler', 'consumer', [800, 0, 0], { phases: 1, phase: 'L1' }),
    node('hp', 'consumer', [100, 100, 100]),
  ],
  rest: node('rest', 'rest', [0, 600, 500]),
  house: { power: [200, 600, 500], total: 1300 },
};

describe('mobil elrendezés', () => {
  it('a töréspont 640 px', () => {
    expect(MOBILE_BREAKPOINT).toBe(640);
  });

  it('minden eszköz egymás alatt, a szélességet nem lépi túl', () => {
    const layout = buildMobileLayout(snapshot, 1, null, 390);
    expect(layout.width).toBe(390);
    expect(layout.boxes.map((b) => b.kind)).toEqual([
      'grid',
      'meter',
      'inverter',
      'pv',
      'battery',
      'consumer',
      'consumer',
      'rest',
    ]);
    for (let i = 1; i < layout.boxes.length; i++)
      expect(layout.boxes[i].y).toBeGreaterThanOrEqual(
        layout.boxes[i - 1].y + layout.boxes[i - 1].h,
      );
    expect(Math.max(...layout.boxes.map((b) => b.x + b.w))).toBeLessThanOrEqual(390);
    expect(layout.boxes.every((b) => b.variant === 'row')).toBe(true);
  });

  it('a függőleges sínen az alatta lévő elemek igénye folyik lefelé', () => {
    const layout = buildMobileLayout(snapshot, 1, null, 390);
    const bus = layout.wires.filter((w) => w.id.startsWith('m-bus-0-'));
    // Inverter alatt: kazán 800 + hőszivattyú 300 + egyéb 1100 = 2200; fölötte − inverter 1500 = 700.
    expect(bus.map((w) => w.power)).toEqual([700, 2200, 1400, 1100]);
    // Az inverter leágazása: a termelés a sín felé folyik (a doboztól a sínig pozitív).
    expect(layout.wires.find((w) => w.id === 'm-inv-drop-0')?.power).toBe(-1500);
  });

  it('3 fázis nézetben három sínvonal; az egyfázisú fogyasztó csak a saját fázisára csatlakozik', () => {
    const layout = buildMobileLayout(snapshot, 3, null, 390);
    expect(layout.wires.filter((w) => w.id.startsWith('m-boiler-drop')).map((w) => w.id)).toEqual([
      'm-boiler-drop-0',
    ]);
    expect(layout.wires.filter((w) => w.id.startsWith('m-hp-drop')).length).toBe(3);
    expect(layout.busLabels.map((l) => l.text)).toEqual(['L1', 'L2', 'L3']);
  });
});
