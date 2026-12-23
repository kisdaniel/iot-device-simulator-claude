import {
  batteryNodeId,
  type EnergyNode,
  type EnergySummary,
  type EnergyTotals,
  emptyTotals,
  HOUSE_NODE_ID,
  pvNodeId,
  type EnergySnapshot,
  phaseIndex,
  PHASE_IDS,
  type PhaseValues,
} from '@energy-monitor/shared';

/** Egy- vagy háromfázisú nézet. */
export type ViewMode = 1 | 3;

export type BoxKind = 'grid' | 'meter' | 'pv' | 'inverter' | 'battery' | 'consumer' | 'rest';

export interface Box {
  id: string;
  kind: BoxKind;
  x: number;
  y: number;
  w: number;
  h: number;
  icon: string;
  title: string;
  /** A fő érték (formázva). */
  value: string;
  /** Kiegészítő sorok (pl. fázisonkénti értékek, irány, töltöttség). */
  lines: string[];
  online: boolean;
  /** Fázisjelölő egyfázisú mérőnél (L1/L2/L3). */
  badge: string | null;
  /** Irányonkénti összesítő sorok nyíllal (a főmérőnél: vételezés, betáplálás). */
  flows: FlowLine[];
}

export interface FlowLine {
  direction: 'import' | 'export';
  /** Bootstrap Icons osztály a nyílhoz. */
  icon: string;
  color: string;
  text: string;
}

/**
 * A főmérő fázisonkénti értékeiből a vételezés és a betáplálás külön összege:
 * a vételező fázisok (+) és a betápláló fázisok (−) összege. Így látszik, ha
 * például L1-en vételez, L3-on betáplál, amit a nettó érték eltakarna.
 */
export function gridFlowTotals(power: PhaseValues): { import: number; export: number } {
  let imported = 0;
  let exported = 0;
  for (const value of power) {
    if (value > 0) imported += value;
    else exported -= value;
  }
  return { import: imported, export: exported };
}

function gridFlowLines(
  totals: { import: number; export: number },
  fmt: (value: number) => string,
): FlowLine[] {
  const lines: FlowLine[] = [];
  // A nyíl az ábra irányát követi: a hálózat balra van, a ház jobbra.
  if (totals.import >= 1)
    lines.push({
      direction: 'import',
      icon: 'bi-arrow-right',
      color: COLORS.import,
      text: `Vételezés ${fmt(totals.import)}`,
    });
  if (totals.export >= 1)
    lines.push({
      direction: 'export',
      icon: 'bi-arrow-left',
      color: COLORS.export,
      text: `Betáplálás ${fmt(totals.export)}`,
    });
  return lines;
}

export interface Wire {
  id: string;
  /** SVG path a pozitív irányban (a teljesítmény ebbe az irányba folyik, ha > 0). */
  d: string;
  /** Teljesítmény (W) a path irányában. */
  power: number;
  color: string;
  /** Felirat a vezeték mellett, vagy null. */
  label: string | null;
  labelX: number;
  labelY: number;
}

export interface Junction {
  x: number;
  y: number;
  color: string;
}

export interface SchematicLayout {
  width: number;
  height: number;
  boxes: Box[];
  wires: Wire[];
  junctions: Junction[];
  /** A gyűjtősín vonalai (fázisonként), a felirattal. */
  busLabels: { x: number; y: number; text: string; color: string }[];
}

export const PHASE_COLORS = ['#d9822b', '#5b9bd5', '#a78bfa'] as const;
export const COLORS = {
  import: '#ef4444',
  export: '#22c55e',
  solar: '#facc15',
  battery: '#34d399',
  consumer: '#60a5fa',
  bus: '#94a3b8',
} as const;

// --- Formázás ---------------------------------------------------------------

const kwFormat = new Intl.NumberFormat('hu-HU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const wFormat = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 });

/** Teljesítmény magyar formában: 523 W, 2,35 kW. */
export function formatPower(watts: number, signed = false): string {
  const sign = signed && watts > 0.5 ? '+' : '';
  const abs = Math.abs(watts);
  const text =
    abs >= 1000 ? `${kwFormat.format(watts / 1000)} kW` : `${wFormat.format(Math.round(watts))} W`;
  return sign + text.replace('-', '−');
}

const whFormat = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 });

