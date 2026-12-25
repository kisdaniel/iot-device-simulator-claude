import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { parse } from 'yaml';
import { createApp, TestBroker } from './helpers.js';

describe('Energiamonitor-konfiguráció (e2e)', () => {
  let broker: TestBroker;
  let app: INestApplication<App>;

  beforeEach(async () => {
    broker = await new TestBroker().start();
    app = await createApp({ MQTT_URL: broker.url });
  });

  afterEach(async () => {
    await app?.close();
    await broker.stop();
  });

  it('a felvett eszközökből energy.yaml-t generál, letölthető fájlként is', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/devices')
      .send({
        name: 'Főmérő',
        type: 'shelly-3em-63',
        shelly: { generation: 3 },
      })
      .expect(201);
    await request(server)
      .post('/api/devices')
      .send({ name: 'Bojler', type: 'shelly-1pm', shelly: { generation: 3 } })
      .expect(201);
    const body = {
      mqtt: { url: 'mqtt://localhost:1883' },
      simulatorUrl: 'http://localhost:3000',
      phases: {},
    };
    const res = await request(server)
      .post('/api/energy-monitor/config')
      .send(body)
      .expect(200);
    const config = parse(res.body.yaml);
    expect(config.grid).toMatchObject({
      type: 'shelly-3em-gen3',
      name: 'Főmérő',
    });
    expect(config.consumers).toEqual([
      expect.objectContaining({
        type: 'shelly-gen2',
        name: 'Bojler',
        phase: 'L1',
      }),
    ]);
    expect(res.body.meters).toHaveLength(2);

    const file = await request(server)
      .post('/api/energy-monitor/energy.yaml')
      .send(body)
      .expect(200);
    expect(file.headers['content-disposition']).toContain('energy.yaml');
    expect(file.text).toContain('shelly-3em-gen3');

    await request(server)
      .post('/api/energy-monitor/config')
      .send({ ...body, phases: { x: 'L4' } })
      .expect(400);
    await request(server)
      .post('/api/energy-monitor/config')
      .send({ ...body, simulatorUrl: 'nem url' })
      .expect(400);
  });
});
