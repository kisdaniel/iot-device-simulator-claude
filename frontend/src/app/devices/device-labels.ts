import {
  type Device,
  froniusBasePath,
  SHELLY_ADDON_FIRST_ID,
  SHELLY_MODELS,
  type ShellyDeviceType,
  shellyTopicPrefix,
  tasmotaDiscoveryTopic,
  tasmotaGroupTopic,
  tasmotaPowerKey,
  tasmotaSensorKey,
  tasmotaTopic,
} from '@iot-sim/shared';

/** Megjelenített típusnév, pl. „Shelly 1PM Gen3”. */
export function typeLabel(device: Pick<Device, 'type' | 'shelly' | 'fronius'>): string {
  if (device.fronius) {
    return `Fronius ${device.fronius.phases === 3 ? 'Symo' : 'Primo'} GEN24${device.fronius.hasBattery ? ' Plus' : ''}`;
  }
  if (device.type === 'tasmota') return 'Tasmota';
  if (device.type === 'fronius-gen24') return 'Fronius GEN24';
  const generation = device.shelly?.generation ?? 2;
  return SHELLY_MODELS[device.type as ShellyDeviceType][generation].name;
}

export function identity(device: Device): string {
  return device.shelly?.deviceId ?? device.tasmota?.topic ?? device.fronius?.deviceId ?? '';
}

export function switchLabel(device: Device, index: number): string {
  const noun = device.type === 'tasmota' ? 'Relé' : 'Kimenet';
  return device.switches.length > 1 ? `${noun} ${index + 1}` : noun;
}

/** A kapcsoló azonosítója a protokollban: switch:0, ill. POWER / POWER1. */
export function switchKey(device: Device, index: number): string {
  return device.type === 'tasmota'
    ? tasmotaPowerKey(device.switches.length, index)
    : `switch:${index}`;
}

/** A hőmérő azonosítója a protokollban: temperature:100, ill. DS18B20 / DS18B20-1. */
export function sensorKey(device: Device, index: number): string {
  return device.type === 'tasmota'
    ? tasmotaSensorKey(device.sensors.length, index)
    : `temperature:${SHELLY_ADDON_FIRST_ID + index}`;
}

/** Egy mérőcsatorna neve: triphase profilban „A fázis”, monophase-ban „Csatorna 1”. */
export function channelLabel(device: Device, index: number): string {
  if (device.fronius) return device.fronius.phases === 3 ? `L${index + 1} fázis` : 'Hálózat';
  return (device.shelly?.emProfile ?? 'triphase') === 'triphase'
    ? `${'ABC'[index] ?? index + 1} fázis`
    : `Csatorna ${index + 1}`;
}

/** A mérőcsatornák komponensei a protokollban (3EM-63), a profil szerint. */
export function channelComponents(device: Device): { power: string[]; data: string[] } {
  const channels = device.channels ?? [];
  if (channels.length === 0 || !device.shelly) return { power: [], data: [] };
  if ((device.shelly?.emProfile ?? 'triphase') === 'triphase') {
    return { power: ['em:0'], data: ['emdata:0'] };
  }
  return {
    power: channels.map((c) => `em1:${c.index}`),
    data: channels.map((c) => `em1data:${c.index}`),
  };
}

/** Az eszköz MQTT topicjai a típusa és a beállításai szerint. */
export function deviceTopics(device: Device): TopicRow[] {
  if (device.fronius) return froniusEndpoints(device);
  return device.type === 'tasmota' ? tasmotaTopics(device) : shellyTopics(device);
}

/** A Fronius Solar API végpontjai a szimulátoron (HTTP GET). */
export function froniusEndpoints(device: Device): TopicRow[] {
  const config = device.fronius;
  if (!config) return [];
  const base = `${froniusBasePath(config)}/solar_api/v1`;
  const rows: TopicRow[] = [
    {
      topic: `${base}/GetPowerFlowRealtimeData.fcgi`,
      direction: 'be',
      description: 'Teljesítményfolyam: napelem, akku, hálózat, fogyasztás, töltöttség',
    },
    {
      topic: `${base}/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=${config.inverterDeviceId}&DataCollection=CommonInverterData`,
      direction: 'be',
      description: 'Inverter: AC teljesítmény, feszültség, áram, leadott energia',
    },
  ];
  if (config.phases === 3) {
    rows.push({
      topic: `${base}/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=${config.inverterDeviceId}&DataCollection=3PInverterData`,
      direction: 'be',
      description: 'Inverter fázisonként: áram és feszültség',
    });
  }
  if (config.hasMeter) {
    rows.push({
      topic: `${base}/GetMeterRealtimeData.cgi?Scope=System`,
      direction: 'be',
      description: `Smart Meter (DeviceId ${config.meterDeviceId}): fázisonkénti teljesítmény, feszültség, áram, energia`,
    });
  }
  return rows;
}

