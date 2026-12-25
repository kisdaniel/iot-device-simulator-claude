import {
  type EnergyNode,
  type EnergySnapshot,
  type NodeKind,
  type PhaseValues,
  sumPhases,
  zeroPhases,
} from '@energy-monitor/shared';
import {
  type EnergyConfig,
  type MeterConfig,
  REST_NODE_ID,
} from '../config/energy-config.js';
import { type MeterReading, round1 } from '../meters/meter-reading.js';

function roundPhases(values: PhaseValues): PhaseValues {
  return values.map(round1) as PhaseValues;
}

function addInto(target: PhaseValues, values: PhaseValues, sign = 1): void {
  for (let i = 0; i < 3; i++) target[i] += sign * values[i];
}

function toNode(
  meter: MeterConfig,
  kind: NodeKind,
  reading: MeterReading | undefined,
  now: number,
  staleAfterMs: number,
): EnergyNode {
  const online = reading !== undefined && now - reading.at <= staleAfterMs;
  // Elavult értékkel nem számolunk: az elérhetetlen mérő 0 W-ot ad.
  const power = online ? roundPhases(reading.power) : zeroPhases();
  const node: EnergyNode = {
    id: meter.id,
    name: meter.name,
    kind,
    meterType: meter.type,
    phases: meter.phases,
    phase: meter.phase,
    icon: meter.icon,
    power,
    total: round1(sumPhases(power)),
    online,
    updatedAt: reading ? new Date(reading.at).toISOString() : null,
  };
  if (meter.type === 'fronius-gen24')
    node.inverter =
      online && reading.inverter
        ? reading.inverter
        : { pv: null, battery: null, soc: null };
  return node;
}

/**
 * Pillanatkép az energiamérlegből, fázisonként:
 *   ház = hálózat (ha van) + források,  nem mért = max(0, ház − mért fogyasztók).
 */
export function buildSnapshot(
  config: EnergyConfig,
  readings: ReadonlyMap<string, MeterReading>,
  now: number,
  mqttConnected: boolean,
): EnergySnapshot {
  const node = (meter: MeterConfig, kind: NodeKind) =>
    toNode(
      meter,
      kind,
      readings.get(meter.id),
      now,
      meter.staleAfterMs ?? config.staleAfterMs,
    );

  // Szigetüzemben nincs hálózati mérő: a ház fogyasztása a források összege.
  const grid = config.grid ? node(config.grid, 'grid') : null;
  const sources = config.sources.map((m) => node(m, 'source'));
  const consumers = config.consumers.map((m) => node(m, 'consumer'));

  const house = zeroPhases();
  if (grid) addInto(house, grid.power);
  for (const source of sources) addInto(house, source.power);

  const rest = [...house] as PhaseValues;
  for (const consumer of consumers) addInto(rest, consumer.power, -1);

  // A mérési pontatlanságból adódó negatív eltérést nem mutatjuk.
  const restPower = roundPhases(rest.map((v) => Math.max(0, v)) as PhaseValues);
  const housePower = roundPhases(house);
  const anyMeasured = (grid?.online ?? false) || sources.some((s) => s.online);

  return {
    ts: new Date(now).toISOString(),
    mqttConnected,
    grid,
    sources,
    consumers,
    rest: {
      id: REST_NODE_ID,
      name: 'Egyéb (nem mért)',
      kind: 'rest',
      meterType: null,
      phases: 3,
      phase: null,
      icon: null,
      power: restPower,
      total: round1(sumPhases(restPower)),
      online: anyMeasured,
      updatedAt: null,
    },
    house: { power: housePower, total: round1(sumPhases(housePower)) },
  };
}
