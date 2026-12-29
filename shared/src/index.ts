/**
 * Közös típusok a backend és a frontend között.
 * A mezők jelentését a docs/technikai-specifikacio.md „Adatmodell” szakasza írja le.
 */

export type DeviceType =
  | 'shelly-1pm'
  | 'shelly-2pm'
  | 'shelly-3em-63'
  | 'tasmota'
  | 'fronius-gen24';
export type ShellyDeviceType = Exclude<DeviceType, 'tasmota' | 'fronius-gen24'>;
export type ShellyGeneration = 2 | 3 | 4;

export const SHELLY_DEVICE_TYPES: readonly ShellyDeviceType[] = [
  'shelly-1pm',
  'shelly-2pm',
  'shelly-3em-63',
];
export const SHELLY_GENERATIONS: readonly ShellyGeneration[] = [2, 3, 4];

/** A típusonként választható generációk: a 3EM-63 csak Gen3-ként létezik. */
export const SHELLY_TYPE_GENERATIONS: Record<
  ShellyDeviceType,
  readonly ShellyGeneration[]
> = {
  'shelly-1pm': SHELLY_GENERATIONS,
  'shelly-2pm': SHELLY_GENERATIONS,
  'shelly-3em-63': [3],
};

/** A Shelly típusok kapcsolóinak száma (a 3EM-63 csak mér, nincs reléje). */
export const SHELLY_SWITCH_COUNT: Record<ShellyDeviceType, number> = {
  'shelly-1pm': 1,
  'shelly-2pm': 2,
  'shelly-3em-63': 0,
};

/** Energiamérő-csatornák száma típusonként (a 3EM-63: A, B, C fázis). */
export const SHELLY_CHANNEL_COUNT: Record<ShellyDeviceType, number> = {
  'shelly-1pm': 0,
  'shelly-2pm': 0,
  'shelly-3em-63': 3,
};

/**
 * A 3EM-63 mérőprofilja: `triphase` (alapértelmezett) egy háromfázisú `em:0` és
 * `emdata:0` komponenssel, `monophase` három független egyfázisú csatornával
 * (`em1:0..2`, `em1data:0..2`).
 */
export type ShellyEmProfile = 'triphase' | 'monophase';
export const SHELLY_EM_PROFILES: readonly ShellyEmProfile[] = [
  'triphase',
  'monophase',
];

/** Egyfázisú-e az eszköz: a 3EM-63 és a háromfázisú Fronius nem. */
export function isSinglePhaseDevice(
  device: Pick<Device, 'type' | 'fronius'>,
): boolean {
  if (device.type === 'fronius-gen24') return device.fronius?.phases === 1;
  return !isEnergyMeterType(device.type);
}

/** A Shelly típusok (MQTT, Gen2+ API). */
export function isShellyType(type: DeviceType): type is ShellyDeviceType {
  return (SHELLY_DEVICE_TYPES as readonly DeviceType[]).includes(type);
}

/** Csak mérő (nincs kapcsolója), pl. Shelly 3EM-63. */
export function isEnergyMeterType(type: DeviceType): boolean {
  return type === 'shelly-3em-63';
}

export interface ShellyModelInfo {
  /** Az eszközazonosító eleje, a kötőjel és a MAC előtt */
  idPrefix: string;
  /** A Shelly.GetDeviceInfo `model` mezője */
  model: string;
  /** A Shelly.GetDeviceInfo `app` mezője */
  app: string;
  /** Megjelenített terméknév */
  name: string;
}

const SHELLY_3EM_63: ShellyModelInfo = {
  idPrefix: 'shelly3em63g3',
  model: 'S3EM-003CXCEU63',
  app: 'S3EM63G3',
  name: 'Shelly 3EM-63T Gen3',
};

/**
 * Azonosítók és modellkódok generációnként. Az 1PM Gen3 és a 2PM Gen4 gyártói
 * forrásból származik; a többi sor a névmintából következtetett, valós eszközzel
 * ellenőrizendő (lásd docs/technikai-specifikacio.md, „Azonosítók”).
 */
export const SHELLY_MODELS: Record<
  ShellyDeviceType,
  Record<ShellyGeneration, ShellyModelInfo>
