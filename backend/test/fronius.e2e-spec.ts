import type { DeviceView } from '@iot-sim/shared';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createApp, TestBroker } from './helpers.js';

describe('Fronius GEN24 + Smart Meter (e2e)', () => {
  let broker: TestBroker;
  let app: INestApplication<App>;

  const server = () => app.getHttpServer();

  async function createInverter(fronius: object = {}): Promise<DeviceView> {
    const res = await request(server())
      .post('/api/devices')
      .send({
        name: 'Symo GEN24',
        type: 'fronius-gen24',
        fronius: { deviceId: 'gen24-a1b2c3', ...fronius },
      })
      .expect(201);
    return res.body as DeviceView;
  }

  beforeEach(async () => {
    broker = await new TestBroker().start();
    app = await createApp({ MQTT_URL: broker.url });
  });

  afterEach(async () => {
    await app?.close();
    await broker.stop();
  });

  it('felvételkor alapértékekkel, Smart Meterrel és akkuval jön létre, és elérhető', async () => {
    const device = await createInverter();
    expect(device).toMatchObject({
      type: 'fronius-gen24',
      status: 'online',
      fronius: {
        deviceId: 'gen24-a1b2c3',
        phases: 3,
        inverterDeviceId: 1,
        hasMeter: true,
        meterDeviceId: 0,
        hasBattery: true,
      },
      switches: [],
      channels: [{ index: 0 }, { index: 1 }, { index: 2 }],
      inverter: { pvPower: 0, batteryPower: 0, soc: 50 },
    });
  });

  it('a Solar API a beállított értékeket adja vissza', async () => {
    const device = await createInverter();
    await request(server())
      .put(`/api/devices/${device.id}/inverter`)
      .send({ pvPower: 2150, batteryPower: -250, soc: 76.5 })
      .expect(200);
    await request(server())
      .put(`/api/devices/${device.id}/channels/0`)
      .send({ power: 792.7, voltage: 233.2 })
      .expect(200);
    await request(server())
      .put(`/api/devices/${device.id}/channels/2`)
      .send({ power: -54.7 })
      .expect(200);

    const base = '/api/fronius/gen24-a1b2c3/solar_api/v1';
    const flow = await request(server())
      .get(`${base}/GetPowerFlowRealtimeData.fcgi`)
      .expect(200);
    expect(flow.body.Body.Data.Inverters['1']).toMatchObject({
      P: 1900,
      SOC: 76.5,
    });
    expect(flow.body.Body.Data.Site).toMatchObject({
      P_PV: 2150,
      P_Akku: -250,
      P_Grid: 738,
      P_Load: -2638,
    });

    const meter = await request(server())
      .get(`${base}/GetMeterRealtimeData.cgi?scope=system`)
      .expect(200);
    expect(meter.body.Head.Status.Code).toBe(0);
    expect(meter.body.Body.Data['0']).toMatchObject({
      PowerReal_P_Phase_1: 792.7,
      PowerReal_P_Phase_2: 0,
      PowerReal_P_Phase_3: -54.7,
      Voltage_AC_Phase_1: 233.2,
    });

    const threePhase = await request(server())
      .get(
        `${base}/GetInverterRealtimeData.cgi?Scope=Device&DataCollection=3PInverterData&DeviceId=1`,
      )
      .expect(200);
    expect(threePhase.body.Body.Data.IAC_L1.Unit).toBe('A');

    await request(server()).get(`${base}/Ismeretlen.cgi`).expect(404);
    await request(server())
      .get(
        '/api/fronius/nincs-ilyen/solar_api/v1/GetPowerFlowRealtimeData.fcgi',
      )
      .expect(404);

    // A kérések az eszköz üzenetnaplójába kerülnek.
    const log = await request(server())
      .get(`/api/devices/${device.id}/messages`)
      .expect(200);
    expect(
      (log.body as Array<{ topic: string }>).some((m) =>
        m.topic.startsWith('GET /solar_api/v1/GetMeterRealtimeData.cgi'),
      ),
    ).toBe(true);
  });

  it('lekapcsolva 503, mérő nélkül nincs csatorna, és a beállítás módosítható', async () => {
    const device = await createInverter();
    await request(server())
      .post(`/api/devices/${device.id}/disconnect`)
      .expect((res) => expect([200, 201]).toContain(res.status));
    await request(server())
      .get(
        '/api/fronius/gen24-a1b2c3/solar_api/v1/GetPowerFlowRealtimeData.fcgi',
      )
      .expect(503);

    const updated = await request(server())
      .patch(`/api/devices/${device.id}`)
      .send({ fronius: { hasMeter: false, phases: 1 } })
      .expect(200);
    expect(updated.body.channels).toBeUndefined();
    expect(updated.body.fronius).toMatchObject({ hasMeter: false, phases: 1 });
  });

  it('hibás beállítás: foglalt azonosító, azonos mérő- és inverterazonosító, hibás azonosító', async () => {
    await createInverter();
    await request(server())
      .post('/api/devices')
      .send({
        name: 'Másik',
        type: 'fronius-gen24',
        fronius: { deviceId: 'gen24-a1b2c3' },
      })
      .expect(409);
    await request(server())
      .post('/api/devices')
      .send({
        name: 'x',
        type: 'fronius-gen24',
        fronius: { deviceId: 'gen24-x', meterDeviceId: 1 },
      })
      .expect(400);
    await request(server())
      .post('/api/devices')
      .send({
        name: 'x',
        type: 'fronius-gen24',
        fronius: { deviceId: 'Nagy Betű' },
      })
      .expect(400);
  });

  it('exportban az inverter és a mérő állapota is benne van, és visszatölthető', async () => {
    const device = await createInverter();
    await request(server())
      .put(`/api/devices/${device.id}/inverter`)
      .send({ pvPower: 3000, energyTotalWh: 1000 })
      .expect(200);
    const exported = (await request(server()).get('/api/config/export')).body;
    expect(exported.devices[0]).toMatchObject({
      type: 'fronius-gen24',
      fronius: { deviceId: 'gen24-a1b2c3' },
      inverter: { pvPower: 3000 },
      channels: [{ index: 0 }, { index: 1 }, { index: 2 }],
    });
    const plan = await request(server())
      .post('/api/config/import?mode=replace&dryRun=true')
      .send(exported)
      .expect(200);
    expect(plan.body.created).toHaveLength(0);
    expect(plan.body.removed).toHaveLength(0);
  });
});
