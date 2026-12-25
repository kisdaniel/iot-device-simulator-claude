import {
  batteryNodeId,
  type EnergyNode,
  type EnergySnapshot,
  type EnergySummary,
  PHASE_IDS,
} from '@energy-monitor/shared';
import {
  type Box,
  COLORS,
  energyGridFlows,
  energySnapshot,
  formatEnergy,
  formatPower,
  gridFlowLines,
  gridFlowTotals,
  islandBox,
  type Junction,
  laneColor,
  lanes,
  laneValue,
  nodeLanes,
  PHASE_COLORS,
  phaseLines,
  type SchematicLayout,
  totalsOf,
  type ViewMode,
  type Wire,
} from './schematic-layout';

/** Ennél keskenyebb helyen a függőleges (mobil) elrendezés jelenik meg. */
export const MOBILE_BREAKPOINT = 640;

const PAD = 8;
const GAP = 12;
const ROW_MIN_H = 42;
/** A leágazás magassága a doboz tetejétől (a cím sorában). */
const STUB_Y = 24;
const LANE_GAP = 12;
const SUB_INDENT = 26;

/** A függőleges sín (fázis)vonalának x helye. */
function laneX(mode: ViewMode, lane: number): number {
  return mode === 1 ? 26 : 20 + lane * LANE_GAP;
}

/** A sínre kötött dobozok bal széle. */
function branchX(mode: ViewMode): number {
  return mode === 1 ? 52 : 70;
}

function rowHeight(lines: number): number {
  return lines === 0 ? ROW_MIN_H : 36 + lines * 14 + 4;
}

/** Háromfázisú leágazásnál a három vonal kicsit eltolva, hogy ne fedjék egymást. */
function stubOffset(count: number, lane: number): number {
  return count === 1 ? 0 : (lane - 1) * 8;
}

interface LaneAttachment {
  y: number;
  /** A sínbe betáplált teljesítmény ezen a vonalon (forrás +, fogyasztó −). */
  inject: number;
}

/**
 * Mobil elrendezés: felül a hálózat és a főmérő, alattuk a bal szélen
 * függőleges gyűjtősín, róla jobbra egymás alatt az inverter (alatta a napelem
 * és az akku), a fogyasztók és a nem mért rész. A sín szakaszain az alatta
 * lévő elemek együttes igénye folyik (pozitív = lefelé).
 */