> = {
  'shelly-1pm': {
    2: {
      idPrefix: 'shellyplus1pm',
      model: 'SNSW-001P16EU',
      app: 'Plus1PM',
      name: 'Shelly Plus 1PM',
    },
    3: {
      idPrefix: 'shelly1pmg3',
      model: 'S3SW-001P16EU',
      app: 'S1PMG3',
      name: 'Shelly 1PM Gen3',
    },
    4: {
      idPrefix: 'shelly1pmg4',
      model: 'S4SW-001P16EU',
      app: 'S1PMG4',
      name: 'Shelly 1PM Gen4',
    },
  },
  'shelly-2pm': {
    2: {
      idPrefix: 'shellyplus2pm',
      model: 'SNSW-102P16EU',
      app: 'Plus2PM',
      name: 'Shelly Plus 2PM',
    },
    3: {
      idPrefix: 'shelly2pmg3',
      model: 'S3SW-002P16EU',
      app: 'S2PMG3',
      name: 'Shelly 2PM Gen3',
    },
    4: {
      idPrefix: 'shelly2pmg4',
      model: 'S4SW-002P16EU',
      app: 'S2PMG4',
      name: 'Shelly 2PM Gen4',
    },
  },
  // Csak Gen3 létezik; a többi generáció sora ugyanaz, hogy a tábla teljes maradjon
  // (a választást a SHELLY_TYPE_GENERATIONS korlátozza). A modellkód és az SSID
  // gyártói forrásból származik, az `app` a névmintából következtetett.
  'shelly-3em-63': {
    2: SHELLY_3EM_63,
    3: SHELLY_3EM_63,
    4: SHELLY_3EM_63,
  },
};

/** Shelly eszközazonosító, pl. shelly1pmg3-a8032abe54dc. */
export function shellyDeviceId(
  type: ShellyDeviceType,
  generation: ShellyGeneration,
  mac: string,
): string {
  return `${SHELLY_MODELS[type][generation].idPrefix}-${mac.toLowerCase()}`;
}

export interface ShellyConfig {
  generation: ShellyGeneration;
  /** pl. shellyplus1pm-a8032abe54dc, shelly1pmg3-a8032abe54dc */
  deviceId: string;
  /** null = deviceId */
  topicPrefix: string | null;
  rpcNtf: boolean;
  statusNtf: boolean;
  enableControl: boolean;
  addon: { enabled: boolean; sensorCount: number };
  /** Csak a 3EM-63-nál: a mérőprofil (alapértéke triphase). */
  emProfile?: ShellyEmProfile;
}

/** Az Add-on első hőmérőjének komponensazonosítója (temperature:100). */
export const SHELLY_ADDON_FIRST_ID = 100;
/** Az Add-onra köthető DS18B20 hőmérők legnagyobb száma. */
export const SHELLY_ADDON_MAX_SENSORS = 5;

/** A hőmérő megengedett tartománya (°C), a DS18B20 adatlapja szerint. */
export const TEMPERATURE_MIN_C = -55;
export const TEMPERATURE_MAX_C = 125;

/** A ténylegesen használt topic-előtag: a megadott előtag, vagy ha nincs, az eszközazonosító. */
export function shellyTopicPrefix(
  config: Pick<ShellyConfig, 'topicPrefix' | 'deviceId'>,
): string {
  return config.topicPrefix || config.deviceId;
}

/**
 * Fronius GEN24 inverter (opcionális Smart Meterrel és akkumulátorral). Nem MQTT-n,
 * hanem a Solar API-n (HTTP, JSON) érhető el; a szimulátor a saját portján,
 * eszközönként külön útvonal-előtaggal szolgálja ki: /api/fronius/<deviceId>.
 */
export interface FroniusConfig {
  /** Az útvonal-előtag azonosítója, pl. gen24-a1b2c3; eszközök között egyedi. */
  deviceId: string;
  /** Symo GEN24: 3, Primo GEN24: 1 */
  phases: 1 | 3;
  /** A Solar API-beli inverterazonosító (alap: 1). */
  inverterDeviceId: number;
  /** Van-e Smart Meter a betáplálási ponton. */
  hasMeter: boolean;
  /** A Smart Meter azonosítója a Solar API-ban (alap: 0). */
  meterDeviceId: number;
  /** Van-e akkumulátor (GEN24 Plus). */
  hasBattery: boolean;
}

/** A Fronius inverter (GEN24) állítható és számolt állapota. */
export interface InverterState {
  /** W, napelemes (DC) termelés, ≥ 0 */
  pvPower: number;
  /** W, akkumulátor: + kisütés (az inverter felé), − töltés */
  batteryPower: number;
  /** %, az akkumulátor töltöttsége */
  soc: number;
  /** V, az inverter fázisfeszültségei (L1, L2, L3; egyfázisúnál csak az első számít) */
  voltages: [number, number, number];
  /** Wh, az inverter által leadott AC energia (E_Total) */
  energyTotalWh: number;
  energyUpdatedAt: string;
}

