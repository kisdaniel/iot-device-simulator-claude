import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DeviceView } from '@iot-sim/shared';
import type { INestApplication } from '@nestjs/common';
import { connectAsync, type MqttClient } from 'mqtt';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { MqttGateway } from '../src/mqtt/mqtt-gateway.service.js';
import { createApp, TestBroker, waitFor } from './helpers.js';

const MAC = 'a0b1c2d3e4f5';
const ID = `shelly3em63g3-${MAC}`;

describe('Shelly 3EM-63 Gen3 (e2e)', () => {
  let broker: TestBroker;
  let app: INestApplication<App>;
  let control: MqttClient;
  let inbox: Array<{ topic: string; payload: string }>;

  async function startApp(env: Record<string, string> = {}): Promise<void> {
    app = await createApp({ MQTT_URL: broker.url, ...env });
    const gateway = app.get(MqttGateway);
    await waitFor(() => gateway.isConnected, 'a közös kapcsolat felépül');
  }

  async function createMeter(extra: object = {}): Promise<DeviceView> {
    const res = await request(app.getHttpServer())
      .post('/api/devices')
      .send({
        name: 'Főmérő',
        type: 'shelly-3em-63',
        shelly: { generation: 3, mac: MAC, ...extra },
      })
      .expect(201);
    return res.body as DeviceView;
  }

  async function rpc(method: string, params?: object): Promise<any> {
    const id = Math.floor(Math.random() * 1e9);
    await control.publishAsync(
      `${ID}/rpc`,
      JSON.stringify({ id, src: 'teszt', method, params }),
    );
    let response: any;
    await waitFor(() => {
      response = inbox
        .filter((m) => m.topic === 'teszt/rpc')
        .map((m) => JSON.parse(m.payload))
        .find((r) => r.id === id);
      return response !== undefined;
    }, `válasz a(z) ${method} hívásra`);
    return response;
  }

  beforeEach(async () => {
    broker = await new TestBroker().start();
    control = await connectAsync(broker.url);
    inbox = [];
    control.on('message', (topic, payload) =>
      inbox.push({ topic, payload: payload.toString() }),
    );
    await control.subscribeAsync(['teszt/rpc']);
  });

  afterEach(async () => {
    await control.endAsync(true);
    await app?.close();
    await broker.stop();
  });

  it('felvételkor három csatornával, kapcsoló nélkül jön létre, és közzéteszi az em:0-t', async () => {
    await startApp();
    const device = await createMeter();
    expect(device).toMatchObject({
      type: 'shelly-3em-63',
      shelly: { generation: 3, deviceId: ID, emProfile: 'triphase' },
      switches: [],
      channels: [{ index: 0 }, { index: 1 }, { index: 2 }],
    });
    await waitFor(
      () => broker.last(`${ID}/status/em:0`) !== undefined,
      'em:0 állapot',
    );
    expect(JSON.parse(broker.last(`${ID}/status/emdata:0`)!)).toMatchObject({
      total_act: 0,
      total_act_ret: 0,
    });

    const info = await rpc('Shelly.GetDeviceInfo');
    expect(info.result).toMatchObject({
      id: ID,
      model: 'S3EM-003CXCEU63',
      gen: 3,
    });
  });

  it('a felületen megadott fázisteljesítmény NotifyStatus-ban és RPC-n is megjelenik', async () => {
    await startApp();
    const device = await createMeter();
    const res = await request(app.getHttpServer())
      .put(`/api/devices/${device.id}/channels/2`)
      .send({ power: -54.7, voltage: 236.9, powerFactor: 0.881 })
      .expect(200);
    expect((res.body as DeviceView).channels![2]).toMatchObject({
      power: -54.7,
      voltage: 236.9,
    });

    await waitFor(() => {
      const last = broker.last(`${ID}/events/rpc`);
      return last !== undefined && last.includes('c_act_power');
    }, 'NotifyStatus a fázisváltozásról');
    const notify = JSON.parse(broker.last(`${ID}/events/rpc`)!);
    expect(notify.params['em:0']).toMatchObject({
      c_act_power: -54.7,
      c_voltage: 236.9,
      c_pf: -0.88,
    });

    const status = await rpc('EM.GetStatus', { id: 0 });
    expect(status.result).toMatchObject({
      c_act_power: -54.7,
      total_act_power: -54.7,
    });
    const full = await rpc('Shelly.GetStatus');
    expect(Object.keys(full.result)).toEqual(
      expect.arrayContaining(['em:0', 'emdata:0']),
    );
    // A kapcsoló-metódus nem létezik ezen az eszközön.
    expect((await rpc('Switch.GetStatus', { id: 0 })).error.code).toBe(-105);
    expect((await rpc('EM1.GetStatus', { id: 0 })).error.code).toBe(404);
  });

  it('monophase profilban em1:N komponensek, és a számlálók nullázhatók', async () => {
    await startApp();
    const device = await createMeter({ emProfile: 'monophase' });
    await request(app.getHttpServer())
      .put(`/api/devices/${device.id}/channels/1`)
      .send({ power: 500, energyImportWh: 1234 })
      .expect(200);
    const status = await rpc('EM1.GetStatus', { id: 1 });
    expect(status.result).toMatchObject({ id: 1, act_power: 500 });
    const data = await rpc('EM1Data.GetStatus', { id: 1 });
    expect(data.result.total_act_energy).toBeGreaterThanOrEqual(1234);

    await rpc('EM1Data.ResetCounters', { id: 1 });
    const view = (
      await request(app.getHttpServer()).get(`/api/devices/${device.id}`)
    ).body as DeviceView;
    expect(view.channels![1].energyImportWh).toBeLessThan(1);
    expect((await rpc('EM.GetStatus', { id: 0 })).error.code).toBe(404);
  });

  it('hibás beállítás: más generáció, Add-on, mérőprofil kapcsolón', async () => {
    await startApp();
    const server = app.getHttpServer();
    await request(server)
      .post('/api/devices')
      .send({ name: 'x', type: 'shelly-3em-63', shelly: { generation: 2 } })
      .expect(400);
    await request(server)
      .post('/api/devices')
      .send({
        name: 'x',
        type: 'shelly-3em-63',
        shelly: { generation: 3, addon: { enabled: true, sensorCount: 1 } },
      })
      .expect(400);
    await request(server)
      .post('/api/devices')
      .send({
        name: 'x',
        type: 'shelly-1pm',
        shelly: { generation: 3, emProfile: 'triphase' },
      })
      .expect(400);
    await request(server)
      .put('/api/devices/nincs/channels/0')
      .send({ power: 1 })
      .expect(404);
  });

  it('a csatornák állapota újraindítás után és exportban is megmarad', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'iot-sim-3em-'));
    try {
      await startApp({ DATA_DIR: dir });
      const created = await createMeter();
      await request(app.getHttpServer())
        .put(`/api/devices/${created.id}/channels/0`)
        .send({ power: 1000, energyImportWh: 5000, energyExportWh: 70 })
        .expect(200);
      await app.close();
      await startApp({ DATA_DIR: dir });
      const restored = (
        await request(app.getHttpServer()).get(`/api/devices/${created.id}`)
      ).body as DeviceView;
      expect(restored.channels![0]).toMatchObject({
        power: 1000,
        energyExportWh: 70,
      });
      expect(restored.channels![0].energyImportWh).toBeGreaterThanOrEqual(5000);
      await exportAndReimport();
    } finally {
      await app.close();
      app = undefined as unknown as INestApplication<App>;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  async function exportAndReimport(): Promise<void> {
    const exported = (
      await request(app.getHttpServer()).get('/api/config/export')
    ).body;
    expect(exported.devices[0]).toMatchObject({
      type: 'shelly-3em-63',
      shelly: { emProfile: 'triphase' },
      channels: [{ index: 0, power: 1000, energyExportWh: 70 }, {}, {}],
    });
    expect(
      exported.devices[0].channels[0].energyImportWh,
    ).toBeGreaterThanOrEqual(5000);

    // Visszatöltés cserével: ugyanaz az eszköz, változatlanul.
    const imported = await request(app.getHttpServer())
      .post('/api/config/import?mode=replace&dryRun=true')
      .send(exported)
      .expect(200);
    expect(imported.body.created).toHaveLength(0);
  }
});
