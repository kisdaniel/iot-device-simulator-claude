#!/usr/bin/env node
/**
 * Fejlesztői mock: beépített MQTT broker és ál-Fronius Solar API szerver, amely
 * a konfigurációban felvett összes mérőt szimulálja, egymással összhangban
 * (hálózat = fogyasztók + nem mért terhelés − inverter).
 *
 *   node scripts/mock-devices.mjs [konfig.yaml]
 *
 * Környezeti változók: ENERGY_CONFIG (alap: ../config/energy.mock.yaml),
 * MOCK_MQTT_PORT (1883), MOCK_FRONIUS_PORT (8081), MOCK_INTERVAL_MS (2000).
 */
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { resolve } from 'node:path';
import { Aedes } from 'aedes';
import { connect } from 'mqtt';
import { parse } from 'yaml';

const configFile = resolve(
  process.argv[2] ??
    process.env.ENERGY_CONFIG ??
    new URL('../../config/energy.mock.yaml', import.meta.url).pathname,
);
const MQTT_PORT = Number(process.env.MOCK_MQTT_PORT ?? 1883);
const FRONIUS_PORT = Number(process.env.MOCK_FRONIUS_PORT ?? 8081);
const INTERVAL_MS = Number(process.env.MOCK_INTERVAL_MS ?? 2000);

const config = parse(readFileSync(configFile, 'utf8'));
const consumers = config.consumers ?? [];
const sources = config.sources ?? [];
const grid = config.grid;
const PHASES = ['L1', 'L2', 'L3'];

// --- Terhelésmodell ---------------------------------------------------------

/** Fogyasztónként egy alapterhelés, amely időnként be- és kikapcsol. */
const loads = new Map(
  consumers.map((c, i) => [
    c.id,
    {
      base: 150 + ((i * 487) % 1900),
      on: i % 3 !== 2,
      phases: c.phases === 3 || c.type === 'shelly-3em-gen3' ? 3 : 1,
      phase: c.phase ?? 'L1',
    },
  ]),
);
const battery = { soc: 55, capacityWh: 10_000 };
const state = {
  consumers: new Map(),
  inverterAc: 0,
  pv: 0,
  battery: 0,
  grid: [0, 0, 0],
};
const INVERTER_PHASE_WEIGHTS = [235.6 * 1, 241.5 * 1.02, 235.7 * 0.99];
const noise = (amount) => (Math.random() - 0.5) * 2 * amount;

function step() {
  const t = Date.now() / 1000;
  const phaseSum = [0, 0, 0];

  for (const c of consumers) {
    const load = loads.get(c.id);
    if (Math.random() < 0.04) load.on = !load.on;
    const total = load.on
      ? Math.max(0, load.base + noise(load.base * 0.08))
      : Math.random() * 2;
    const power = [0, 0, 0];
    if (load.phases === 3)
      power.forEach((_, i) => (power[i] = total / 3 + noise(20)));
    else power[PHASES.indexOf(load.phase)] = total;
    state.consumers.set(c.id, power);
    power.forEach((v, i) => (phaseSum[i] += v));
  }

  // Nem mért alapterhelés (hűtő, router, készenlét).
  const rest = [180 + noise(30), 90 + noise(20), 60 + noise(15)];
  rest.forEach((v, i) => (phaseSum[i] += v));

  // Napelem: lassan hullámzó termelés felhőkkel; akku: a többletet tölti, hiánynál kisüt.
  const pv = sources.length
    ? Math.max(0, 3500 + 2500 * Math.sin(t / 90) + noise(250))
    : 0;
  const load = phaseSum.reduce((a, b) => a + b, 0);
  let bat = 0;
  if (!grid) {
    // Szigetüzem: az inverter pontosan a ház terhelését adja, a különbséget az akku fedezi.
    bat = load / 0.97 - pv;
  } else if (pv > load && battery.soc < 99)
    bat = -Math.min(2500, pv - load); // töltés
  else if (pv < load && battery.soc > 10) bat = Math.min(2500, load - pv); // kisütés
  battery.soc = Math.min(
    100,
    Math.max(
      0,
      battery.soc -
        ((bat * INTERVAL_MS) / 3_600_000 / battery.capacityWh) * 100 * 20,
    ),
  );
  const inverterAc = sources.length ? (pv + bat) * 0.97 : 0;

  state.pv = pv;
  state.battery = bat;
  state.inverterAc = inverterAc;
  // Ugyanaz a fázisarány, amit a 3PInverterData válasz mutat (U·I).
  const w = INVERTER_PHASE_WEIGHTS,
    ws = w[0] + w[1] + w[2];
  state.grid = phaseSum.map((v, i) => v - (inverterAc * w[i]) / ws);
  state.phaseLoad = phaseSum;
}