/** Az inverter teljesítményhatárai (W). */
export const INVERTER_PV_MAX = 30000;
export const INVERTER_BATTERY_MAX = 15000;

/** PUT /api/devices/:id/inverter törzse; csak a megadott mezők változnak. */
export type SetInverterRequest = Partial<
  Pick<
    InverterState,
    'pvPower' | 'batteryPower' | 'soc' | 'voltages' | 'energyTotalWh'
  >
>;

/** A Fronius eszköz Solar API-útvonalának előtagja a szimulátoron belül. */
export function froniusBasePath(config: Pick<FroniusConfig, 'deviceId'>): string {
  return `/api/fronius/${config.deviceId}`;
}

/** Fronius útvonal-azonosító: kisbetű, szám, kötőjel. */
export const FRONIUS_DEVICE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

export interface TasmotaConfig {
  /** 12 hex jegy, nagybetűs; a discovery topicjához */
  mac: string;
  topic: string;
  fullTopic: string;
  groupTopic: string;
  relayCount: number;
  hasEnergy: boolean;
  sensorCount: number;
  discovery: boolean;
  telePeriod: number;
  publishOnChange: boolean;
  powerRetain: boolean;
}

export const TASMOTA_MAX_RELAYS = 8;
export const TASMOTA_MAX_SENSORS = 8;
export const TASMOTA_TELEPERIOD_MIN = 10;
export const TASMOTA_TELEPERIOD_MAX = 3600;

/** A Tasmota alapértékei (FullTopic, GroupTopic, TelePeriod, SetOption-ök). */
export const TASMOTA_DEFAULTS = {
  fullTopic: '%prefix%/%topic%/',
  groupTopic: 'tasmotas',
  telePeriod: 300,
  publishOnChange: true,
  powerRetain: false,
} as const;

export type TasmotaPrefix = 'cmnd' | 'stat' | 'tele';

/** Az alapértelmezett topic a MAC utolsó hat jegyéből, pl. tasmota_BE54DC. */
export function defaultTasmotaTopic(mac: string): string {
  return `tasmota_${mac.slice(-6).toUpperCase()}`;
}

function resolveFullTopic(
  fullTopic: string,
  topic: string,
  mac: string,
  prefix: TasmotaPrefix,
  command: string,
): string {
  let resolved = fullTopic
    .replaceAll('%prefix%', prefix)
    .replaceAll('%topic%', topic)
    .replaceAll('%id%', mac.slice(-6).toUpperCase());
  if (!resolved.endsWith('/')) resolved += '/';
  return resolved + command;
}

/** Az eszköz teljes topicja egy előtaggal, pl. stat/tasmota_BE54DC/RESULT. */
export function tasmotaTopic(
  config: Pick<TasmotaConfig, 'fullTopic' | 'topic' | 'mac'>,
  prefix: TasmotaPrefix,
  command = '',
): string {
  return resolveFullTopic(
    config.fullTopic,
    config.topic,
    config.mac,
    prefix,
    command,
  );
}

/** A csoporttopic parancstopicja, pl. cmnd/tasmotas/POWER. */
export function tasmotaGroupTopic(
  config: Pick<TasmotaConfig, 'fullTopic' | 'groupTopic' | 'mac'>,
  command = '',
): string {
  return resolveFullTopic(
    config.fullTopic,
    config.groupTopic,
    config.mac,
    'cmnd',
    command,
  );
}

/** A relé kulcsa: egy relénél POWER, többnél POWER1 … POWERn. */
export function tasmotaPowerKey(relayCount: number, index: number): string {
  return relayCount === 1 ? 'POWER' : `POWER${index + 1}`;
}

/** A hőmérő kulcsa: egynél DS18B20, többnél DS18B20-1 … DS18B20-n. */
export function tasmotaSensorKey(sensorCount: number, index: number): string {
  return sensorCount === 1 ? 'DS18B20' : `DS18B20-${index + 1}`;
}

export interface MeterState {
  loadPower: number;
  voltage: number;
  currentOverride: number | null;
  powerFactor: number;
  frequency: number;
  energyTotalWh: number;
  energyTodayWh: number;
  energyYesterdayWh: number;
  energyUpdatedAt: string;
}

