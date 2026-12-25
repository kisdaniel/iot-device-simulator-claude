import { ConfigValidationError, parseEnergyConfig } from './energy-config.js';

const valid = {
  mqtt: { url: 'mqtt://broker:1883', clientId: 'em' },
  grid: { id: 'main', type: 'fronius-meter', host: 'http://192.168.1.101/' },
  sources: [{ id: 'inv', type: 'fronius-gen24', host: 'http://192.168.1.101' }],
  consumers: [
    {
      id: 'boiler',
      type: 'shelly-gen2',
      phase: 'L3',
      topicPrefix: 'shelly1pmg3-x',
    },
    { id: 'hp', type: 'shelly-3em-gen3', topicPrefix: 'shelly3em63g3-x' },
  ],
};

function problems(value: unknown): string[] {
  try {
    parseEnergyConfig(value);
  } catch (err) {
    if (err instanceof ConfigValidationError) return err.problems;
    throw err;
  }
  return [];
}

describe('parseEnergyConfig', () => {
  it('alapértékekkel tölti ki a hiányzó mezőket', () => {
    const config = parseEnergyConfig(valid);
    expect(config.publishIntervalMs).toBe(1000);
    expect(config.grid).toMatchObject({
      phases: 3,
      phase: null,
      deviceId: 0,
      host: 'http://192.168.1.101',
      pollIntervalMs: 2000,
    });
    expect(config.sources[0]).toMatchObject({
      deviceId: 1,
      phases: 3,
      pollIntervalMs: 2000,
      phaseWeightsIntervalMs: 20_000,
    });
    expect(config.consumers[0]).toMatchObject({
      phases: 1,
      phase: 'L3',
      component: 'switch:0',
      name: 'boiler',
    });
    expect(config.consumers[1]).toMatchObject({
      phases: 3,
      profile: 'triphase',
    });
  });

  it('minden hibát egyszerre, a mérő és a mező megnevezésével jelez', () => {
    const result = problems({
      ...valid,
      grid: { id: 'main', type: 'fronius-gen24', host: 'x' },
      consumers: [
        {
          id: 'a',
          type: 'shelly-gen2',
          phases: 3,
          topicPrefix: 'p',
          component: 'light:0',
        },
        { id: 'a', type: 'fronius-meter', host: 'http://h' },
        { id: 'rest', type: 'shelly-gen2', topicPrefix: 'q', phase: 'L4' },
      ],
      sources: [{ id: 'pv', type: 'shelly-gen2', topicPrefix: 'r' }],
    });
    expect(result).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^grid\.type:/),
        expect.stringMatching(/^consumers\[0\]\.phases:/),
        expect.stringMatching(/^consumers\[0\]\.component:/),
        expect.stringMatching(/^consumers\[1\]\.type:/),
        expect.stringMatching(/^consumers\[2\]\.id: a "rest"/),
        expect.stringMatching(/^consumers\[2\]\.phase:/),
        expect.stringMatching(/"a" azonosító többször/),
        expect.stringMatching(/^sources\[0\]\.type:/),
      ]),
    );
  });

  it('a Fronius lekérdezések időzítése a konfigurációból jön, tartományellenőrzéssel', () => {
    const config = parseEnergyConfig({
      ...valid,
      sources: [
        {
          id: 'inv',
          type: 'fronius-gen24',
          host: 'http://h',
          pollIntervalMs: 5000,
          timeoutMs: 3000,
          phaseWeightsIntervalMs: 0,
        },
      ],
    });
    expect(config.sources[0]).toMatchObject({
      pollIntervalMs: 5000,
      timeoutMs: 3000,
      phaseWeightsIntervalMs: 0,
    });
    expect(
      problems({
        ...valid,
        sources: [
          {
            id: 'inv',
            type: 'fronius-gen24',
            host: 'http://h',
            pollIntervalMs: 100,
            phaseWeightsIntervalMs: -1,
          },
        ],
      }),
    ).toEqual([
      expect.stringMatching(/^sources\[0\]\.pollIntervalMs: 500 és 600000/),
      expect.stringMatching(
        /^sources\[0\]\.phaseWeightsIntervalMs: 0 és 3600000/,
      ),
    ]);
  });

  it('phaseMap: háromfázisú mérőn az L1, L2, L3 egy sorrendje', () => {
    const config = parseEnergyConfig({
      ...valid,
      grid: { ...valid.grid, phaseMap: ['L2', 'L3', 'L1'] },
    });
    expect(config.grid!.phaseMap).toEqual(['L2', 'L3', 'L1']);
    expect(config.consumers[0].phaseMap).toBeNull();
    expect(
      problems({
        ...valid,
        grid: { ...valid.grid, phaseMap: ['L1', 'L1', 'L2'] },
        consumers: [
          {
            id: 'b',
            type: 'shelly-gen2',
            topicPrefix: 'x',
            phaseMap: ['L1', 'L2', 'L3'],
          },
        ],
      }),
    ).toEqual([
      expect.stringMatching(/^grid\.phaseMap: az L1, L2, L3 egy sorrendje/),
      expect.stringMatching(/^consumers\[0\]\.phaseMap: csak háromfázisú/),
    ]);
  });

  it('tasmota: alapértékek és a FullTopic ellenőrzése', () => {
    const config = parseEnergyConfig({
      ...valid,
      consumers: [
        { id: 't', type: 'tasmota', topic: 'tasmota_BE54DC', phase: 'L2' },
      ],
    });
    expect(config.consumers[0]).toMatchObject({
      phases: 1,
      phase: 'L2',
      fullTopic: '%prefix%/%topic%/',
      channel: 0,
    });
    expect(config.tasmotaPollIntervalMs).toBe(10_000);
    expect(
      problems({
        ...valid,
        consumers: [
          { id: 't', type: 'tasmota', topic: 'x', fullTopic: 'home/%topic%' },
        ],
      }),
    ).toEqual([expect.stringMatching(/^consumers\[0\]\.fullTopic:/)]);
  });

  it('shelly-gen2: a cover:N komponenst is elfogadja (2PM redőnymódban)', () => {
    const config = parseEnergyConfig({
      ...valid,
      consumers: [
        {
          id: 'blind',
          type: 'shelly-gen2',
          topicPrefix: 'shellyplus2pm-x',
          component: 'cover:0',
        },
      ],
    });
    expect(config.consumers[0]).toMatchObject({ component: 'cover:0' });
    expect(
      problems({
        ...valid,
        consumers: [
          {
            id: 'l',
            type: 'shelly-gen2',
            topicPrefix: 'x',
            component: 'light:0',
          },
        ],
      }),
    ).toEqual([expect.stringMatching(/switch:N, cover:N, pm1:N vagy em1:N/)]);
  });

  it('icon: beépített név vagy bi-… Bootstrap Icons név', () => {
    const config = parseEnergyConfig({
      ...valid,
      consumers: [
        { id: 'a', type: 'shelly-gen2', topicPrefix: 'x', icon: 'mosogep' },
        { id: 'b', type: 'shelly-gen2', topicPrefix: 'y', icon: 'bi-cup-hot' },
        { id: 'c', type: 'shelly-gen2', topicPrefix: 'z' },
      ],
    });
    expect(config.consumers.map((c) => c.icon)).toEqual([
      'mosogep',
      'bi-cup-hot',
      null,
    ]);
    expect(
      problems({
        ...valid,
        consumers: [
          { id: 'a', type: 'shelly-gen2', topicPrefix: 'x', icon: 'mosógép' },
        ],
      }),
    ).toEqual([
      expect.stringMatching(
        /^consumers\[0\]\.icon: beépített név \(klima, hoszivattyu/,
      ),
    ]);
  });

  it('grid nélkül (szigetüzem) legalább egy áramforrás kell', () => {
    expect(problems({ mqtt: {} })).toEqual([
      expect.stringMatching(
        /^grid: a központi mérő hiányzik, és áramforrás sincs/,
      ),
    ]);
    const island = parseEnergyConfig({
      sources: [{ id: 'inv', type: 'fronius-gen24', host: 'http://h' }],
    });
    expect(island.grid).toBeNull();
  });
});