// --- MQTT: Shelly Gen2+ eszközök --------------------------------------------

function componentStatus(meter, power) {
  const total = power.reduce((a, b) => a + b, 0);
  const r = (v) => Math.round(v * 10) / 10;
  if (meter.type === 'shelly-3em-gen3') {
    if (meter.profile === 'monophase')
      return Object.fromEntries(
        power.map((v, i) => [
          `em1:${i}`,
          {
            id: i,
            act_power: r(v),
            voltage: 230,
            current: r(Math.abs(v) / 230),
          },
        ]),
      );
    return {
      'em:0': {
        id: 0,
        a_act_power: r(power[0]),
        b_act_power: r(power[1]),
        c_act_power: r(power[2]),
        total_act_power: r(total),
        a_voltage: 231,
        b_voltage: 233,
        c_voltage: 229,
      },
    };
  }
  const component = meter.component ?? 'switch:0';
  const field = component.startsWith('em1') ? 'act_power' : 'apower';
  return {
    [component]: {
      id: Number(component.split(':')[1]),
      [field]: r(total),
      voltage: 230.5,
      current: r(Math.abs(total) / 230),
    },
  };
}

function allShelly() {
  const list = consumers.map((c) => ({
    meter: c,
    power: () => state.consumers.get(c.id) ?? [0, 0, 0],
  }));
  if (grid?.type?.startsWith('shelly'))
    list.push({ meter: grid, power: () => state.grid });
  return list;
}

/** Gen2+ eszközök (JSON állapot, RPC). */
function shellyMeters() {
  return allShelly().filter(
    (m) => m.meter.type === 'shelly-gen2' || m.meter.type === 'shelly-3em-gen3',
  );
}

/** Tasmota mérők (a konfiguráció type: tasmota bejegyzései). */
function tasmotaMeters() {
  const list = consumers.map((c) => ({
    meter: c,
    power: () => state.consumers.get(c.id) ?? [0, 0, 0],
  }));
  if (grid?.type === 'tasmota')
    list.push({ meter: grid, power: () => state.grid });
  return list.filter((m) => m.meter.type === 'tasmota');
}

function tasmotaTopic(meter, prefix, command) {
  const full = String(meter.fullTopic ?? '%prefix%/%topic%/');
  return (
    (full.endsWith('/') ? full : `${full}/`)
      .replace('%prefix%', prefix)
      .replace('%topic%', meter.topic) + command
  );
}

/** Az ENERGY blokk: egyfázisúnál Power szám, háromfázisúnál tömb (a mérő saját sorrendjében). */
function tasmotaSensor(meter, power) {
  const r = (v) => Math.round(v);
  let p = power;
  // A phaseMap fordítottja: a mérő i. fázisa = a ház phaseMap[i] fázisa.
  if (meter.phases === 3 && Array.isArray(meter.phaseMap))
    p = meter.phaseMap.map((ph) => power[PHASES.indexOf(ph)]);
  const total = p.reduce((a, b) => a + b, 0);
  return {
    Time: new Date().toISOString().slice(0, 19),
    ENERGY: {
      Total: 12.345,
      Today: 0.5,
      Power: meter.phases === 3 ? p.map(r) : r(total),
      Voltage: meter.phases === 3 ? [231, 233, 229] : 231,
    },
  };
}

