import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { emptyTotals, type EnergyTotals } from '@energy-monitor/shared';
import Database from 'better-sqlite3';
import type { HourlyBuckets } from './accumulator.js';

export const DATABASE_FILE = 'energy.sqlite';

/** Az adatbázis helye; a ":memory:" memóriabeli adatbázist ad (tesztekhez). */
export function databasePath(dataDir: string): string {
  if (dataDir === ':memory:') return ':memory:';
  mkdirSync(dataDir, { recursive: true });
  return join(dataDir, DATABASE_FILE);
}

/** Egy összesítés mezői az adatbázisban (metric oszlop). */
const METRICS = [
  'pos:L1',
  'pos:L2',
  'pos:L3',
  'neg:L1',
  'neg:L2',
  'neg:L3',
  'pos:sum',
  'neg:sum',
] as const;
type Metric = (typeof METRICS)[number];

function metricValues(t: EnergyTotals): [Metric, number][] {
  return [
    ['pos:L1', t.pos[0]],
    ['pos:L2', t.pos[1]],
    ['pos:L3', t.pos[2]],
    ['neg:L1', t.neg[0]],
    ['neg:L2', t.neg[1]],
    ['neg:L3', t.neg[2]],
    ['pos:sum', t.posSum],
    ['neg:sum', t.negSum],
  ];
}

function applyMetric(t: EnergyTotals, metric: string, wh: number): void {
  const [sign, phase] = metric.split(':');
  const target = sign === 'pos' ? t.pos : t.neg;
  if (phase === 'sum') {
    if (sign === 'pos') t.posSum += wh;
    else t.negSum += wh;
  } else {
    const i = Number(phase.slice(1)) - 1;
    if (i >= 0 && i < 3) target[i] += wh;
  }
}

/**
 * Óránkénti energia (Wh) SQLite-ban: egy sor = óra × csomópont × mező.
 * Az írás hozzáad a meglévő értékhez, így a részletekben kiírt óra is pontos.
 */
export class EnergyStore {
  private readonly db: Database.Database;
  private readonly upsert: Database.Statement<[number, string, string, number]>;
  private readonly range: Database.Statement<
    [number, number],
    { node: string; metric: string; wh: number }
  >;

  constructor(file: string) {
    this.db = new Database(file);
    if (file !== ':memory:') this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS energy_hourly (
        hour   INTEGER NOT NULL, -- az óra kezdete, Unix ms (UTC)
        node   TEXT    NOT NULL, -- csomópont-azonosító
        metric TEXT    NOT NULL, -- pos:L1..L3, neg:L1..L3, pos:sum, neg:sum
        wh     REAL    NOT NULL,
        PRIMARY KEY (hour, node, metric)
      ) WITHOUT ROWID;
    `);
    this.upsert = this.db.prepare(
      `INSERT INTO energy_hourly (hour, node, metric, wh) VALUES (?, ?, ?, ?)
       ON CONFLICT (hour, node, metric) DO UPDATE SET wh = wh + excluded.wh`,
    );
    this.range = this.db.prepare(
      `SELECT node, metric, SUM(wh) AS wh FROM energy_hourly
       WHERE hour >= ? AND hour < ? GROUP BY node, metric`,
    );
  }

  /** A gyűjtött órák hozzáadása, egy tranzakcióban. */
  add(buckets: HourlyBuckets): void {
    const write = this.db.transaction((data: HourlyBuckets) => {
      for (const [hour, nodes] of data)
        for (const [node, totals] of nodes)
          for (const [metric, wh] of metricValues(totals))
            if (wh !== 0) this.upsert.run(hour, node, metric, wh);
    });
    write(buckets);
  }

  /** Összesítés csomópontonként a [from, to) órákra (az órák kezdete szerint). */
  sum(from: number, to: number): Map<string, EnergyTotals> {
    const result = new Map<string, EnergyTotals>();
    for (const row of this.range.all(from, to)) {
      let totals = result.get(row.node);
      if (!totals) result.set(row.node, (totals = emptyTotals()));
      applyMetric(totals, row.metric, row.wh);
    }
    return result;
  }

  close(): void {
    this.db.close();
  }
}
