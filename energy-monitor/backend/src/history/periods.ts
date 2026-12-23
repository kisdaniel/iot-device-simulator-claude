import type { EnergyPeriod } from '@energy-monitor/shared';

interface LocalParts {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  weekday: number; // 1 = hétfő … 7 = vasárnap
}

const WEEKDAYS: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function localParts(ms: number, timeZone: string): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      weekday: 'short',
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    weekday: WEEKDAYS[parts.weekday],
  };
}

/** Az időzóna eltolása (ms) az adott pillanatban. */
function zoneOffset(ms: number, timeZone: string): number {
  const p = localParts(ms, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour);
  return wall - Math.floor(ms / 3_600_000) * 3_600_000;
}

/** Helyi falióra-idő (év, hónap, nap, óra) → UTC ms, nyári időszámítással együtt. */
export function localToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour);
  let utc = wall - zoneOffset(wall, timeZone);
  utc = wall - zoneOffset(utc, timeZone);
  return utc;
}

/** Az aktuális időszak kezdete (UTC ms) a megadott időzónában. */
export function periodStart(
  period: EnergyPeriod,
  now: number,
  timeZone: string,
): number {
  const p = localParts(now, timeZone);
  switch (period) {
    case 'hour':
      return localToUtc(p.year, p.month, p.day, p.hour, timeZone);
    case 'day':
      return localToUtc(p.year, p.month, p.day, 0, timeZone);
    case 'week': {
      // Date.UTC kezeli a hónap- és évhatárt (negatív vagy 0 nap).
      const monday = new Date(
        Date.UTC(p.year, p.month - 1, p.day - (p.weekday - 1)),
      );
      return localToUtc(
        monday.getUTCFullYear(),
        monday.getUTCMonth() + 1,
        monday.getUTCDate(),
        0,
        timeZone,
      );
    }
    case 'month':
      return localToUtc(p.year, p.month, 1, 0, timeZone);
    case 'year':
      return localToUtc(p.year, 1, 1, 0, timeZone);
  }
}
