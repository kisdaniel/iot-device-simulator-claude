import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnergyConfig } from '../../config/energy-config.js';
import { EnergyState } from '../../energy/energy-state.service.js';
import { parseInverterPhaseWeights } from './fronius-parser.js';
import { FroniusService } from './fronius.service.js';

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../test/fixtures', name),
      'utf8',
    ),
  );

function setup(inverter: Record<string, unknown>) {
  const config = parseEnergyConfig({
    grid: {
      id: 'main',
      type: 'fronius-meter',
      host: 'http://inv',
      pollIntervalMs: 3000,
    },
    sources: [
      { id: 'inv', type: 'fronius-gen24', host: 'http://inv', ...inverter },
    ],
  });
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    const body = url.includes('GetMeterRealtimeData')
      ? fixture('fronius-meter-system.json')
      : url.includes('3PInverterData')
        ? fixture('fronius-inverter-3p.json')
        : fixture('fronius-powerflow.json');
    return { ok: true, status: 200, json: async () => body };
  });
  const state = new EnergyState(config);
  const service = new FroniusService(config, state);
  const count = (part: string) => calls.filter((c) => c.includes(part)).length;
  return { service, state, count };
}

/** Az időzítők és a függő promise-ok lefuttatása a megadott ideig. */
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('FroniusService időzítés', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('eszközönként a konfigurált időközzel kérdez le, a fázisarányt külön időközzel', async () => {
    const { service, state, count } = setup({
      pollIntervalMs: 2000,
      phaseWeightsIntervalMs: 5000,
    });
    service.onApplicationBootstrap();
    await advance(6000);
    service.onApplicationShutdown();

    expect(count('GetPowerFlowRealtimeData')).toBe(4); // 0, 2, 4, 6 s
    expect(count('3PInverterData')).toBe(2); // 0 és 6 s
    expect(count('GetMeterRealtimeData')).toBe(3); // 0, 3, 6 s
    const w = parseInverterPhaseWeights(fixture('fronius-inverter-3p.json'))!;
    expect(state.reading('inv')?.power[0]).toBeCloseTo(
      (1850 * w[0]) / (w[0] + w[1] + w[2]),
      3,
    );
  });

  it('phaseWeightsIntervalMs: 0 esetén nincs fázisarány-lekérdezés, egyenlő az elosztás', async () => {
    const { service, state, count } = setup({
      pollIntervalMs: 1000,
      phaseWeightsIntervalMs: 0,
    });
    service.onApplicationBootstrap();
    await advance(3000);
    service.onApplicationShutdown();

    expect(count('3PInverterData')).toBe(0);
    expect(state.reading('inv')?.power).toEqual([1850 / 3, 1850 / 3, 1850 / 3]);
  });
});