/** Energia magyar formában: 523 Wh, 12,35 kWh, 1,23 MWh. */
export function formatEnergy(wh: number, signed = false): string {
  const sign = signed && wh > 0.5 ? '+' : '';
  const abs = Math.abs(wh);
  const text =
    abs >= 1_000_000
      ? `${kwFormat.format(wh / 1_000_000)} MWh`
      : abs >= 1000
        ? `${kwFormat.format(wh / 1000)} kWh`
        : `${whFormat.format(Math.round(wh))} Wh`;
  return sign + text.replace('-', '−');
}

// --- Összesítő nézet ---------------------------------------------------------

function totalsOf(summary: EnergySummary, id: string): EnergyTotals {
  return summary.nodes[id] ?? emptyTotals();
}

function netPhases(t: EnergyTotals): PhaseValues {
  return [t.pos[0] - t.neg[0], t.pos[1] - t.neg[1], t.pos[2] - t.neg[2]];
}

/**
 * Az összesítésből a pillanatképpel azonos szerkezetű nézet, Wh értékekkel
 * (a nettó energia fázisonként), hogy ugyanaz az elrendezés rajzolja ki.
 */
export function energySnapshot(snapshot: EnergySnapshot, summary: EnergySummary): EnergySnapshot {
  const node = (n: EnergyNode): EnergyNode => {
    const t = totalsOf(summary, n.id);
    const power = netPhases(t);
    return { ...n, power, total: t.posSum - t.negSum, online: n.id in summary.nodes };
  };
  const house = totalsOf(summary, HOUSE_NODE_ID);
  return {
    ...snapshot,
    grid: node(snapshot.grid),
    consumers: snapshot.consumers.map(node),
    rest: node(snapshot.rest),
    sources: snapshot.sources.map((source) => {
      const pv = summary.nodes[pvNodeId(source.id)];
      const battery = summary.nodes[batteryNodeId(source.id)];
      return {
        ...node(source),
        inverter: source.inverter && {
          pv: pv ? pv.posSum : source.inverter.pv === null ? null : 0,
          battery: battery
            ? battery.posSum - battery.negSum
            : source.inverter.battery === null
              ? null
              : 0,
          soc: null,
        },
      };
    }),
    house: { power: netPhases(house), total: house.posSum - house.negSum },
  };
}

/** Összesítő nézetben a főmérő vételezése/betáplálása: 3 fázisnál fázisonként, mérlegnél a mérleg szerint. */
function energyGridFlows(t: EnergyTotals, mode: ViewMode): { import: number; export: number } {
  return mode === 3
    ? { import: t.pos[0] + t.pos[1] + t.pos[2], export: t.neg[0] + t.neg[1] + t.neg[2] }
    : { import: t.posSum, export: t.negSum };
}

// --- Geometria --------------------------------------------------------------

const BUS_Y = 300;
const PHASE_GAP = 14;
const BUS_X0 = 350;
const SLOT_BOTTOM = 160;
const BOX_W = 140;
const TOP_Y = 40;
const TOP_H = 110;
const BOTTOM_Y = BUS_Y + 130;
const BOTTOM_H = 112;
const DROP_SPREAD = 12;

function busY(mode: ViewMode, phase: number): number {
  return mode === 1 ? BUS_Y : BUS_Y + (phase - 1) * PHASE_GAP;
}

/** A nézetben látható „fázisok”: egyfázisú nézetben egyetlen összegvonal. */
function lanes(mode: ViewMode): number[] {
  return mode === 1 ? [0] : [0, 1, 2];
}

function laneValue(values: PhaseValues, mode: ViewMode, lane: number): number {
  return mode === 1 ? values[0] + values[1] + values[2] : values[lane];
}

/** Melyik fázisvonalakhoz kapcsolódik egy csomópont az adott nézetben. */
function nodeLanes(node: EnergyNode, mode: ViewMode): number[] {
  if (mode === 1) return [0];
  if (node.phases === 1) return [phaseIndex(node.phase ?? 'L1')];
  return [0, 1, 2];
}