function publishTasmota() {
  for (const { meter, power } of tasmotaMeters())
    client.publish(
      tasmotaTopic(meter, 'tele', 'SENSOR'),
      JSON.stringify(tasmotaSensor(meter, power())),
    );
}

/** Gen1 eszközök: <előtag>/relay|emeter/<n>/power egyszerű számmal. */
function publishGen1() {
  for (const { meter, power } of allShelly().filter(
    (m) => m.meter.type === 'shelly-gen1',
  )) {
    const p = power();
    const prefix = String(meter.topicPrefix).replace(/\/+$/, '');
    if (meter.phases === 3) {
      p.forEach((v, i) =>
        client.publish(`${prefix}/emeter/${i}/power`, v.toFixed(2)),
      );
    } else {
      const kind = meter.meter ?? 'relay';
      const ch = meter.channel ?? 0;
      const total = p.reduce((a, b) => a + b, 0);
      client.publish(`${prefix}/${kind}/${ch}/power`, total.toFixed(2));
      if (kind === 'relay') client.publish(`${prefix}/relay/${ch}`, 'on');
    }
  }
}

/** Egy topic-előtag összes figyelt komponense (a 2PM két kimenete egy eszköz). */
function deviceStatus(prefix) {
  const status = {};
  for (const { meter, power } of shellyMeters())
    if (meter.topicPrefix === prefix)
      Object.assign(status, componentStatus(meter, power()));
  return status;
}

// --- Fronius Solar API ------------------------------------------------------

const head = (args = {}) => ({
  RequestArguments: args,
  Status: { Code: 0, Reason: '', UserMessage: '' },
  Timestamp: new Date().toISOString(),
});

function froniusResponse(url) {
  const r = (v) => Math.round(v * 10) / 10;
  if (url.pathname.endsWith('GetPowerFlowRealtimeData.fcgi')) {
    const load = state.grid.reduce((a, b) => a + b, 0) + state.inverterAc;
    return {
      Body: {
        Data: {
          Inverters: {
            1: {
              DT: 1,
              P: r(state.inverterAc),
              SOC: r(battery.soc),
              Battery_Mode: 'normal',
            },
          },
          Site: {
            Mode: 'bidirectional',
            P_PV: state.pv > 0 ? r(state.pv) : null,
            P_Akku: r(state.battery),
            P_Grid: r(state.grid.reduce((a, b) => a + b, 0)),
            P_Load: r(-load),
            Meter_Location: 'grid',
          },
          Version: '12',
        },
      },
      Head: head(),
    };
  }
  if (url.pathname.endsWith('GetMeterRealtimeData.cgi')) {
    const g = state.grid;
    return {
      Body: {
        Data: {
          0: {
            Meter_Location_Current: 0,
            PowerReal_P_Phase_1: r(g[0]),
            PowerReal_P_Phase_2: r(g[1]),
            PowerReal_P_Phase_3: r(g[2]),
            PowerReal_P_Sum: r(g[0] + g[1] + g[2]),
            Voltage_AC_Phase_1: 233.2,
            Voltage_AC_Phase_2: 241.7,
            Voltage_AC_Phase_3: 236.9,
            Details: {
              Manufacturer: 'Fronius',
              Model: 'Smart Meter TS 65A-3 (mock)',
              Serial: '0',
            },
          },
        },
      },
      Head: head({ Scope: 'System' }),
    };
  }
  if (url.pathname.endsWith('GetInverterRealtimeData.cgi')) {
    if (url.searchParams.get('DataCollection') !== '3PInverterData')
      return {
        Body: { Data: {} },
        Head: {
          ...head(),
          Status: { Code: 255, Reason: "Parameter 'DataCollection' missing." },
        },
      };
    const i = Math.abs(state.inverterAc) / 3 / 235;
    const v = (value, unit) => ({ Unit: unit, Value: value });
    // Szigetüzemben az inverter fázisonként a terhelést adja le.
    const load = state.phaseLoad ?? [1, 1, 1];
    const total = load.reduce((a, b) => a + b, 0) || 1;
    const amps = grid
      ? [i, i * 1.02, i * 0.99]
      : load.map(
          (l, k) => (state.inverterAc * l) / total / [235.6, 241.5, 235.7][k],
        );
    return {
      Body: {
        Data: {
          IAC_L1: v(amps[0], 'A'),
          IAC_L2: v(amps[1], 'A'),
          IAC_L3: v(amps[2], 'A'),
          UAC_L1: v(235.6, 'V'),
          UAC_L2: v(241.5, 'V'),
          UAC_L3: v(235.7, 'V'),
        },
      },
      Head: head(Object.fromEntries(url.searchParams)),
    };
  }
  return null;
}

