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

export type BoxKind =
  'grid' | 'island' | 'meter' | 'pv' | 'inverter' | 'battery' | 'consumer' | 'rest';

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
  /** Megjelenés: card = asztali kártya, row = kompakt sor (mobil). Alapból card. */
  variant?: 'card' | 'row';
  /** A cím legfeljebb ennyi karakter (utána „…”). */
  titleMax?: number;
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

export function gridFlowLines(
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

export function totalsOf(summary: EnergySummary, id: string): EnergyTotals {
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
    grid: snapshot.grid ? node(snapshot.grid) : null,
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
export function energyGridFlows(
  t: EnergyTotals,
  mode: ViewMode,
): { import: number; export: number } {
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
const BOTTOM_OFFSET = 130;
const BOTTOM_H = 112;
const DROP_SPREAD = 12;
/** Két fogyasztósor sínje közti távolság. */
const ROW_H = 300;
/** Az első fogyasztó doboza a gerinctől jobbra. */
const FIRST_X = BUS_X0 + 50;

/** A sor gyűjtősínjének (fázis)vonala. */
function busY(mode: ViewMode, phase: number, row = 0): number {
  return BUS_Y + row * ROW_H + (mode === 1 ? 0 : (phase - 1) * PHASE_GAP);
}

/** A sorokat összekötő függőleges gerinc (fázis)vonalának x helye: egymásba ágyazott L alakok. */
function trunkX(mode: ViewMode, phase: number): number {
  return mode === 1 ? BUS_X0 : BUS_X0 + phase * PHASE_GAP;
}

function bottomY(row: number): number {
  return BUS_Y + row * ROW_H + BOTTOM_OFFSET;
}

/** Hány fogyasztó fér egy sorba a megadott szélességben (legalább 2); végtelennél mind. */
export function consumerRows(count: number, maxWidth: number): { rows: number; perRow: number } {
  if (count === 0) return { rows: 1, perRow: 1 };
  const capacity = Number.isFinite(maxWidth)
    ? Math.max(2, Math.floor((maxWidth - FIRST_X - 40) / SLOT_BOTTOM))
    : count;
  const rows = Math.ceil(count / capacity);
  // Egyenletes elosztás: 9 elem, 4 hely → 3 + 3 + 3, nem 4 + 4 + 1.
  return { rows, perRow: Math.ceil(count / rows) };
}

/** A nézetben látható „fázisok”: egyfázisú nézetben egyetlen összegvonal. */
export function lanes(mode: ViewMode): number[] {
  return mode === 1 ? [0] : [0, 1, 2];
}

export function laneValue(values: PhaseValues, mode: ViewMode, lane: number): number {
  return mode === 1 ? values[0] + values[1] + values[2] : values[lane];
}

/** Melyik fázisvonalakhoz kapcsolódik egy csomópont az adott nézetben. */
export function nodeLanes(node: EnergyNode, mode: ViewMode): number[] {
  if (mode === 1) return [0];
  if (node.phases === 1) return [phaseIndex(node.phase ?? 'L1')];
  return [0, 1, 2];
}

export function laneColor(mode: ViewMode, lane: number, fallback: string): string {
  return mode === 1 ? fallback : PHASE_COLORS[lane];
}

/** Az elágazás x-eltolása: egyfázisú csatlakozásnál középen, háromfázisúnál széthúzva. */
function dropOffset(laneCount: number, lane: number): number {
  return laneCount === 1 ? 0 : (lane - 1) * DROP_SPREAD;
}

export function phaseLines(
  node: EnergyNode,
  mode: ViewMode,
  fmt: (value: number) => string,
): string[] {
  if (mode === 1 || node.phases === 1) return [];
  return PHASE_IDS.map((p, i) => `${p}: ${fmt(node.power[i])}`);
}

interface Attachment {
  /** A fogyasztósor (0 = a felső, a forrásokkal közös sín). */
  row: number;
  x: number;
  /** A sínbe betáplált teljesítmény fázisonként (forrás +, fogyasztó −). */
  inject: PhaseValues;
}

function negatedSum(attachments: Attachment[]): PhaseValues {
  const result: PhaseValues = [0, 0, 0];
  for (const a of attachments) for (let i = 0; i < 3; i++) result[i] -= a.inject[i];
  return result;
}

/**
 * Egy sín szakaszain folyó teljesítmény (pozitív = jobbra): minden szakaszon
 * az folyik, amit a tőle jobbra lévő csatlakozások együtt igényelnek
 * (fogyasztás − betáplálás). A szakaszok a from ponttól a csatlakozásokig tartanak.
 */
export function busSegmentFlows(
  from: number,
  attachments: { x: number; inject: PhaseValues }[],
): { from: number; to: number; flow: PhaseValues }[] {
  const sorted = [...attachments].sort((a, b) => a.x - b.x);
  const segments: { from: number; to: number; flow: PhaseValues }[] = [];
  let x = from;
  sorted.forEach((a, i) => {
    if (a.x > x) {
      const right = sorted.slice(i).map((r) => ({ row: 0, ...r }));
      segments.push({ from: x, to: a.x, flow: negatedSum(right) });
    }
    x = Math.max(x, a.x);
  });
  return segments;
}

/** Szigetüzem jelzése a hálózat helyén (nincs bekötve). */
export function islandBox(x: number, y: number, w: number, h: number): Box {
  return {
    id: 'island',
    kind: 'island',
    x,
    y,
    w,
    h,
    icon: 'bi-house',
    title: 'Szigetüzem',
    value: 'nincs hálózat',
    lines: ['a házat az inverter táplálja'],
    online: true,
    badge: null,
    flows: [],
  };
}

/**
 * Az ábra teljes elrendezése egy pillanatképből. Ha meg van adva az időszak
 * összesítése, a dobozok és a feliratok az energiát (Wh) mutatják.
 */
export function buildLayout(
  live: EnergySnapshot,
  mode: ViewMode,
  energy: EnergySummary | null = null,
  /** A rendelkezésre álló szélesség (px); ha a fogyasztók nem férnek ki, több sorba törnek. */
  maxWidth = Number.POSITIVE_INFINITY,
): SchematicLayout {
  const fmt = energy ? formatEnergy : formatPower;
  const snapshot = energy ? energySnapshot(live, energy) : live;
  const boxes: Box[] = [];
  const wires: Wire[] = [];
  const junctions: Junction[] = [];
  const attachments: Attachment[] = [];
  const grid = snapshot.grid;
  const ls = lanes(mode);

  // Hálózat és főmérő; szigetüzemben (nincs hálózati mérő) egy jelzőmező ---
  if (grid) {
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
      icon: grid.icon ?? 'bi-speedometer2',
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
        d: `M325 ${y} H${trunkX(mode, lane)}`,
        power: p,
        color,
        label: null,
        labelX: 0,
        labelY: 0,
      });
    }
  } else {
    boxes.push(islandBox(20, BUS_Y - 55, 305, 110));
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
      icon: source.icon ?? 'bi-cpu',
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
    attachments.push({ row: 0, x: ax, inject: [...source.power] });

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

  // Fogyasztók és a nem mért rész, szükség esetén több sorban -------------
  const bottomNodes = [...snapshot.consumers, snapshot.rest];
  const { rows, perRow } = consumerRows(bottomNodes.length, maxWidth);
  const rowEnds: number[] = Array.from({ length: rows }, () => FIRST_X);
  bottomNodes.forEach((node, index) => {
    const row = Math.floor(index / perRow);
    const x0 = FIRST_X + (index % perRow) * SLOT_BOTTOM;
    const top = bottomY(row);
    const isRest = node.kind === 'rest';
    const ax = x0 + BOX_W / 2;
    const nl = nodeLanes(node, mode);
    boxes.push({
      id: node.id,
      kind: isRest ? 'rest' : 'consumer',
      x: x0,
      y: top,
      w: BOX_W,
      h: BOTTOM_H,
      icon:
        node.icon ??
        (isRest ? 'bi-question-circle' : node.phases === 3 ? 'bi-plug-fill' : 'bi-plug'),
      title: node.name,
      value: fmt(node.total),
      lines: phaseLines(node, mode, fmt),
      online: node.online,
      badge: node.phases === 1 ? node.phase : null,
      flows: [],
    });
    for (const lane of nl) {
      const x = ax + dropOffset(nl.length, lane);
      const y = busY(mode, lane, row);
      const p = laneValue(node.power, mode, lane);
      wires.push({
        id: `${node.id}-drop-${lane}`,
        d: `M${x} ${y} V${top}`,
        power: p,
        color: laneColor(mode, lane, isRest ? COLORS.bus : COLORS.consumer),
        label: nl.length === 1 ? fmt(Math.abs(p)) : null,
        labelX: x + 8,
        labelY: busY(1, 0, row) + BOTTOM_OFFSET / 2 + 14,
      });
      junctions.push({ x, y, color: laneColor(mode, lane, COLORS.bus) });
    }
    attachments.push({ row, x: ax, inject: node.power.map((v) => -v) as PhaseValues });
    rowEnds[row] = x0 + SLOT_BOTTOM;
  });
  rowEnds[0] = Math.max(rowEnds[0], topX);

  // Gyűjtősínek soronként és a bal oldali gerinc ------------------------------
  const busLabels: SchematicLayout['busLabels'] = [];
  for (let row = 0; row < rows; row++) {
    const busEnd = rowEnds[row] - 10;
    const rowAttachments = attachments.filter((a) => a.row === row);
    for (const lane of ls) {
      const y = busY(mode, lane, row);
      const start = trunkX(mode, lane);
      const segments = busSegmentFlows(start, rowAttachments);
      segments.forEach((seg, i) => {
        wires.push({
          id: `bus-${row}-${lane}-${i}`,
          d: `M${seg.from} ${y} H${seg.to}`,
          power: laneValue(seg.flow, mode, lane),
          color: laneColor(mode, lane, COLORS.bus),
          label: null,
          labelX: 0,
          labelY: 0,
        });
      });
      const last = segments.at(-1)?.to ?? start;
      if (busEnd > last)
        wires.push({
          id: `bus-${row}-${lane}-end`,
          d: `M${last} ${y} H${busEnd}`,
          power: 0,
          color: laneColor(mode, lane, COLORS.bus),
          label: null,
          labelX: 0,
          labelY: 0,
        });
      // Gerinc az előző sortól ehhez: lefelé az folyik, amit ez és az alatta lévő sorok igényelnek.
      if (row > 0) {
        const below = negatedSum(attachments.filter((a) => a.row >= row));
        wires.push({
          id: `trunk-${row}-${lane}`,
          d: `M${start} ${busY(mode, lane, row - 1)} V${y}`,
          power: laneValue(below, mode, lane),
          color: laneColor(mode, lane, COLORS.bus),
          label: null,
          labelX: 0,
          labelY: 0,
        });
      }
    }
    if (mode === 1)
      busLabels.push({ x: busEnd + 8, y: busY(1, 0, row) + 4, text: 'Σ', color: COLORS.bus });
    else
      PHASE_IDS.forEach((p, i) =>
        busLabels.push({ x: busEnd + 8, y: busY(3, i, row) + 4, text: p, color: PHASE_COLORS[i] }),
      );
  }
  const width = Math.max(...rowEnds) - 10;

  // A kiegészítő sorok miatt a doboz lefelé nőhet (a vezetékek alatta futnak).
  for (const box of boxes) box.h = Math.max(box.h, 86 + (box.flows.length + box.lines.length) * 14);

  return {
    width: Math.max(width + 50, 900),
    height: Math.max(...boxes.map((b) => b.y + b.h)) + 20,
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
