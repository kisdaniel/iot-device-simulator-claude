import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type Server as HttpServer,
} from 'node:http';
import {
  createServer as createNetServer,
  type Server as NetServer,
  type AddressInfo,
} from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  EnergySnapshot,
  EnergySummary,
  EnergyWsMessage,
} from '@energy-monitor/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Aedes } from 'aedes';
import { connect, type MqttClient } from 'mqtt';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { EnergyHistoryService } from '../src/history/energy-history.service.js';

const fixture = (name: string) =>
  readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

/** Ál-Fronius Solar API a valódi eszközről rögzített válaszokkal. */
function startFronius(): Promise<HttpServer> {
  const server = createHttpServer((req, res) => {
    const url = req.url ?? '';
    const body = url.includes('GetMeterRealtimeData')
      ? fixture('fronius-meter-system.json')
      : url.includes('GetPowerFlowRealtimeData')
        ? fixture('fronius-powerflow.json')
        : url.includes('3PInverterData')
          ? fixture('fronius-inverter-3p.json')
          : null;
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(body ?? '{}');
  });
  return new Promise((ok) => server.listen(0, () => ok(server)));
}

async function waitFor<T>(
  probe: () => T | undefined | false | Promise<T | undefined | false>,
  timeoutMs = 5000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Időtúllépés');
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('Energiamonitor (e2e)', () => {
  let aedes: Aedes;
  let mqttServer: NetServer;
  let fronius: HttpServer;
  let app: INestApplication;
  let device: MqttClient;
  let baseUrl: string;

  beforeAll(async () => {
    aedes = await Aedes.createBroker();
    mqttServer = createNetServer(aedes.handle);
    await new Promise<void>((ok) => mqttServer.listen(0, ok));
    const mqttPort = (mqttServer.address() as AddressInfo).port;
    fronius = await startFronius();
    const froniusPort = (fronius.address() as AddressInfo).port;

    const dir = mkdtempSync(join(tmpdir(), 'energy-'));
    const configFile = join(dir, 'energy.yaml');
    writeFileSync(
      configFile,
      `
mqtt: { url: "mqtt://localhost:${mqttPort}", clientId: e2e-monitor }
publishIntervalMs: 100
shellyPollIntervalMs: 0
tasmotaPollIntervalMs: 200
grid: { id: main, name: Főmérő, type: fronius-meter, host: "http://localhost:${froniusPort}", pollIntervalMs: 500 }
sources:
  - { id: inverter, name: GEN24, type: fronius-gen24, host: "http://localhost:${froniusPort}", pollIntervalMs: 500 }
consumers:
  - { id: boiler, name: Bojler, type: shelly-gen2, phase: L1, topicPrefix: shelly1pmg3-test, component: "switch:0" }
  - { id: hp, name: Hőszivattyú, type: shelly-3em-gen3, topicPrefix: shelly3em63g3-test }
  - { id: plug, name: Gen1 dugalj, type: shelly-gen1, phase: L2, topicPrefix: shellies/shelly-power-1 }
  - { id: pow, name: Tasmota, type: tasmota, phase: L3, topic: tasmota_E2E }
`,
    );
    process.env.ENERGY_CONFIG = configFile;
    process.env.DATA_DIR = ':memory:';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', 'localhost');

    device = connect(`mqtt://localhost:${mqttPort}`, {
      clientId: 'e2e-device',
    });
    await new Promise<void>((ok) => device.once('connect', () => ok()));
  });

  afterAll(async () => {
    await device?.endAsync();
    await app?.close();
    await new Promise<void>((ok) => fronius?.close(() => ok()));
    await new Promise<void>((ok) => aedes?.close(() => ok()));
    await new Promise<void>((ok) => mqttServer?.close(() => ok()));
  });

  const snapshot = async (): Promise<EnergySnapshot> =>
    (await fetch(`${baseUrl}/api/snapshot`)).json();

  it('a Fronius mérőt és invertert REST-en olvassa', async () => {
    const snap = await waitFor(async () => {
      const s = await snapshot();
      return s.grid!.online && s.sources[0].online ? s : undefined;
    });
    expect(snap.grid!.power).toEqual([792.7, 387.3, -54.7]);
    expect(snap.sources[0].total).toBeCloseTo(1850, 0);
    expect(snap.sources[0].inverter).toEqual({
      pv: 2150,
      battery: -250,
      soc: 76.5,
    });
  });

  it('a Shelly állapotüzenetét és NotifyStatus értesítését feldolgozza', async () => {
    device.publish(
      'shelly1pmg3-test/status/switch:0',
      JSON.stringify({ id: 0, output: true, apower: 1200.5, voltage: 230 }),
    );
    device.publish(
      'shelly3em63g3-test/events/rpc',
      JSON.stringify({
        src: 'shelly3em63g3-test',
        method: 'NotifyStatus',
        params: {
          ts: 1,
          'em:0': {
            id: 0,
            a_act_power: 300,
            b_act_power: 310,
            c_act_power: 320,
          },
        },
      }),
    );
    device.publish('shellies/shelly-power-1/relay/0/power', '63.84');
    device.publish('shellies/shelly-power-1/relay/0', 'on');
    const snap = await waitFor(async () => {
      const s = await snapshot();
      return s.consumers.filter((c) => c.id !== 'pow').every((c) => c.online)
        ? s
        : undefined;
    });
    expect(snap.consumers[2].power).toEqual([0, 63.8, 0]);
    expect(snap.consumers[0].power).toEqual([1200.5, 0, 0]);
    expect(snap.consumers[1].power).toEqual([300, 310, 320]);
    // ház = hálózat + inverter; egyéb = max(0, ház − fogyasztók)
    const house = snap.house.power;
    expect(snap.rest.power).toEqual(
      house.map((v, i) =>
        Math.max(0, Math.round((v - [1500.5, 373.8, 320][i]) * 10) / 10),
      ),
    );
  });

  it('a WebSocketen csatlakozáskor és utána folyamatosan küldi a pillanatképet', async () => {
    const ws = new WebSocket(`${baseUrl.replace('http', 'ws')}/ws`);
    const messages: EnergyWsMessage[] = [];
    ws.on('message', (data: Buffer) =>
      messages.push(JSON.parse(data.toString('utf8'))),
    );
    await waitFor(() => messages.length >= 3);
    ws.close();
    expect(messages[0].type).toBe('snapshot');
    expect(messages[0].data.mqttConnected).toBe(true);
    expect(messages[0].data.consumers.map((c) => c.id)).toEqual([
      'boiler',
      'hp',
      'plug',
      'pow',
    ]);
  });
  it('a Tasmota eszközt "Status 10" paranccsal kérdezi le, és a válaszát feldolgozza', async () => {
    const commands: string[] = [];
    device.on('message', (topic, payload) => {
      if (topic !== 'cmnd/tasmota_E2E/Status') return;
      commands.push(payload.toString());
      device.publish(
        'stat/tasmota_E2E/STATUS10',
        JSON.stringify({
          StatusSNS: { Time: 'x', ENERGY: { Power: 87, Voltage: 230 } },
        }),
      );
    });
    await device.subscribeAsync('cmnd/tasmota_E2E/Status');
    const snap = await waitFor(async () => {
      const s = await snapshot();
      const pow = s.consumers.find((c) => c.id === 'pow');
      return pow?.online ? s : undefined;
    });
    expect(commands[0]).toBe('10');
    expect(snap.consumers.find((c) => c.id === 'pow')?.power).toEqual([
      0, 0, 87,
    ]);
  });

  it('az energiát óránként gyűjti, és időszakonként lekérdezhető', async () => {
    const history = app.get(EnergyHistoryService);
    const t = Date.now();
    history.sample(t);
    history.sample(t + 9000);
    history.flush(); // egy része már az adatbázisból jön
    history.sample(t + 18000);
    const summary = (await (
      await fetch(`${baseUrl}/api/energy?period=day`)
    ).json()) as EnergySummary;
    expect(summary.period).toBe('day');
    expect(Date.parse(summary.from)).toBeLessThanOrEqual(t);
    // Főmérő: L1/L2 vételezés, L3 betáplálás (a valódi Fronius válasz szerint).
    expect(summary.nodes.main.pos[0]).toBeGreaterThan(0);
    expect(summary.nodes.main.neg[2]).toBeGreaterThan(0);
    expect(summary.nodes['inverter-pv'].posSum).toBeGreaterThan(0);
    expect(summary.nodes['inverter-battery'].negSum).toBeGreaterThan(0);
    expect(summary.nodes.boiler.posSum).toBeGreaterThan(0);

    const bad = await fetch(`${baseUrl}/api/energy?period=decade`);
    expect(bad.status).toBe(400);
  });
});