// --- Indítás ----------------------------------------------------------------

const aedes = await Aedes.createBroker();
await new Promise((ok) => createNetServer(aedes.handle).listen(MQTT_PORT, ok));
console.log(`MQTT broker: mqtt://localhost:${MQTT_PORT}`);

createHttpServer((req, res) => {
  const body = froniusResponse(new URL(req.url, 'http://localhost'));
  res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body ?? { error: 'not found' }));
}).listen(FRONIUS_PORT, () =>
  console.log(`Fronius Solar API (mock): http://localhost:${FRONIUS_PORT}`),
);

const client = connect(`mqtt://localhost:${MQTT_PORT}`, {
  clientId: 'energy-mock-devices',
});
client.on('connect', () => {
  const prefixes = [...new Set(shellyMeters().map((m) => m.meter.topicPrefix))];
  client.subscribe([
    ...prefixes.map((p) => `${p}/rpc`),
    ...tasmotaMeters().map(({ meter }) =>
      tasmotaTopic(meter, 'cmnd', 'Status'),
    ),
  ]);
  const tasmota = tasmotaMeters().map(({ meter }) => meter.topic);
  if (tasmota.length)
    console.log(`Szimulált Tasmota eszközök: ${tasmota.join(', ')}`);
  console.log(
    `Szimulált Shelly Gen2+ eszközök: ${prefixes.join(', ') || 'nincs'}`,
  );
  const gen1 = allShelly()
    .filter((m) => m.meter.type === 'shelly-gen1')
    .map((m) => m.meter.topicPrefix);
  if (gen1.length)
    console.log(`Szimulált Shelly Gen1 eszközök: ${gen1.join(', ')}`);
});
// Shelly.GetStatus válasz a kérésben megadott src/rpc topicra.
client.on('message', (topic, payload) => {
  // Tasmota: "Status 10" → stat/<topic>/STATUS10
  const tasmota = tasmotaMeters().find(
    ({ meter }) => tasmotaTopic(meter, 'cmnd', 'Status') === topic,
  );
  if (tasmota) {
    if (payload.toString().trim() === '10')
      client.publish(
        tasmotaTopic(tasmota.meter, 'stat', 'STATUS10'),
        JSON.stringify({
          StatusSNS: tasmotaSensor(tasmota.meter, tasmota.power()),
        }),
      );
    return;
  }
  const prefix = topic.slice(0, -'/rpc'.length);
  try {
    const request = JSON.parse(payload.toString());
    if (request.method !== 'Shelly.GetStatus' || !request.src) return;
    client.publish(
      `${request.src}/rpc`,
      JSON.stringify({
        id: request.id,
        src: prefix,
        dst: request.src,
        result: deviceStatus(prefix),
      }),
    );
  } catch {
    /* nem JSON */
  }
});

step();
setInterval(() => {
  step();
  if (!client.connected) return;
  publishGen1();
  publishTasmota();
  for (const prefix of new Set(
    shellyMeters().map((m) => m.meter.topicPrefix),
  )) {
    const params = { ts: Date.now() / 1000, ...deviceStatus(prefix) };
    client.publish(
      `${prefix}/events/rpc`,
      JSON.stringify({
        src: prefix,
        dst: `${prefix}/events`,
        method: 'NotifyStatus',
        params,
      }),
    );
  }
}, INTERVAL_MS);
console.log(
  `Konfiguráció: ${configFile}; frissítés ${INTERVAL_MS} ms-onként. Leállítás: Ctrl+C`,
);