/**
 * Egy energiamérő-csatorna (fázis) állapota. A teljesítmény előjeles: pozitív a
 * vételezés (fogyasztás), negatív a visszatáplálás; a vételezett és a visszatáplált
 * energia külön számlálón nő.
 */
export interface EnergyChannelState {
  index: number;
  /** W, előjeles */
  power: number;
  voltage: number;
  /** 0–1, a teljesítmény előjelétől független */
  powerFactor: number;
  frequency: number;
  /** A; null = a teljesítményből számolt */
  currentOverride: number | null;
  /** Wh, vételezett energia */
  energyImportWh: number;
  /** Wh, visszatáplált energia */
  energyExportWh: number;
  energyUpdatedAt: string;
}

/** Egy csatorna teljesítményének korlátja (W, abszolút érték): 63 A × 300 V felett. */
export const CHANNEL_POWER_MAX = 20000;

/** PUT /api/devices/:id/channels/:index törzse; csak a megadott mezők változnak. */
export type SetChannelRequest = Partial<
  Pick<
    EnergyChannelState,
    | 'power'
    | 'voltage'
    | 'powerFactor'
    | 'frequency'
    | 'currentOverride'
    | 'energyImportWh'
    | 'energyExportWh'
  >
>;

export interface SwitchState {
  index: number;
  output: boolean;
  source: string;
  meter?: MeterState;
}

export type TemperatureError = 'read' | 'out_of_range';

export interface TemperatureState {
  index: number;
  address: string;
  tC: number | null;
  error: TemperatureError | null;
}

export interface Device {
  id: string;
  name: string;
  type: DeviceType;
  enabled: boolean;
  shelly?: ShellyConfig;
  tasmota?: TasmotaConfig;
  fronius?: FroniusConfig;
  /**
   * Egyfázisú eszköznél (Shelly 1PM/2PM, Tasmota, egyfázisú Fronius) a ház melyik
   * fázisára kötött; ez az energiamonitor-konfiguráció alapértelmezett fázisa.
   * Háromfázisú eszköznél (3EM-63, Symo) hiányzik.
   */
  phase?: PhaseId;
  switches: SwitchState[];
  sensors: TemperatureState[];
  /**
   * Energiamérő-csatornák (Shelly 3EM-63: A, B, C; Fronius Smart Meter: a fázisai);
   * más típusnál hiányzik.
   */
  channels?: EnergyChannelState[];
  /** Fronius inverter állapota; más típusnál hiányzik. */
  inverter?: InverterState;
}

export type DeviceRunStatus = 'online' | 'offline';

/** Egy eszköz, ahogy az API kiadja: a tárolt adatok és a futási állapot. */
export interface DeviceView extends Device {
  status: DeviceRunStatus;
}

/** A Tasmota beállításai felvételkor; az elhagyott mezők alapértéket kapnak. */
export interface TasmotaSettings {
  /** 12 hexadecimális jegy; elhagyva véletlenszerű */
  mac?: string;
  /** elhagyva tasmota_<a MAC utolsó hat jegye> */
  topic?: string;
  fullTopic?: string;
  groupTopic?: string;
  relayCount: number;
  hasEnergy: boolean;
  sensorCount: number;
  telePeriod?: number;
  publishOnChange?: boolean;
  powerRetain?: boolean;
  /** Tasmota discovery (Home Assistant Tasmota integráció); alapból kikapcsolva */
  discovery?: boolean;
}

/** A Tasmota discovery topicja a MAC-címmel, pl. tasmota/discovery/A8032ABE54DC/config. */
export function tasmotaDiscoveryTopic(
  mac: string,
  kind: 'config' | 'sensors',
): string {
  return `tasmota/discovery/${mac.toUpperCase()}/${kind}`;
}

/** A Fronius beállításai felvételkor; az elhagyott mezők alapértéket kapnak. */
export interface FroniusSettings {
  /** elhagyva gen24-<6 véletlen hex jegy> */
  deviceId?: string;
  phases?: 1 | 3;
  inverterDeviceId?: number;
  hasMeter?: boolean;
  meterDeviceId?: number;
  hasBattery?: boolean;
}

