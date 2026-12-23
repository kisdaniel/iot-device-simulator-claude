import { periodStart } from './periods.js';

const TZ = 'Europe/Budapest';
const iso = (ms: number) => new Date(ms).toISOString();

describe('periodStart (Europe/Budapest)', () => {
  // 2026-12-23 (szerda) 13:24 helyi idő = 12:24 UTC (téli idő, UTC+1)
  const now = Date.parse('2026-12-23T12:24:00Z');

  it('óra, nap, hét (hétfőtől), hónap, év kezdete helyi idő szerint', () => {
    expect(iso(periodStart('hour', now, TZ))).toBe('2026-12-23T12:00:00.000Z');
    expect(iso(periodStart('day', now, TZ))).toBe('2026-12-22T23:00:00.000Z');
    expect(iso(periodStart('week', now, TZ))).toBe('2026-12-20T23:00:00.000Z'); // hétfő, dec. 21.
    expect(iso(periodStart('month', now, TZ))).toBe('2026-11-30T23:00:00.000Z');
    expect(iso(periodStart('year', now, TZ))).toBe('2025-12-31T23:00:00.000Z');
  });

  it('nyári időszámításban UTC+2, és a hét hónaphatáron is átnyúlhat', () => {
    const summer = Date.parse('2026-07-01T10:00:00Z'); // szerda
    expect(iso(periodStart('day', summer, TZ))).toBe(
      '2026-06-30T22:00:00.000Z',
    );
    expect(iso(periodStart('week', summer, TZ))).toBe(
      '2026-06-28T22:00:00.000Z',
    ); // hétfő, jún. 29.
    expect(iso(periodStart('year', summer, TZ))).toBe(
      '2025-12-31T23:00:00.000Z',
    );
  });

  it('vasárnap a hét hétfőn kezdődik', () => {
    const sunday = Date.parse('2026-12-27T20:00:00Z');
    expect(iso(periodStart('week', sunday, TZ))).toBe(
      '2026-12-20T23:00:00.000Z',
    );
  });
});
