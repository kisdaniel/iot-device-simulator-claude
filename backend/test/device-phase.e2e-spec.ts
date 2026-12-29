import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DeviceView } from '@iot-sim/shared';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { parse } from 'yaml';
import { createApp, TestBroker } from './helpers.js';

describe('Egyfázisú eszköz fázisa (e2e)', () => {
  let broker: TestBroker;
  let app: INestApplication<App>;
  let dir: string;

  const server = () => app.getHttpServer();
  const start = async () => {
    app = await createApp({ MQTT_URL: broker.url, DATA_DIR: dir });
  };

  beforeEach(async () => {
    broker = await new TestBroker().start();
    dir = mkdtempSync(join(tmpdir(), 'iot-sim-phase-'));
    await start();
  });

  afterEach(async () => {
    await app?.close();
    await broker.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('alapból L1, módosítható, újraindítás után megmarad, és az energiamonitor alapértéke', async () => {
    const created = (
      await request(server())
        .post('/api/devices')
        .send({ name: 'Bojler', type: 'shelly-1pm', shelly: { generation: 3 } })
        .expect(201)
    ).body as DeviceView;
    expect(created.phase).toBe('L1');

    const tasmota = (
      await request(server())
        .post('/api/devices')
        .send({
          name: 'Mosógép',
          type: 'tasmota',
          phase: 'L3',
          tasmota: { relayCount: 1, hasEnergy: true, sensorCount: 0 },
        })
        .expect(201)
    ).body as DeviceView;
    expect(tasmota.phase).toBe('L3');

    const patched = await request(server())
      .patch(`/api/devices/${created.id}`)
      .send({ phase: 'L2' })
      .expect(200);
    expect(patched.body.phase).toBe('L2');

    await app.close();
    await start();
    const restored = (await request(server()).get(`/api/devices/${created.id}`))
      .body as DeviceView;
    expect(restored.phase).toBe('L2');

    const config = parse(
      (
        await request(server())
          .post('/api/energy-monitor/config')
          .send({
            mqtt: { url: 'mqtt://localhost:1883' },
            simulatorUrl: 'http://localhost:3000',
          })
          .expect(200)
      ).body.yaml,
    );
    expect(config.consumers.map((c: { phase: string }) => c.phase)).toEqual([
      'L2',
      'L3',
    ]);

    const exported = (await request(server()).get('/api/config/export')).body;
    expect(exported.devices.map((d: { phase?: string }) => d.phase)).toEqual([
      'L2',
      'L3',
    ]);
  });

  it('háromfázisú eszköznél nincs fázis, és nem is adható meg', async () => {
    const meter = (
      await request(server())
        .post('/api/devices')
        .send({
          name: 'Főmérő',
          type: 'shelly-3em-63',
          shelly: { generation: 3 },
        })
        .expect(201)
    ).body as DeviceView;
    expect(meter.phase).toBeUndefined();
    await request(server())
      .patch(`/api/devices/${meter.id}`)
      .send({ phase: 'L2' })
      .expect(400);
    await request(server())
      .post('/api/devices')
      .send({
        name: 'x',
        type: 'shelly-1pm',
        phase: 'L4',
        shelly: { generation: 3 },
      })
      .expect(400);
  });

  it('a Fronius fázisszámának váltásakor a fázis megjelenik, ill. lekerül', async () => {
    const primo = (
      await request(server())
        .post('/api/devices')
        .send({
          name: 'Primo',
          type: 'fronius-gen24',
          phase: 'L3',
          fronius: { deviceId: 'primo', phases: 1 },
        })
        .expect(201)
    ).body as DeviceView;
    expect(primo.phase).toBe('L3');

    const symo = await request(server())
      .patch(`/api/devices/${primo.id}`)
      .send({ fronius: { phases: 3 } })
      .expect(200);
    expect(symo.body.phase).toBeUndefined();

    const back = await request(server())
      .patch(`/api/devices/${primo.id}`)
      .send({ fronius: { phases: 1 } })
      .expect(200);
    expect(back.body.phase).toBe('L1');
  });
});