/** POST /api/devices törzse; a típusnak megfelelő beállítás kötelező. */
export interface CreateDeviceRequest {
  name: string;
  type: DeviceType;
  enabled?: boolean;
  tasmota?: TasmotaSettings;
  fronius?: FroniusSettings;
  /** Egyfázisú eszköznél a fázis; elhagyva L1. Háromfázisúnál nem adható meg. */
  phase?: PhaseId;
  shelly?: {
    generation: ShellyGeneration;
    /** 12 hexadecimális jegy; elhagyva véletlenszerű */
    mac?: string;
    topicPrefix?: string | null;
    rpcNtf?: boolean;
    statusNtf?: boolean;
    enableControl?: boolean;
    addon?: { enabled: boolean; sensorCount: number };
    /** Csak 3EM-63: mérőprofil, alapértéke triphase */
    emProfile?: ShellyEmProfile;
  };
}

/** PATCH /api/devices/:id törzse; az elhagyott mezők nem változnak. */
export interface UpdateDeviceRequest {
  name?: string;
  shelly?: {
    /** null vagy üres: az eszközazonosító lesz az előtag */
    topicPrefix?: string | null;
    rpcNtf?: boolean;
    statusNtf?: boolean;
    enableControl?: boolean;
    /** Változásakor az eszköz újraindul, mint a valódi a perifériák átállítása után */
    addon?: { enabled: boolean; sensorCount: number };
    /** Csak 3EM-63; változásakor az eszköz újraindul, mint a valódi a profilváltás után */
    emProfile?: ShellyEmProfile;
  };
  /** A relék, a mérő vagy a hőmérők számának változásakor az eszköz újraindul. */
  tasmota?: Partial<Omit<TasmotaSettings, 'mac'>>;
  /** A fázisszám és a mérő, akkumulátor megléte is állítható; az azonosító nem. */
  fronius?: Partial<Omit<FroniusSettings, 'deviceId'>>;
  /** Egyfázisú eszköznél a fázis. */
  phase?: PhaseId;
}

/** PUT /api/devices/:id/sensors/:index törzse. */
export interface SetSensorRequest {
  /** °C; null csak hibával együtt */
  tC?: number | null;
  /** Szenzorhiba szimulációja; null: nincs hiba */
  error?: TemperatureError | null;
}

/** A brokerbeállítás, ahogy az adatbázisban és a környezetben él (jelszóval). */
export interface BrokerSettings {
  host: string;
  port: number;
  tls: boolean;
  username: string | null;
  password: string | null;
}

export type BrokerConnectionStatus =
  'disconnected' | 'connecting' | 'connected' | 'error';

export interface BrokerConnection {
  status: BrokerConnectionStatus;
  /** Az utolsó hiba szövege, ha a kapcsolat nem él */
  error?: string;
}

/** A GET /api/broker válasza: a jelszó soha nem megy ki. */
export interface BrokerSettingsView {
  host: string;
  port: number;
  tls: boolean;
  username: string | null;
  hasPassword: boolean;
  /** true, ha a beállítás környezeti változóból jön, és nem szerkeszthető */
  managedByEnv: boolean;
  /** A közös MQTT-kapcsolat pillanatnyi állapota */
  connection: BrokerConnection;
}

export interface BrokerTestResult {
  ok: boolean;
  error?: string;
}

export interface HealthStatus {
  status: 'ok';
  version: string;
  mqtt: BrokerConnectionStatus;
}

export const DEFAULT_BROKER_SETTINGS: BrokerSettings = {
  host: 'localhost',
  port: 1883,
  tls: false,
  username: null,
  password: null,
};

/** Egy eszköz küldött vagy fogadott MQTT-üzenete az üzenetnaplóban. */
export interface MqttLogEntry {
  deviceId: string;
  /** ISO időbélyeg */
  ts: string;
  direction: 'in' | 'out';
  topic: string;
  payload: string;
  retain: boolean;
}

/** A GET /api/events (SSE) eseményei: az esemény neve a `type`, a törzse a `data`. */
export type SimEvent =
  | { type: 'device.updated'; data: DeviceView }
  | { type: 'device.removed'; data: { id: string } }
  | { type: 'device.connection'; data: { id: string; status: DeviceRunStatus } }
  | { type: 'broker.status'; data: BrokerConnection }
  | { type: 'mqtt.message'; data: MqttLogEntry };

export type SimEventType = SimEvent['type'];

export const SIM_EVENT_TYPES: readonly SimEventType[] = [
  'device.updated',
  'device.removed',
  'device.connection',
  'broker.status',
  'mqtt.message',
];