function laneColor(mode: ViewMode, lane: number, fallback: string): string {
  return mode === 1 ? fallback : PHASE_COLORS[lane];
}

/** Az elágazás x-eltolása: egyfázisú csatlakozásnál középen, háromfázisúnál széthúzva. */
function dropOffset(laneCount: number, lane: number): number {
  return laneCount === 1 ? 0 : (lane - 1) * DROP_SPREAD;
}

function phaseLines(node: EnergyNode, mode: ViewMode, fmt: (value: number) => string): string[] {
  if (mode === 1 || node.phases === 1) return [];
  return PHASE_IDS.map((p, i) => `${p}: ${fmt(node.power[i])}`);
}

interface Attachment {
  x: number;
  /** A sínbe betáplált teljesítmény fázisonként (forrás +, fogyasztó −). */
  inject: PhaseValues;
}

/**
 * A gyűjtősín szakaszain folyó teljesítmény: balról a főmérőn át érkezik a
 * hálózati teljesítmény, és minden csatlakozásnál hozzáadódik a betáplálás.
 * Az eredmény szakaszonként (a csatlakozások között, balról jobbra), pozitív = jobbra.
 */
export function busSegmentFlows(
  grid: PhaseValues,
  attachments: Attachment[],
): { from: number; to: number; flow: PhaseValues }[] {
  const sorted = [...attachments].sort((a, b) => a.x - b.x);
  const segments: { from: number; to: number; flow: PhaseValues }[] = [];
  let flow: PhaseValues = [...grid];
  let x = BUS_X0;
  for (const a of sorted) {
    if (a.x > x) segments.push({ from: x, to: a.x, flow: [...flow] });
    flow = flow.map((v, i) => v + a.inject[i]) as PhaseValues;
    x = Math.max(x, a.x);
  }
  return segments;
}

/**
 * Az ábra teljes elrendezése egy pillanatképből. Ha meg van adva az időszak
 * összesítése, a dobozok és a feliratok az energiát (Wh) mutatják.
 */