/** A Tasmota topicjai: cmnd (be), stat és tele (ki). */
export function tasmotaTopics(device: Device): TopicRow[] {
  const config = device.tasmota;
  if (!config) return [];
  const keys = device.switches.map((s) => tasmotaPowerKey(device.switches.length, s.index));
  const rows: TopicRow[] = [
    {
      topic: tasmotaTopic(config, 'tele', 'LWT'),
      direction: 'ki',
      description: 'Elérhetőség (Online / Offline), megőrzött',
    },
    ...keys.map((key): TopicRow => ({
      topic: tasmotaTopic(config, 'cmnd', key),
      direction: 'be',
      description: 'ON, OFF, TOGGLE, üres: lekérdezés',
    })),
    {
      topic: tasmotaTopic(config, 'cmnd', 'STATUS'),
      direction: 'be',
      description: 'üres, 8, 10, 11',
    },
    {
      topic: tasmotaTopic(config, 'cmnd', 'TELEPERIOD'),
      direction: 'be',
      description: `Jelentési időköz, most ${config.telePeriod} mp`,
    },
    {
      topic: tasmotaGroupTopic(config, '#'),
      direction: 'be',
      description: 'Csoportparancsok minden Tasmota eszköznek',
    },
    {
      topic: tasmotaTopic(config, 'stat', 'RESULT'),
      direction: 'ki',
      description: 'Parancsok eredménye',
    },
    ...keys.map((key): TopicRow => ({
      topic: tasmotaTopic(config, 'stat', key),
      direction: 'ki',
      description: config.powerRetain ? 'Relé állapota, megőrzött' : 'Relé állapota',
    })),
    {
      topic: tasmotaTopic(config, 'tele', 'STATE'),
      direction: 'ki',
      description: `Állapot ${config.telePeriod} mp-enként`,
    },
  ];
  if (config.discovery) {
    rows.push(
      {
        topic: tasmotaDiscoveryTopic(config.mac, 'config'),
        direction: 'ki',
        description: 'Discovery: az eszköz leírása, megőrzött',
      },
      {
        topic: tasmotaDiscoveryTopic(config.mac, 'sensors'),
        direction: 'ki',
        description: 'Discovery: a szenzorok szerkezete, megőrzött',
      },
    );
  }
  if (config.hasEnergy || device.sensors.length > 0) {
    rows.push({
      topic: tasmotaTopic(config, 'tele', 'SENSOR'),
      direction: 'ki',
      description: [config.hasEnergy ? 'ENERGY' : '', device.sensors.length > 0 ? 'DS18B20' : '']
        .filter(Boolean)
        .join(' és ')
        .concat(config.publishOnChange ? ', változáskor azonnal is' : ''),
    });
  }
  return rows;
}

export interface TopicRow {
  topic: string;
  direction: 'be' | 'ki';
  description: string;
}

/** Az eszköz MQTT topicjai a beállításai szerint. */
export function shellyTopics(device: Device): TopicRow[] {
  const config = device.shelly;
  if (!config) return [];
  const prefix = shellyTopicPrefix(config);
  const rows: TopicRow[] = [
    {
      topic: `${prefix}/online`,
      direction: 'ki',
      description: 'Elérhetőség (true / false), megőrzött',
    },
    { topic: `${config.deviceId}/rpc`, direction: 'be', description: 'RPC kérések' },
  ];
  if (prefix !== config.deviceId) {
    rows.push({ topic: `${prefix}/rpc`, direction: 'be', description: 'RPC kérések az előtagon' });
  }
  rows.push({
    topic: '<src>/rpc',
    direction: 'ki',
    description: 'RPC válaszok a kérés src mezője szerint',
  });
  if (config.rpcNtf) {
    rows.push({
      topic: `${prefix}/events/rpc`,
      direction: 'ki',
      description: 'NotifyStatus értesítések',
    });
  }
  if (config.statusNtf) {
    for (const s of device.switches) {
      rows.push({
        topic: `${prefix}/status/switch:${s.index}`,
        direction: 'ki',
        description: 'A kapcsoló teljes állapota',
      });
    }
  }
  if (config.statusNtf) {
    const components = channelComponents(device);
    for (const component of components.power) {
      rows.push({
        topic: `${prefix}/status/${component}`,
        direction: 'ki',
        description: 'Pillanatnyi mért értékek (teljesítmény, feszültség, áram)',
      });
    }
    for (const component of components.data) {
      rows.push({
        topic: `${prefix}/status/${component}`,
        direction: 'ki',
        description: 'Energiaszámlálók (vételezett, visszatáplált), percenként',
      });
    }
  }
  if (config.statusNtf) {
    for (const t of device.sensors) {
      rows.push({
        topic: `${prefix}/status/temperature:${SHELLY_ADDON_FIRST_ID + t.index}`,
        direction: 'ki',
        description: 'Az Add-on hőmérőjének állapota',
      });
    }
  }
  if (config.enableControl) {
    rows.push(
      { topic: `${prefix}/command`, direction: 'be', description: 'status_update, announce' },
      ...device.switches.map((s): TopicRow => ({
        topic: `${prefix}/command/switch:${s.index}`,
        direction: 'be',
        description: 'on, off, toggle, status_update',
      })),
      {
        topic: 'shellies/command',
        direction: 'be',
        description: 'Közös parancstopic minden Shelly eszköznek',
      },
    );
  }
  return rows;
}