/** A közös kapcsolat saját állapottopicja; ez a kapcsolat egyetlen végakarata (LWT). */
export const SIMULATOR_STATUS_TOPIC = 'iot-simulator/status';

/** A generált Home Assistant konfiguráció fájlneve. */
export const HOMEASSISTANT_CONFIG_FILE = 'iot_simulator.yaml';

/**
 * Ide mentse a felhasználó a generált konfigurációt, a docker-compose.yml-hez képest;
 * a compose ezt a mappát csatolja a Home Assistant csomagkönyvtárának.
 */
export const HOMEASSISTANT_PACKAGES_DIR = 'homeassistant/packages';
/** A Home Assistant /config mappája a docker-compose.yml mellett (configuration.yaml, .storage, adatbázis). */
export const HOMEASSISTANT_DATA_DIR = 'homeassistant';
/** A Mosquitto konfigurációja és adatai a docker-compose.yml mellett. */
export const MOSQUITTO_DATA_DIR = 'mosquitto';
export const HOMEASSISTANT_CONFIG_PATH = `${HOMEASSISTANT_PACKAGES_DIR}/${HOMEASSISTANT_CONFIG_FILE}`;
/** A Node-RED /data mappája a docker-compose.yml mellett. */
export const NODERED_DATA_DIR = 'node-red';
/** A szimulátor /data mappája a docker-compose.yml mellett. */
export const SIMULATOR_DATA_DIR = 'simulator';
/** Ide kell menteni a konfiguráció exportját, ha a szimulátor ezzel induljon (kezdő eszközlista). */
export const SIMULATOR_SEED_PATH = `${SIMULATOR_DATA_DIR}/devices.json`;
/** A szimulátor képének alapértelmezett neve; a saját docker-compose.yml is ezen a néven építi. */
export const SIMULATOR_DEFAULT_IMAGE = 'iot-device-simulator:latest';

/** Az energiamonitor (a repó energy-monitor alkalmazása) mappája a compose mellett. */
export const ENERGY_MONITOR_DATA_DIR = 'energy-monitor';
/** A generált energiamonitor-konfiguráció fájlneve. */
export const ENERGY_MONITOR_CONFIG_FILE = 'energy.yaml';
/** A generált konfiguráció helye a compose mellett; a konténer /config mappája. */
export const ENERGY_MONITOR_CONFIG_PATH = `${ENERGY_MONITOR_DATA_DIR}/config/${ENERGY_MONITOR_CONFIG_FILE}`;
/** Az energiamonitor helyben épített képe (docker build -f energy-monitor/Dockerfile). */
export const ENERGY_MONITOR_DEFAULT_IMAGE = 'energy-monitor:latest';

export type PhaseId = 'L1' | 'L2' | 'L3';
export const PHASE_IDS: readonly PhaseId[] = ['L1', 'L2', 'L3'];

/** Az energiamonitor-konfiguráció generálásának beállításai. */
export interface EnergyMonitorOptions {
  /** A konfigurációba kerülő eszközök; elhagyva mind. */
  ids?: string[];
  /**
   * A központi (hálózati) mérő eszköze: Fronius Smart Meterrel, Shelly 3EM-63 vagy
   * mérős Tasmota. Elhagyva az első alkalmas (Fronius, majd 3EM-63); null: nincs
   * hálózati mérő (szigetüzem).
   */
  gridId?: string | null;
  /**
   * Egyfázisú mérők fázisa a házban, kulcs: `<eszköz-id>:<kapcsoló sorszáma>`,
   * Froniusnál `<eszköz-id>:inverter`; elhagyva az eszköznél elmentett fázis (L1).
   */
  phases?: Record<string, PhaseId>;
  /** Az energiamonitor MQTT-brokere (a compose-ban az MQTT_URL felülírja). */
  mqtt: { url: string; username?: string | null };
  /** A szimulátor címe, amelyen az energiamonitor a Fronius Solar API-t éri el. */
  simulatorUrl: string;
}

/** Egy mérő az energiamonitor-konfigurációban (a felület fázisválasztójához). */
export interface EnergyMonitorMeter {
  /** A fázis-hozzárendelés kulcsa (lásd EnergyMonitorOptions.phases). */
  key: string;
  /** Az energiamonitorbeli azonosító. */
  id: string;
  name: string;
  role: 'grid' | 'source' | 'consumer';
  /** Az energiamonitor mérőtípusa, pl. shelly-gen2, fronius-gen24. */
  type: string;
  phases: 1 | 3;
  /** Egyfázisúnál a fázis; háromfázisúnál null. */
  phase: PhaseId | null;
}

