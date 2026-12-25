import {
  batteryNodeId,
  type EnergyNode,
  type EnergySnapshot,
  type EnergyTotals,
  emptyTotals,
  HOUSE_NODE_ID,
  type PhaseValues,
  pvNodeId,
  sumPhases,
} from '@energy-monitor/shared';

export const HOUR_MS = 3_600_000;

/** Óra kezdete → csomópont → energia (Wh). */
export type HourlyBuckets = Map<number, Map<string, EnergyTotals>>;

export function hourStart(ms: number): number {
  return Math.floor(ms / HOUR_MS) * HOUR_MS;
}

/** Két összesítés összeadása (a célba). */
export function addTotals(target: EnergyTotals, add: EnergyTotals): void {
  for (let i = 0; i < 3; i++) {
    target.pos[i] += add.pos[i];
    target.neg[i] += add.neg[i];
  }
  target.posSum += add.posSum;
  target.negSum += add.negSum;
}

/**
 * Teljesítményből energia: a pillanatkép teljesítményeit szorozza az előző
 * minta óta eltelt idővel, és óránként, csomópontonként gyűjti (Wh).
 */
export class EnergyAccumulator {
  private buckets: HourlyBuckets = new Map();
  private lastAt: number | null = null;

  /** @param maxGapMs ennél hosszabb kihagyást (pl. leállás) nem integrál. */
  constructor(private readonly maxGapMs: number) {}

  sample(snapshot: EnergySnapshot, now: number): void {
    const previous = this.lastAt;
    this.lastAt = now;
    if (previous === null) return;
    const dt = now - previous;
    if (dt <= 0 || dt > this.maxGapMs) return;
    const hours = dt / HOUR_MS;
    const hour = hourStart(now);

    const add = (id: string, phases: PhaseValues | null, sum: number) => {
      let bucket = this.buckets.get(hour);
      if (!bucket) this.buckets.set(hour, (bucket = new Map()));
      let totals = bucket.get(id);
      if (!totals) bucket.set(id, (totals = emptyTotals()));
      if (phases) {
        for (let i = 0; i < 3; i++) {
          const wh = phases[i] * hours;
          if (wh > 0) totals.pos[i] += wh;
          else totals.neg[i] -= wh;
        }
      }
      const wh = sum * hours;
      if (wh > 0) totals.posSum += wh;
      else totals.negSum -= wh;
    };
    const node = (n: EnergyNode) => {
      if (n.online) add(n.id, n.power, sumPhases(n.power));
    };

    if (snapshot.grid) node(snapshot.grid);
    snapshot.consumers.forEach(node);
    for (const source of snapshot.sources) {
      node(source);
      if (!source.online || !source.inverter) continue;
      if (source.inverter.pv !== null)
        add(pvNodeId(source.id), null, source.inverter.pv);
      if (source.inverter.battery !== null)
        add(batteryNodeId(source.id), null, source.inverter.battery);
    }
    // A számolt csomópontok csak teljes mérlegnél értelmesek.
    const gridOk = snapshot.grid
      ? snapshot.grid.online
      : snapshot.sources.length > 0;
    if (gridOk && snapshot.sources.every((s) => s.online)) {
      add(HOUSE_NODE_ID, snapshot.house.power, snapshot.house.total);
      add(snapshot.rest.id, snapshot.rest.power, snapshot.rest.total);
    }
  }

  /** A még ki nem írt értékek (másolat nélkül; csak olvasásra). */
  pending(): HourlyBuckets {
    return this.buckets;
  }

  /** Átadja és törli a gyűjtött értékeket (adatbázisba íráshoz). */
  drain(): HourlyBuckets {
    const drained = this.buckets;
    this.buckets = new Map();
    return drained;
  }

  /** Sikertelen írás után visszateszi az értékeket. */
  restore(buckets: HourlyBuckets): void {
    for (const [hour, nodes] of buckets) {
      let bucket = this.buckets.get(hour);
      if (!bucket) this.buckets.set(hour, (bucket = new Map()));
      for (const [id, totals] of nodes) {
        const existing = bucket.get(id);
        if (existing) addTotals(existing, totals);
        else bucket.set(id, totals);
      }
    }
  }
}