export function buildMobileLayout(
  live: EnergySnapshot,
  mode: ViewMode,
  energy: EnergySummary | null,
  width: number,
): SchematicLayout {
  const fmt = energy ? formatEnergy : formatPower;
  const snapshot = energy ? energySnapshot(live, energy) : live;
  const W = Math.max(300, Math.floor(width));
  const boxes: Box[] = [];
  const wires: Wire[] = [];
  const junctions: Junction[] = [];
  const attachments = new Map<number, LaneAttachment[]>(lanes(mode).map((l) => [l, []]));
  const grid = snapshot.grid;
  const bx = branchX(mode);
  // A cím a jobb oldali értéknek (legalább 70 px, hogy a változó érték mellett ne ugráljon)
  // és a fázisjelnek hagy helyet.
  const titleMax = (w: number, value: string, badge: boolean) => {
    const valueWidth = Math.max(70, value.length * 9.5);
    return Math.max(8, Math.floor((w - 36 - valueWidth - 16 - (badge ? 26 : 0)) / 6.6));
  };

  const push = (box: Omit<Box, 'variant' | 'titleMax' | 'h'> & { h?: number }): Box => {
    const full: Box = {
      ...box,
      h: box.h ?? rowHeight(box.flows.length + box.lines.length),
      variant: 'row',
      titleMax: titleMax(box.w, box.online ? box.value : 'nincs adat', box.badge !== null),
    };
    boxes.push(full);
    return full;
  };

  // Hálózat és főmérő (sorosan, a sín vonalán); szigetüzemben jelzőmező ----
  let busTop: number;
  if (grid) {
    const gridTotal = grid.total;
    const supply = push({
      id: 'grid-supply',
      kind: 'grid',
      x: PAD,
      y: PAD,
      w: W - 2 * PAD,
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
    const meterFlows = grid.online
      ? gridFlowLines(
          energy ? energyGridFlows(totalsOf(energy, grid.id), mode) : gridFlowTotals(grid.power),
          fmt,
        )
      : [];
    const meterLines = phaseLines(grid, mode, fmt);
    const meter = push({
      id: grid.id,
      kind: 'meter',
      x: PAD,
      y: supply.y + supply.h + GAP * 2,
      w: W - 2 * PAD,
      icon: grid.icon ?? 'bi-speedometer2',
      title: grid.name,
      value: fmt(gridTotal, true),
      lines: meterLines,
      online: grid.online,
      badge: null,
      flows: meterFlows,
    });
    const gridColor = gridTotal >= 0 ? COLORS.import : COLORS.export;
    for (const lane of nodeLanes(grid, mode)) {
      wires.push({
        id: `m-grid-${lane}`,
        d: `M${laneX(mode, lane)} ${supply.y + supply.h} V${meter.y}`,
        power: laneValue(grid.power, mode, lane),
        color: laneColor(mode, lane, gridColor),
        label: null,
        labelX: 0,
        labelY: 0,
      });
    }
    busTop = meter.y + meter.h;
  } else {
    const island = push({
      ...islandBox(PAD, PAD, W - 2 * PAD, 0),
      h: undefined,
      lines: ['a házat az inverter táplálja'],
    });
    busTop = island.y + island.h;
  }
  let y = busTop + GAP * 2;

  // Egy leágazó sor a sínről --------------------------------------------------
  const branch = (
    node: EnergyNode,
    box: Omit<Box, 'x' | 'y' | 'w' | 'variant' | 'titleMax' | 'h'>,
    color: string,
    inject: number[],
  ): Box => {
    const row = push({ ...box, x: bx, y, w: W - PAD - bx });
    const nl = nodeLanes(node, mode);
    for (const lane of nl) {
      const sy = row.y + STUB_Y + stubOffset(nl.length, lane);
      const x = laneX(mode, lane);
      const p = laneValue(node.power, mode, lane);
      // Pozitív irány: a sínről a doboz felé (fogyasztó); forrásnál a teljesítmény előjele fordított.
      wires.push({
        id: `m-${node.id}-drop-${lane}`,
        d: `M${x} ${sy} H${bx}`,
        power: node.kind === 'source' ? -p : p,
        color: laneColor(mode, lane, color),
        label: null,
        labelX: 0,
        labelY: 0,
      });
      junctions.push({ x, y: sy, color: laneColor(mode, lane, COLORS.bus) });
      attachments
        .get(lane)!
        .push({ y: sy, inject: mode === 1 ? inject[0] + inject[1] + inject[2] : inject[lane] });
    }
    y = row.y + row.h + GAP;
    return row;
  };

  // Források: inverter, alatta behúzva a napelem és az akku ---------------------
  for (const source of snapshot.sources) {
    const extra = source.inverter;
    const inv = branch(
      source,
      {
        id: source.id,
        kind: 'inverter',
        icon: source.icon ?? 'bi-cpu',
        title: source.name,
        value: fmt(source.total),
        lines: phaseLines(source, mode, fmt),
        online: source.online,
        badge: source.phases === 1 ? source.phase : null,
        flows: [],
      },
      COLORS.solar,
      source.power,
    );
    const subX = bx + SUB_INDENT;
    const dcX = bx + SUB_INDENT / 2;
    const sub = (
      id: string,
      kind: 'pv' | 'battery',
      title: string,
      icon: string,
      value: number,
      lines: string[],
      color: string,
    ) => {
      const box = push({
        id,
        kind,
        x: subX,
        y,
        w: W - PAD - subX,
        icon,
        title,
        value: fmt(Math.abs(value)),
        lines,
        online: source.online,
        badge: null,
        flows: [],
      });
      // Pozitív irány: a doboztól az inverter felé (napelem termel, akku kisüt).
      wires.push({
        id: `m-${id}-dc`,
        d: `M${subX} ${box.y + STUB_Y} H${dcX} V${inv.y + inv.h}`,
        power: value,
        color,
        label: null,
        labelX: 0,
        labelY: 0,
      });
      y = box.y + box.h + GAP;
    };
    if (extra && extra.pv !== null)
      sub(`${source.id}-pv`, 'pv', 'Napelem', 'bi-sun-fill', extra.pv, ['DC'], COLORS.solar);
    if (extra && extra.battery !== null) {
      const battery = extra.battery;
      sub(
        `${source.id}-battery`,
        'battery',
        'Akkumulátor',
        'bi-battery-half',
        battery,
        energy
          ? [
              `kisütés ${fmt(totalsOf(energy, batteryNodeId(source.id)).posSum)}`,
              `töltés ${fmt(totalsOf(energy, batteryNodeId(source.id)).negSum)}`,
            ]
          : [
              (Math.abs(battery) < 1 ? 'készenlét' : battery > 0 ? 'kisütés' : 'töltés') +
                (extra.soc !== null ? ` · ${Math.round(extra.soc)} %` : ''),
            ],
        COLORS.battery,
      );
    }
  }

  // Fogyasztók és a nem mért rész ---------------------------------------------
  for (const node of [...snapshot.consumers, snapshot.rest]) {
    const isRest = node.kind === 'rest';
    branch(
      node,
      {
        id: node.id,
        kind: isRest ? 'rest' : 'consumer',
        icon:
          node.icon ??
          (isRest ? 'bi-question-circle' : node.phases === 3 ? 'bi-plug-fill' : 'bi-plug'),
        title: node.name,
        value: fmt(node.total),
        lines: phaseLines(node, mode, fmt),
        online: node.online,
        badge: node.phases === 1 ? node.phase : null,
        flows: [],
      },
      isRest ? COLORS.bus : COLORS.consumer,
      node.power.map((v) => -v),
    );
  }

  // A függőleges sín szakaszai (fázisvonalanként) -------------------------------
  const busLabels: SchematicLayout['busLabels'] = [];
  for (const lane of lanes(mode)) {
    const x = laneX(mode, lane);
    const list = [...attachments.get(lane)!].sort((a, b) => a.y - b.y);
    let from = busTop;
    list.forEach((a, i) => {
      const below = list.slice(i).reduce((sum, b) => sum - b.inject, 0);
      if (a.y > from)
        wires.push({
          id: `m-bus-${lane}-${i}`,
          d: `M${x} ${from} V${a.y}`,
          power: below,
          color: laneColor(mode, lane, COLORS.bus),
          label: null,
          labelX: 0,
          labelY: 0,
        });
      from = Math.max(from, a.y);
    });
    const lastY = list.at(-1)?.y ?? busTop;
    busLabels.push({
      x: x - 4,
      // A vonalak közel vannak egymáshoz, ezért a feliratok lépcsőzetesen.
      y: lastY + 18 + (mode === 1 ? 0 : lane * 13),
      text: mode === 1 ? 'Σ' : PHASE_IDS[lane],
      color: mode === 1 ? COLORS.bus : PHASE_COLORS[lane],
    });
  }

  return {
    width: W,
    height: Math.max(...boxes.map((b) => b.y + b.h), ...busLabels.map((l) => l.y)) + PAD,
    boxes,
    wires,
    junctions,
    busLabels,
  };
}