/** POST /api/energy-monitor/config válasza. */
export interface EnergyMonitorConfigResult {
  yaml: string;
  meters: EnergyMonitorMeter[];
  /** A hálózati mérőnek választható eszközök. */
  gridCandidates: { id: string; name: string }[];
  /** A ténylegesen választott hálózati mérő eszköze; null: nincs. */
  gridId: string | null;
  warnings: string[];
}

/** A generált docker-compose.yml beállításai (POST /api/homeassistant/compose). */
export interface ComposeOptions {
  mosquitto: {
    /** Legyen-e Mosquitto broker a compose-ban. */
    enabled: boolean;
    /** Jelszavas védelem; null vagy hiányzik: névtelen kapcsolódás. */
    auth?: { username: string; password: string } | null;
  };
  /** Csak ha nincs generált Mosquitto: a használandó broker. */
  broker?: {
    host: string;
    port: number;
    username?: string | null;
    password?: string | null;
  } | null;
  nodeRed: { enabled: boolean };
  simulator: {
    enabled: boolean;
    /** A gépen már meglévő kép neve; a compose nem építi és nem tölti le. */
    image: string;
    /** Első induláskor a SIMULATOR_SEED_PATH fájlból töltse be az eszközöket. */
    seedDevices: boolean;
  };
  /**
   * Az energiamonitor (a repó energy-monitor alkalmazása); a konfigurációját az
   * ENERGY_MONITOR_CONFIG_PATH útvonalról olvassa. Hiányzik: nincs benne.
   */
  energyMonitor?: {
    enabled: boolean;
    /** A gépen már meglévő kép neve; a compose nem építi és nem tölti le. */
    image: string;
  };
}

/** Az alapbeállítás: Mosquitto jelszó nélkül, Node-RED és szimulátor nélkül. */
export const DEFAULT_COMPOSE_OPTIONS: ComposeOptions = {
  mosquitto: { enabled: true, auth: null },
  broker: null,
  nodeRed: { enabled: false },
  simulator: { enabled: false, image: SIMULATOR_DEFAULT_IMAGE, seedDevices: false },
  energyMonitor: { enabled: false, image: ENERGY_MONITOR_DEFAULT_IMAGE },
};

/** A generált compose és a hozzá tartozó figyelmeztetések. */
export interface HomeAssistantComposeResult {
  compose: string;
  warnings: string[];
}

/** A GET /api/homeassistant/config válasza. */
export interface HomeAssistantConfigResult {
  /** A configuration.yaml-ba másolható `mqtt:` blokk */
  yaml: string;
  /** docker-compose.yml az alapbeállításokkal (DEFAULT_COMPOSE_OPTIONS); a fenti konfigurációt a HOMEASSISTANT_CONFIG_PATH útvonalról tölti be */
  compose: string;
  /** A konfigurációba került eszközök száma */
  deviceCount: number;
  /** A létrehozott entitások száma */
  entityCount: number;
  /** Figyelmeztetések (kihagyott eszközök, korlátozott állapotjelentés) */
  warnings: string[];
}

/** A JSON konfigurációs fájl formátumának verziója. */
export const CONFIG_FILE_VERSION = 1;

/**
 * Az import módja. `seed`: csak üres adatbázisba tölt; `merge`: a fájlban szereplő
 * eszközöket létrehozza vagy frissíti, a többit békén hagyja; `replace`: az eszközlista
 * pontosan a fájl tartalma lesz.
 */
export type ImportMode = 'seed' | 'merge' | 'replace';
export const IMPORT_MODES: readonly ImportMode[] = ['seed', 'merge', 'replace'];

/** A mérő fájlban megadható mezői; a hiányzók az alapértéket (frissítésnél a meglévőt) kapják. */
export type ConfigFileMeter = Partial<Omit<MeterState, 'energyUpdatedAt'>>;

export interface ConfigFileSwitch {
  index: number;
  output?: boolean;
  meter?: ConfigFileMeter;
}

export interface ConfigFileSensor {
  index: number;
  /** A DS18B20 64 bites címe (16 hex jegy); elhagyva a meglévő vagy egy új cím. */
  address?: string;
  tC?: number | null;
  error?: TemperatureError | null;
}

/** Egy energiamérő-csatorna a fájlban; a hiányzó mezők alapértéket (frissítésnél a meglévőt) kapnak. */
export type ConfigFileChannel = { index: number } & Partial<
  Omit<EnergyChannelState, 'index' | 'energyUpdatedAt'>
