import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DeviceView, SwitchGroup } from '@iot-sim/shared';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createApp, TestBroker } from './helpers.js';

describe('Kapcsolócsoportok (e2e)', () => {
  let app: INestApplication<App>;
  let broker: TestBroker;
  let dir: string;
  let bojler: DeviceView;
  let mosogep: DeviceView;

  const server = () => app.getHttpServer();
  const groups = async () =>
    (await request(server()).get('/api/switch-groups').expect(200))
      .body as SwitchGroup[];

  beforeEach(async () => {
    broker = await new TestBroker().start();
    dir = mkdtempSync(join(tmpdir(), 'iot-sim-groups-'));
    app = await createApp({ MQTT_URL: broker.url, DATA_DIR: dir });
    bojler = (
      await request(server())
        .post('/api/devices')
        .send({
          name: 'Bojler',
          type: 'shelly-2pm',
          shelly: { generation: 3, mac: 'a8032abe54dc' },
        })
        .expect(201)
    ).body as DeviceView;
    mosogep = (
      await request(server())
        .post('/api/devices')
        .send({
          name: 'Mosógép',
          type: 'tasmota',
          tasmota: {
            mac: '111111222222',
            topic: 'mosogep',
            relayCount: 3,
            hasEnergy: false,
            sensorCount: 0,
          },
        })
        .expect(201)
    ).body as DeviceView;
  });

  afterEach(async () => {
    await app?.close();
    await broker.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('létrehozás: a tagok sorrendben, üres MQTT-névnél a megnevezésből képzett, egyedi név', async () => {
    const created = (
      await request(server())
        .post('/api/switch-groups')
        .send({
          name: '  Nappali lámpák ',
          members: [
            { deviceId: mosogep.id, switchIndex: 2 },
            { deviceId: bojler.id, switchIndex: 0 },
          ],
        })
        .expect(201)
    ).body as SwitchGroup;
    expect(created).toMatchObject({
      name: 'Nappali lámpák',
      mqttName: 'nappali-lampak',
      members: [
        { deviceId: mosogep.id, switchIndex: 2 },
        { deviceId: bojler.id, switchIndex: 0 },
      ],
    });
    // Ugyanaz a megnevezés: sorszámot kap; egy kapcsoló több csoportban is lehet.
    const second = (
      await request(server())
        .post('/api/switch-groups')
        .send({
          name: 'Nappali lámpák',
          mqttName: '',
          members: [{ deviceId: bojler.id, switchIndex: 0 }],
        })
        .expect(201)
    ).body as SwitchGroup;
    expect(second.mqttName).toBe('nappali-lampak-2');
    expect((await groups()).map((g) => g.mqttName)).toEqual([
      'nappali-lampak',
      'nappali-lampak-2',
    ]);
  });

  it('a megadott MQTT-név egyedi (kis- és nagybetűtől függetlenül), és ellenőrzött', async () => {
    await request(server())
      .post('/api/switch-groups')
      .send({ name: 'A', mqttName: 'Emelet-1', members: [] })
      .expect(201);
    const conflict = await request(server())
      .post('/api/switch-groups')
      .send({ name: 'B', mqttName: 'emelet-1', members: [] })
      .expect(409);
    expect(conflict.body.message).toContain('már foglalt');
    for (const mqttName of ['emelet_1', 'kert/1', 'árvíz', 'a'.repeat(65)]) {
      await request(server())
        .post('/api/switch-groups')
        .send({ name: 'C', mqttName, members: [] })
        .expect(400);
    }
    for (const name of ['', '   ', 'x'.repeat(256)]) {
      await request(server())
        .post('/api/switch-groups')
        .send({ name, members: [] })
        .expect(400);
    }
    await request(server())
      .post('/api/switch-groups')
      .send({ name: 'x'.repeat(255), members: [] })
      .expect(201);
  });

  it('nem létező eszköz, kapcsoló és ismétlődő tag: 400', async () => {
    const send = (members: object[]) =>
      request(server())
        .post('/api/switch-groups')
        .send({ name: 'Hibás', members });
    expect(
      (await send([{ deviceId: 'nincs', switchIndex: 0 }]).expect(400)).body
        .message,
    ).toContain('nincs ilyen eszköz');
    expect(
      (await send([{ deviceId: bojler.id, switchIndex: 2 }]).expect(400)).body
        .message,
    ).toContain('nincs 2. kapcsolója');
    expect(
      (
        await send([
          { deviceId: bojler.id, switchIndex: 1 },
          { deviceId: bojler.id, switchIndex: 1 },
        ]).expect(400)
      ).body.message,
    ).toContain('kétszer szerepel');
    expect(await groups()).toEqual([]);
  });

  it('módosítás, törlés, és a tagság az eszközök változásait követi', async () => {
    const group = (
      await request(server())
        .post('/api/switch-groups')
        .send({
          name: 'Minden',
          members: [
            { deviceId: bojler.id, switchIndex: 1 },
            { deviceId: mosogep.id, switchIndex: 0 },
            { deviceId: mosogep.id, switchIndex: 2 },
          ],
        })
        .expect(201)
    ).body as SwitchGroup;

    const updated = (
      await request(server())
        .put(`/api/switch-groups/${group.id}`)
        .send({
          name: 'Minden kapcsoló',
          mqttName: 'minden',
          members: [...group.members].reverse(),
        })
        .expect(200)
    ).body as SwitchGroup;
    expect(updated).toMatchObject({
      name: 'Minden kapcsoló',
      mqttName: 'minden',
      createdAt: group.createdAt,
    });
    expect(updated.members[0]).toEqual({
      deviceId: mosogep.id,
      switchIndex: 2,
    });

    // Eszközmódosítás (a kapcsolósorok újraírása) nem üríti ki a csoportot.
    await request(server())
      .patch(`/api/devices/${bojler.id}`)
      .send({ name: 'Bojler 2' })
      .expect(200);
    expect((await groups())[0].members).toHaveLength(3);

    // Kevesebb relé: a megszűnt kapcsoló kikerül.
    await request(server())
      .patch(`/api/devices/${mosogep.id}`)
      .send({ tasmota: { relayCount: 1 } })
      .expect(200);
    expect((await groups())[0].members).toEqual([
      { deviceId: mosogep.id, switchIndex: 0 },
      { deviceId: bojler.id, switchIndex: 1 },
    ]);

    // Az eszköz törlése a tagságát is törli.
    await request(server()).delete(`/api/devices/${bojler.id}`).expect(204);
    expect((await groups())[0].members).toEqual([
      { deviceId: mosogep.id, switchIndex: 0 },
    ]);

    // A csoport törlése az eszközöket nem érinti.
    await request(server())
      .delete(`/api/switch-groups/${group.id}`)
      .expect(204);
    await request(server())
      .delete(`/api/switch-groups/${group.id}`)
      .expect(404);
    await request(server()).get(`/api/switch-groups/${group.id}`).expect(404);
    expect(await groups()).toEqual([]);
    await request(server()).get(`/api/devices/${mosogep.id}`).expect(200);
  });

  it('a csoportok újraindítás után megmaradnak', async () => {
    await request(server())
      .post('/api/switch-groups')
      .send({
        name: 'Tartós',
        members: [{ deviceId: mosogep.id, switchIndex: 1 }],
      })
      .expect(201);
    await app.close();
    app = await createApp({ MQTT_URL: broker.url, DATA_DIR: dir });
    expect(await groups()).toMatchObject([
      {
        name: 'Tartós',
        mqttName: 'tartos',
        members: [{ deviceId: mosogep.id, switchIndex: 1 }],
      },
    ]);
  });
});