export function buildLayout(
  live: EnergySnapshot,
  mode: ViewMode,
  energy: EnergySummary | null = null,
): SchematicLayout {
  const fmt = energy ? formatEnergy : formatPower;
  const snapshot = energy ? energySnapshot(live, energy) : live;
  const boxes: Box[] = [];
  const wires: Wire[] = [];
  const junctions: Junction[] = [];
  const attachments: Attachment[] = [];
  const grid = snapshot.grid;
  const ls = lanes(mode);

  // Hálózat és főmérő ------------------------------------------------------
  const gridTotal = grid.total;
  boxes.push({
    id: 'grid-supply',
    kind: 'grid',
    x: 20,
    y: BUS_Y - 55,
    w: 120,
    h: 110,
    icon: 'bi-lightning-charge-fill',
    title: 'Hálózat',
    value: fmt(Math.abs(gridTotal)),
    lines: [
      (energy ? 'nettó ' : '') +
        (Math.abs(gridTotal) < 1 ? 'nincs áramlás' : gridTotal > 0 ? 'vételezés' : 'betáplálás'),
    ],
    online: grid.online,
    badge: null,
    flows: [],
  });
  boxes.push({
    id: grid.id,
    kind: 'meter',
    x: 175,
    y: BUS_Y - 55,
    w: 150,
    h: 110,
    icon: 'bi-speedometer2',
    title: grid.name,
    value: fmt(gridTotal, true),
    lines: phaseLines(grid, mode, fmt),
    online: grid.online,
    badge: null,
    flows: grid.online
      ? gridFlowLines(
          energy ? energyGridFlows(totalsOf(energy, grid.id), mode) : gridFlowTotals(grid.power),
          fmt,
        )
      : [],
  });
  const gridColor = gridTotal >= 0 ? COLORS.import : COLORS.export;
  for (const lane of nodeLanes(grid, mode)) {
    const y = busY(mode, lane);
    const p = laneValue(grid.power, mode, lane);
    const color = laneColor(mode, lane, gridColor);
    wires.push({
      id: `grid-in-${lane}`,
      d: `M140 ${y} H175`,
      power: p,
      color,
      label: null,
      labelX: 0,
      labelY: 0,
    });
    wires.push({
      id: `grid-bus-${lane}`,
      d: `M325 ${y} H${BUS_X0}`,
      power: p,
      color,
      label: null,
      labelX: 0,
      labelY: 0,
    });
  }

  // Források (inverter + napelem + akku) -----------------------------------
  let topX = BUS_X0 + 30;
  for (const source of snapshot.sources) {
    const extra = source.inverter;
    const hasPv = extra !== undefined && extra.pv !== null;
    const hasBattery = extra !== undefined && extra.battery !== null;
    if (hasPv) {
      boxes.push({
        id: `${source.id}-pv`,
        kind: 'pv',
        x: topX,
        y: TOP_Y,
        w: BOX_W - 20,
        h: TOP_H,
        icon: 'bi-sun-fill',
        title: 'Napelem',
        value: fmt(extra!.pv!),
        lines: ['DC'],
        online: source.online,
        badge: null,
        flows: [],
      });
      wires.push({
        id: `${source.id}-pv-dc`,
        d: `M${topX + BOX_W - 20} ${TOP_Y + TOP_H / 2} H${topX + BOX_W + 20}`,
        power: extra!.pv!,
        color: COLORS.solar,
        label: null,
        labelX: 0,
        labelY: 0,
      });
      topX += BOX_W + 20;
    }

    const ax = topX + BOX_W / 2;
    boxes.push({
      id: source.id,
      kind: 'inverter',
      x: topX,
      y: TOP_Y,
      w: BOX_W,
      h: TOP_H,
      icon: 'bi-cpu',
      title: source.name,
      value: fmt(source.total),
      lines: phaseLines(source, mode, fmt).length ? phaseLines(source, mode, fmt) : ['AC kimenet'],
      online: source.online,
      badge: source.phases === 1 ? source.phase : null,
      flows: [],
    });
    const srcLanes = nodeLanes(source, mode);
    for (const lane of srcLanes) {
      const x = ax + dropOffset(srcLanes.length, lane);
      const y = busY(mode, lane);
      const p = laneValue(source.power, mode, lane);
      wires.push({
        id: `${source.id}-ac-${lane}`,
        d: `M${x} ${TOP_Y + TOP_H} V${y}`,
        power: p,
        color: laneColor(mode, lane, COLORS.solar),
        label: srcLanes.length === 1 ? fmt(Math.abs(p)) : null,
        labelX: x + 8,
        labelY: (TOP_Y + TOP_H + BUS_Y) / 2,
      });
      junctions.push({ x, y, color: laneColor(mode, lane, COLORS.bus) });
    }
    attachments.push({ x: ax, inject: [...source.power] });

    if (hasBattery) {
      const bx = topX + BOX_W + 40;
      const battery = extra!.battery!;
      boxes.push({
        id: `${source.id}-battery`,
        kind: 'battery',
        x: bx,
        y: TOP_Y,
        w: BOX_W - 20,
        h: TOP_H,
        icon: 'bi-battery-half',
        title: 'Akkumulátor',
        value: fmt(Math.abs(battery)),
        lines: energy
          ? [
              `kisütés ${fmt(totalsOf(energy, batteryNodeId(source.id)).posSum)}`,
              `töltés ${fmt(totalsOf(energy, batteryNodeId(source.id)).negSum)}`,
            ]
          : [
              Math.abs(battery) < 1 ? 'készenlét' : battery > 0 ? 'kisütés' : 'töltés',
              extra!.soc !== null ? `${Math.round(extra!.soc!)} %` : '',
            ].filter(Boolean),
        online: source.online,
        badge: null,
        flows: [],
      });
      // Pozitív = kisütés: az akkutól az inverter felé folyik.
      wires.push({
        id: `${source.id}-battery-dc`,
        d: `M${bx} ${TOP_Y + TOP_H / 2} H${topX + BOX_W}`,
        power: battery,
        color: COLORS.battery,
        label: null,
        labelX: 0,
        labelY: 0,
      });
      topX = bx + BOX_W - 20;
    } else {
      topX += BOX_W;
    }
    topX += 60;
  }

  // Fogyasztók és a nem mért rész -------------------------------------------
  let bottomX = BUS_X0 + 30;
  const bottomNodes = [...snapshot.consumers, snapshot.rest];
  for (const node of bottomNodes) {
    const isRest = node.kind === 'rest';
    const ax = bottomX + BOX_W / 2;
    const nl = nodeLanes(node, mode);
    boxes.push({
      id: node.id,
      kind: isRest ? 'rest' : 'consumer',
      x: bottomX,
      y: BOTTOM_Y,
      w: BOX_W,
      h: BOTTOM_H,
      icon: isRest ? 'bi-question-circle' : node.phases === 3 ? 'bi-plug-fill' : 'bi-plug',
      title: node.name,
      value: fmt(node.total),
      lines: phaseLines(node, mode, fmt),
      online: node.online,
      badge: node.phases === 1 ? node.phase : null,
      flows: [],
    });
    for (const lane of nl) {
      const x = ax + dropOffset(nl.length, lane);
      const y = busY(mode, lane);
      const p = laneValue(node.power, mode, lane);
      wires.push({
        id: `${node.id}-drop-${lane}`,
        d: `M${x} ${y} V${BOTTOM_Y}`,
        power: p,
        color: laneColor(mode, lane, isRest ? COLORS.bus : COLORS.consumer),
        label: nl.length === 1 ? fmt(Math.abs(p)) : null,
        labelX: x + 8,
        labelY: (BUS_Y + BOTTOM_Y) / 2 + 14,
      });
      junctions.push({ x, y, color: laneColor(mode, lane, COLORS.bus) });
    }
    attachments.push({ x: ax, inject: node.power.map((v) => -v) as PhaseValues });
    bottomX += SLOT_BOTTOM;
  }

  // Gyűjtősín ----------------------------------------------------------------
  const busEnd = Math.max(topX, bottomX) - 10;
  const segments = busSegmentFlows(grid.power, attachments);
  for (const lane of ls) {
    const y = busY(mode, lane);
    segments.forEach((s, i) => {
      wires.push({
        id: `bus-${lane}-${i}`,
        d: `M${s.from} ${y} H${s.to}`,
        power: laneValue(s.flow, mode, lane),
        color: laneColor(mode, lane, COLORS.bus),
        label: null,
        labelX: 0,
        labelY: 0,
      });
    });
    const last = segments.at(-1)?.to ?? BUS_X0;
    if (busEnd > last)
      wires.push({
        id: `bus-${lane}-end`,
        d: `M${last} ${y} H${busEnd}`,
        power: 0,
        color: laneColor(mode, lane, COLORS.bus),
        label: null,
        labelX: 0,
        labelY: 0,
      });
  }
  const busLabels =
    mode === 1
      ? [{ x: busEnd + 8, y: BUS_Y + 4, text: 'Σ', color: COLORS.bus }]
      : PHASE_IDS.map((p, i) => ({
          x: busEnd + 8,
          y: busY(3, i) + 4,
          text: p,
          color: PHASE_COLORS[i],
        }));

  // A kiegészítő sorok miatt a doboz lefelé nőhet (a vezetékek alatta futnak).
  for (const box of boxes) box.h = Math.max(box.h, 86 + (box.flows.length + box.lines.length) * 14);

  return {
    width: Math.max(busEnd + 50, 900),
    height: BOTTOM_Y + BOTTOM_H + 20,
    boxes,
    wires,
    junctions,
    busLabels,
  };
}

/**
 * Az áramlásanimáció egy ciklusának hossza (s): nagyobb teljesítmény, gyorsabb mozgás.
 * Null, ha a teljesítmény elhanyagolható (nincs animáció).
 */
export function flowDuration(watts: number): number | null {
  const abs = Math.abs(watts);
  if (abs < 5) return null;
  const pxPerSecond = 12 + 28 * Math.log2(1 + abs / 100);
  return Math.round((16 / pxPerSecond) * 1000) / 1000;
}