>;

export interface ConfigFileDevice {
  name: string;
  type: DeviceType;
  enabled?: boolean;
  shelly?: Partial<Omit<ShellyConfig, 'deviceId' | 'generation'>> &
    Pick<ShellyConfig, 'deviceId' | 'generation'>;
  tasmota?: Partial<Omit<TasmotaConfig, 'topic'>> &
    Pick<TasmotaConfig, 'topic'>;
  /** Kezdő vagy pillanatnyi állapot; elhagyva frissítésnél a meglévő marad. */
  switches?: ConfigFileSwitch[];
  sensors?: ConfigFileSensor[];
  channels?: ConfigFileChannel[];
  fronius?: Partial<Omit<FroniusConfig, 'deviceId'>> &
    Pick<FroniusConfig, 'deviceId'>;
  inverter?: Partial<Omit<InverterState, 'energyUpdatedAt'>>;
  /** Egyfázisú eszköznél a fázis; elhagyva L1. */
  phase?: PhaseId;
}

/** Az import és az export közös formátuma. */
export interface ConfigFile {
  version: typeof CONFIG_FILE_VERSION;
  /** Az export ideje; importnál nincs jelentősége. */
  exportedAt?: string;
  /** A broker címe jelszó nélkül; környezeti változós beállításnál importkor figyelmen kívül marad. */
  broker?: { url: string; username?: string | null } | null;
  devices: ConfigFileDevice[];
}

/** Egy eszköz az import összesítőjében. */
export interface ImportItem {
  name: string;
  type: DeviceType;
  /** A Shelly deviceId, ill. a Tasmota topic: ez azonosítja az eszközt importkor. */
  identity: string;
}

/** Az import (vagy a dryRun) eredménye. */
export interface ImportSummary {
  mode: ImportMode;
  /** Igaz, ha az import ténylegesen beíródott (dryRun és kihagyott seed esetén hamis). */
  applied: boolean;
  /** `seed` módban igaz, ha az adatbázisban már voltak eszközök, ezért semmi sem történt. */
  skipped: boolean;
  created: ImportItem[];
  updated: ImportItem[];
  unchanged: ImportItem[];
  removed: ImportItem[];
  /** A broker szakasz sorsa: nincs a fájlban, változatlan, frissül, vagy (MQTT_URL miatt) figyelmen kívül marad. */
  broker: 'absent' | 'unchanged' | 'updated' | 'ignored';
}

/** Mezőszintű importhiba; a `path` pl. `devices[2].shelly.generation`. */
export interface ImportError {
  path: string;
  /** Az érintett eszköz neve a fájlból, ha a hiba egy eszközhöz tartozik. */
  device?: string;
  message: string;
}

/** A hibás importra adott 400-as válasz törzse. */
export interface ImportErrorResponse {
  message: string;
  errors: ImportError[];
}

/** Az MQTT-csoportnév megengedett alakja: angol ábécé betűi, számok és kötőjel. */
export const MQTT_GROUP_NAME_PATTERN = /^[A-Za-z0-9-]+$/;
export const MQTT_GROUP_NAME_MAX = 64;
export const GROUP_NAME_MAX = 255;

/**
 * MQTT-csoportnév a megnevezésből, ha a felhasználó nem adott meg: ékezetek nélkül,
 * kisbetűvel, a nem megengedett karakterek helyén kötőjellel („Nappali lámpák” →
 * „nappali-lampak”). Üres eredmény helyett „csoport”.
 */
export function mqttGroupName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MQTT_GROUP_NAME_MAX)
    .replace(/-+$/, '');
  return slug || 'csoport';
}

/** Egy kapcsoló a csoportban: az eszköz és a kapcsoló sorszáma. */
export interface SwitchGroupMember {
  deviceId: string;
  switchIndex: number;
}

/** Kapcsolócsoport. */
export interface SwitchGroup {
  id: string;
  name: string;
  /** Ebből képződnek majd a csoport MQTT-topicjai. */
  mqttName: string;
  members: SwitchGroupMember[];
  createdAt: string;
  updatedAt: string;
}

/** Létrehozás és módosítás törzse; üres vagy hiányzó mqttName esetén a megnevezésből képződik. */
export interface SwitchGroupRequest {
  name: string;
  mqttName?: string | null;
  members: SwitchGroupMember[];
}
