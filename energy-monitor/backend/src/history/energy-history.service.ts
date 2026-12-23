import {
  type EnergyPeriod,
  type EnergySummary,
  type EnergyTotals,
  emptyTotals,
} from '@energy-monitor/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_ENV, ENERGY_CONFIG } from '../config/config.module.js';
import type { EnergyConfig } from '../config/energy-config.js';
import type { AppEnv } from '../config/env.js';
import { EnergyState } from '../energy/energy-state.service.js';
import { round1 } from '../meters/meter-reading.js';
import {
  addTotals,
  EnergyAccumulator,
  hourStart,
  HOUR_MS,
} from './accumulator.js';
import { databasePath, EnergyStore } from './energy-store.js';
import { periodStart } from './periods.js';

function roundTotals(t: EnergyTotals): EnergyTotals {
  return {
    pos: t.pos.map(round1) as EnergyTotals['pos'],
    neg: t.neg.map(round1) as EnergyTotals['neg'],
    posSum: round1(t.posSum),
    negSum: round1(t.negSum),
  };
}

/**
 * Energiaösszesítés: mintavétel a pillanatképekből, óránkénti gyűjtés,
 * időszakos kiírás SQLite-ba, és időszakonkénti lekérdezés.
 */
@Injectable()
export class EnergyHistoryService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(EnergyHistoryService.name);
  private readonly accumulator: EnergyAccumulator;
  private store: EnergyStore | null = null;
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @Inject(ENERGY_CONFIG) private readonly config: EnergyConfig,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly state: EnergyState,
  ) {
    const { sampleIntervalMs } = config.energy;
    this.accumulator = new EnergyAccumulator(
      Math.max(10 * sampleIntervalMs, 10_000),
    );
  }

  get enabled(): boolean {
    return this.config.energy.enabled;
  }

  onApplicationBootstrap(): void {
    if (!this.enabled) return;
    const file = databasePath(this.env.dataDir);
    this.store = new EnergyStore(file);
    this.logger.log(
      `Energiaösszesítés: ${file}, időzóna: ${this.config.energy.timeZone}`,
    );
    const { sampleIntervalMs, flushIntervalMs } = this.config.energy;
    this.timers.push(setInterval(() => this.sample(), sampleIntervalMs));
    this.timers.push(setInterval(() => this.flush(), flushIntervalMs));
  }

  onApplicationShutdown(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.flush();
    this.store?.close();
    this.store = null;
  }

  /** Egy minta a mostani pillanatképből; a tesztek közvetlenül is hívhatják. */
  sample(now = Date.now()): void {
    this.accumulator.sample(this.state.snapshot(now), now);
  }

  /** A gyűjtött értékek kiírása; hibánál megtartja őket a következő próbáig. */
  flush(): void {
    if (!this.store) return;
    const buckets = this.accumulator.drain();
    if (buckets.size === 0) return;
    try {
      this.store.add(buckets);
    } catch (err) {
      this.accumulator.restore(buckets);
      this.logger.warn(
        `Az energiaadatok kiírása sikertelen: ${(err as Error).message}`,
      );
    }
  }

  /** Az aktuális időszak összesítése (az adatbázis és a még ki nem írt értékek). */
  summary(period: EnergyPeriod, now = Date.now()): EnergySummary {
    const timeZone = this.config.energy.timeZone;
    const from = periodStart(period, now, timeZone);
    const to = hourStart(now) + HOUR_MS;
    const nodes = this.store?.sum(from, to) ?? new Map<string, EnergyTotals>();
    for (const [hour, bucket] of this.accumulator.pending()) {
      if (hour < from || hour >= to) continue;
      for (const [id, totals] of bucket) {
        let target = nodes.get(id);
        if (!target) nodes.set(id, (target = emptyTotals()));
        addTotals(target, totals);
      }
    }
    return {
      period,
      from: new Date(from).toISOString(),
      to: new Date(now).toISOString(),
      timeZone,
      nodes: Object.fromEntries(
        [...nodes].map(([id, t]) => [id, roundTotals(t)]),
      ),
    };
  }
}
