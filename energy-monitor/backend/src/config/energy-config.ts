import { readFileSync } from 'node:fs';
import {
  HOUSE_NODE_ID,
  ICON_PRESETS,
  isValidIcon,
  type MeterType,
  PHASE_IDS,
  type PhaseCount,
  type PhaseId,
} from '@energy-monitor/shared';
import { parse as parseYaml } from 'yaml';
import { isPasswordHash } from '../auth/password.js';

export type MeterRole = 'grid' | 'source' | 'consumer';

interface MeterBase {
  id: string;
  name: string;
  phases: PhaseCount;
  /** Egyfázisú mérőnél a fázis; háromfázisúnál null. */
  phase: PhaseId | null;
  /** Az előjel megfordítása (pl. fordítva felszerelt áramváltó). */
  invert: boolean;
  /** Mérőnkénti elavulási idő (ms); null = a globális staleAfterMs. */
  staleAfterMs: number | null;
  /**
   * Háromfázisú mérőnél: a mérő 1., 2., 3. fázisa a házban melyik fázis
   * (pl. [L2, L3, L1]); null = azonos (L1, L2, L3).
   */
  phaseMap: [PhaseId, PhaseId, PhaseId] | null;
  /** Egyedi ikon az ábrán (ICON_PRESETS név vagy bi-…); null = alapértelmezett. */
  icon: string | null;
}

/**
 * Tasmota energiamérő: tele/<topic>/SENSOR és stat/<topic>/STATUS10 üzenetek
 * ENERGY.Power mezője (több csatornánál tömb).
 */
export interface TasmotaMeterConfig extends MeterBase {
  type: 'tasmota';
  /** Az eszköz Topic beállítása, pl. tasmota_BE54DC */
  topic: string;
  /** Az eszköz FullTopic beállítása; alap: %prefix%/%topic%/ */
  fullTopic: string;
  /** Egyfázisú mérésnél a csatorna a Power tömbben (0-tól). */
  channel: number;
}

/**
 * Shelly Gen1 (1PM, Plug S, EM, 3EM stb.): a <előtag>/relay/<n>/power vagy
 * <előtag>/emeter/<n>/power topicon küldött egyszerű számérték (W).
 */
export interface ShellyGen1MeterConfig extends MeterBase {
  type: 'shelly-gen1';
  /** A teljes topic-előtag, pl. shellies/shelly-power-1 */
  topicPrefix: string;
  meter: 'relay' | 'emeter';
  /** Egyfázisú mérésnél a csatorna; háromfázisú emeternél 0..2 = L1..L3. */
  channel: number;
}

/** Shelly Gen2/Gen3/Gen4 egycsatornás mérés: switch:N, cover:N, pm1:N vagy em1:N komponens. */
export interface ShellyGen2MeterConfig extends MeterBase {
  type: 'shelly-gen2';
  topicPrefix: string;
  component: string;
}

/** Shelly 3EM-63T Gen3: háromfázisú (em:0) vagy monofázisú profil (em1:0..2). */
export interface Shelly3emMeterConfig extends MeterBase {
  type: 'shelly-3em-gen3';
  topicPrefix: string;
  profile: 'triphase' | 'monophase';
}

interface FroniusBase extends MeterBase {
  /** Az inverter címe, pl. http://192.168.1.50 */
  host: string;
  deviceId: number;
  pollIntervalMs: number;
  timeoutMs: number;
}

/** A Fronius inverterhez kötött Fronius Smart Meter, a Solar API-n át olvasva. */
export interface FroniusMeterConfig extends FroniusBase {
  type: 'fronius-meter';
}

/** Fronius Symo/Primo GEN24 inverter mint áramforrás, a Solar API-n át olvasva. */
export interface FroniusGen24Config extends FroniusBase {
  type: 'fronius-gen24';
  /**
   * A fázisonkénti arány (3PInverterData) lekérdezésének időköze (ms);
   * 0 = nincs lekérdezés, a teljesítmény egyenlően oszlik el a fázisok között.
   */
  phaseWeightsIntervalMs: number;
}

export type MeterConfig =
  | TasmotaMeterConfig
  | ShellyGen1MeterConfig
  | ShellyGen2MeterConfig
  | Shelly3emMeterConfig
  | FroniusMeterConfig
  | FroniusGen24Config;

export type ShellyMeterConfig = ShellyGen2MeterConfig | Shelly3emMeterConfig;
/** A Gen1 alapértelmezett elavulási ideje: a teljesítményt csak kb. 30 s-onként küldi. */
export const GEN1_DEFAULT_STALE_MS = 90_000;
export type FroniusConfig = FroniusMeterConfig | FroniusGen24Config;

export interface MqttConfig {
  url: string;
  username: string | null;
  password: string | null;
  clientId: string;
}

export interface EnergyStorageConfig {
  /** Energiaösszesítés be/ki. */
  enabled: boolean;
  /** Mintavétel az integráláshoz (ms). */
  sampleIntervalMs: number;
  /** A memóriában gyűjtött értékek adatbázisba írása (ms). */
  flushIntervalMs: number;
  /** Az időszakok (nap, hét…) határainak időzónája, pl. Europe/Budapest. */
  timeZone: string;
}

export interface AuthConfig {
  /** scrypt hash (npm run hash-password); ezzel vagy a password mezővel kapcsol be a védelem. */
  passwordHash: string | null;
  /** Sima jelszó; csak ha nincs hash (nem javasolt, inkább Secretből AUTH_PASSWORD). */
  password: string | null;
  /** A belépés érvényessége (óra). */
  sessionTtlHours: number;
  /** A munkamenet-sütik aláírókulcsa; null = induláskor véletlen (újraindításkor ki kell lépni). */
  sessionSecret: string | null;
}

export interface EnergyConfig {
  mqtt: MqttConfig;
  auth: AuthConfig;
  energy: EnergyStorageConfig;
  /** Milyen gyakran megy pillanatkép a WebSocketre (ms). */
  publishIntervalMs: number;
  /** Ennyi idő után számít egy mérő elérhetetlennek, ha nem jött tőle adat (ms). */
  staleAfterMs: number;
  /** Shelly.GetStatus lekérdezés MQTT RPC-n ilyen időközönként (ms); 0 = kikapcsolva. */
  shellyPollIntervalMs: number;
  /** Tasmota "Status 10" lekérdezés ilyen időközönként (ms); 0 = csak a TelePeriod üzenetek. */
  tasmotaPollIntervalMs: number;
  /** A központi (hálózati) mérő; szigetüzemben (nincs hálózat) null. */
  grid: MeterConfig | null;
  sources: MeterConfig[];
  consumers: MeterConfig[];
}

export class ConfigValidationError extends Error {
  constructor(
    readonly file: string,
    readonly problems: string[],
  ) {
    super(`Hibás konfiguráció (${file}):\n- ${problems.join('\n- ')}`);
  }
}

const ALLOWED_TYPES: Record<MeterRole, readonly MeterType[]> = {
  grid: [
    'shelly-gen1',
    'shelly-gen2',
    'shelly-3em-gen3',
    'tasmota',
    'fronius-meter',
  ],
  source: ['fronius-gen24'],
  consumer: ['shelly-gen1', 'shelly-gen2', 'shelly-3em-gen3', 'tasmota'],
};

const SHELLY_COMPONENT = /^(switch|cover|pm1|em1):\d+$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** A számolt „nem mért fogyasztás” csomópont foglalt azonosítója. */
export const REST_NODE_ID = 'rest';
/** Foglalt azonosítók: a számolt csomópontoké. */
const RESERVED_IDS = [REST_NODE_ID, HOUSE_NODE_ID];

type Raw = Record<string, unknown>;

class Reader {
  constructor(readonly problems: string[]) {}

  obj(value: unknown, path: string): Raw | null {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Raw;
    this.problems.push(`${path}: objektum kell`);
    return null;
  }

  str(raw: Raw, key: string, path: string, fallback?: string): string {
    const value = raw[key];
    if (value === undefined || value === null || value === '') {
      if (fallback !== undefined) return fallback;
      this.problems.push(`${path}.${key}: kötelező szöveg`);
      return '';
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
      this.problems.push(`${path}.${key}: szöveg kell`);
      return fallback ?? '';
    }
    return String(value).trim();
  }

  optStr(raw: Raw, key: string, path: string): string | null {
    const value = raw[key];
    if (value === undefined || value === null || value === '') return null;
    return this.str(raw, key, path);
  }

  int(
    raw: Raw,
    key: string,
    path: string,
    fallback: number,
    min: number,
    max: number,
  ): number {
    const value = raw[key];
    if (value === undefined || value === null) return fallback;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < min ||
      value > max
    ) {
      this.problems.push(
        `${path}.${key}: ${min} és ${max} közötti egész szám kell, ez érkezett: ${JSON.stringify(value)}`,
      );
      return fallback;
    }
    return value;
  }

  bool(raw: Raw, key: string, path: string, fallback: boolean): boolean {
    const value = raw[key];
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'boolean') {
      this.problems.push(`${path}.${key}: true vagy false kell`);
      return fallback;
    }
    return value;
  }

  oneOf<T extends string | number>(
    raw: Raw,
    key: string,
    path: string,
    allowed: readonly T[],
    fallback: T | undefined,
  ): T {
    const value = raw[key];
    if (value === undefined || value === null) {
      if (fallback !== undefined) return fallback;
      this.problems.push(
        `${path}.${key}: kötelező, lehetséges értékek: ${allowed.join(', ')}`,
      );
      return allowed[0];
    }
    if ((allowed as readonly unknown[]).includes(value)) return value as T;
    this.problems.push(
      `${path}.${key}: lehetséges értékek: ${allowed.join(', ')}; ez érkezett: ${JSON.stringify(value)}`,
    );
    return fallback ?? allowed[0];
  }
}

function defaultPhases(type: MeterType): PhaseCount {
  return type === 'shelly-gen2' || type === 'shelly-gen1' || type === 'tasmota'
    ? 1
    : 3;
}

/** A jelszóbeállítások ellenőrzése (a fájlból és a környezeti változókkal felülírva is). */
export function authProblems(auth: AuthConfig, path: string): string[] {
  const problems: string[] = [];
  if (auth.passwordHash && auth.password)
    problems.push(
      `${path}: a passwordHash és a password közül csak az egyik adható meg`,
    );
  if (auth.passwordHash && !isPasswordHash(auth.passwordHash))
    problems.push(
      `${path}.passwordHash: scrypt$… alakú hash kell; előállítása: npm run hash-password -w energy-monitor/backend`,
    );
  if (auth.password !== null && auth.password.length < 8)
    problems.push(`${path}.password: legalább 8 karakter legyen`);
  if (auth.sessionSecret !== null && auth.sessionSecret.length < 32)
    problems.push(
      `${path}.sessionSecret: legalább 32 karakter legyen (pl. openssl rand -hex 32)`,
    );
  return problems;
}

function parseIcon(r: Reader, raw: Raw, path: string): string | null {
  const icon = r.optStr(raw, 'icon', path);
  if (icon !== null && !isValidIcon(icon))
    r.problems.push(
      `${path}.icon: beépített név (${ICON_PRESETS.join(', ')}) vagy Bootstrap Icons név bi- előtaggal (pl. bi-cup-hot); ez érkezett: "${icon}"`,
    );
  return icon;
}

function parsePhaseMap(
  r: Reader,
  raw: Raw,
  path: string,
  phases: PhaseCount,
): [PhaseId, PhaseId, PhaseId] | null {
  const value = raw.phaseMap;
  if (value === undefined || value === null) return null;
  if (phases !== 3) {
    r.problems.push(
      `${path}.phaseMap: csak háromfázisú mérőnél adható meg (egyfázisúnál a phase mező való)`,
    );
    return null;
  }
  const ok =
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((p) => (PHASE_IDS as readonly unknown[]).includes(p)) &&
    new Set(value).size === 3;
  if (!ok) {
    r.problems.push(
      `${path}.phaseMap: az L1, L2, L3 egy sorrendje kell, pl. [L2, L3, L1]; ez érkezett: ${JSON.stringify(value)}`,
    );
    return null;
  }
  return value as [PhaseId, PhaseId, PhaseId];
}

function parseMeter(
  r: Reader,
  value: unknown,
  path: string,
  role: MeterRole,
): MeterConfig | null {
  const raw = r.obj(value, path);
  if (!raw) return null;

  const id = r.str(raw, 'id', path);
  if (id && !ID_PATTERN.test(id))
    r.problems.push(
      `${path}.id: csak betű, szám, kötőjel és aláhúzás lehet (legfeljebb 64 karakter)`,
    );
  if (RESERVED_IDS.includes(id))
    r.problems.push(`${path}.id: a "${id}" azonosító foglalt`);

  const type = r.oneOf<MeterType>(
    raw,
    'type',
    path,
    ALLOWED_TYPES[role],
    undefined,
  );
  const phases = r.oneOf<PhaseCount>(
    raw,
    'phases',
    path,
    [1, 3],
    defaultPhases(type),
  );
  const phase: PhaseId | null =
    phases === 1 ? r.oneOf(raw, 'phase', path, PHASE_IDS, 'L1') : null;

  const base: MeterBase = {
    id,
    name: r.str(raw, 'name', path, id),
    phases,
    phase,
    invert: r.bool(raw, 'invert', path, false),
    staleAfterMs:
      raw.staleAfterMs === undefined || raw.staleAfterMs === null
        ? type === 'shelly-gen1'
          ? GEN1_DEFAULT_STALE_MS
          : null
        : r.int(raw, 'staleAfterMs', path, 30_000, 1000, 3_600_000),
    phaseMap: parsePhaseMap(r, raw, path, phases),
    icon: parseIcon(r, raw, path),
  };

  switch (type) {
    case 'tasmota': {
      const fullTopic = r.str(raw, 'fullTopic', path, '%prefix%/%topic%/');
      if (!fullTopic.includes('%prefix%') || !fullTopic.includes('%topic%'))
        r.problems.push(
          `${path}.fullTopic: tartalmaznia kell a %prefix% és a %topic% részt (alap: %prefix%/%topic%/)`,
        );
      return {
        ...base,
        type,
        topic: r.str(raw, 'topic', path),
        fullTopic: fullTopic.endsWith('/') ? fullTopic : `${fullTopic}/`,
        channel: r.int(raw, 'channel', path, 0, 0, 15),
      };
    }
    case 'shelly-gen1': {
      const meter = r.oneOf(
        raw,
        'meter',
        path,
        ['relay', 'emeter'] as const,
        'relay',
      );
      if (phases === 3 && meter !== 'emeter')
        r.problems.push(
          `${path}.phases: háromfázisú Gen1 mérés csak emeterrel lehet (Shelly 3EM: meter: emeter); relénél phases: 1`,
        );
      const topicPrefix = r.str(raw, 'topicPrefix', path).replace(/\/+$/, '');
      return {
        ...base,
        type,
        topicPrefix,
        meter,
        channel: r.int(raw, 'channel', path, 0, 0, 15),
      };
    }
    case 'shelly-gen2': {
      if (phases !== 1)
        r.problems.push(
          `${path}.phases: a shelly-gen2 típus egyfázisú (phases: 1); háromfázisú mérőhöz a shelly-3em-gen3 típus való`,
        );
      const component = r.str(raw, 'component', path, 'switch:0');
      if (!SHELLY_COMPONENT.test(component))
        r.problems.push(
          `${path}.component: switch:N, cover:N, pm1:N vagy em1:N alakú kell, ez érkezett: "${component}"`,
        );
      return {
        ...base,
        type,
        topicPrefix: r.str(raw, 'topicPrefix', path),
        component,
      };
    }
    case 'shelly-3em-gen3':
      if (phases !== 3)
        r.problems.push(
          `${path}.phases: a shelly-3em-gen3 háromfázisú (phases: 3); egyetlen csatornájához a shelly-gen2 típust használd em1:N komponenssel`,
        );
      return {
        ...base,
        type,
        topicPrefix: r.str(raw, 'topicPrefix', path),
        profile: r.oneOf(
          raw,
          'profile',
          path,
          ['triphase', 'monophase'] as const,
          'triphase',
        ),
      };
    case 'fronius-meter':
    case 'fronius-gen24': {
      const host = r.str(raw, 'host', path).replace(/\/+$/, '');
      if (host && !/^https?:\/\//.test(host))
        r.problems.push(
          `${path}.host: http:// vagy https:// kezdetű cím kell, pl. http://192.168.1.50`,
        );
      const common = {
        ...base,
        host,
        deviceId: r.int(
          raw,
          'deviceId',
          path,
          type === 'fronius-meter' ? 0 : 1,
          0,
          255,
        ),
        pollIntervalMs: r.int(raw, 'pollIntervalMs', path, 2000, 500, 600_000),
        timeoutMs: r.int(raw, 'timeoutMs', path, 1500, 100, 60_000),
      };
      if (type === 'fronius-meter') return { ...common, type };
      return {
        ...common,
        type,
        phaseWeightsIntervalMs: r.int(
          raw,
          'phaseWeightsIntervalMs',
          path,
          20_000,
          0,
          3_600_000,
        ),
      };
    }
  }
}

function parseMeterList(
  r: Reader,
  value: unknown,
  path: string,
  role: MeterRole,
): MeterConfig[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    r.problems.push(`${path}: lista kell`);
    return [];
  }
  return value
    .map((item, i) => parseMeter(r, item, `${path}[${i}]`, role))
    .filter((m): m is MeterConfig => m !== null);
}

/** Ellenőrzi a beolvasott (YAML/JSON) konfigurációt; hibánál minden problémát egyszerre jelez. */
export function parseEnergyConfig(
  value: unknown,
  file = '<config>',
): EnergyConfig {
  const problems: string[] = [];
  const r = new Reader(problems);
  const root = r.obj(value, 'a konfiguráció gyökere') ?? {};

  const mqttRaw = r.obj(root.mqtt ?? {}, 'mqtt') ?? {};
  const mqtt: MqttConfig = {
    url: r.str(mqttRaw, 'url', 'mqtt', 'mqtt://localhost:1883'),
    username: r.optStr(mqttRaw, 'username', 'mqtt'),
    password: r.optStr(mqttRaw, 'password', 'mqtt'),
    clientId: r.str(
      mqttRaw,
      'clientId',
      'mqtt',
      `energy-monitor-${Math.random().toString(16).slice(2, 10)}`,
    ),
  };
  if (!/^(mqtts?|wss?):\/\//.test(mqtt.url))
    problems.push(
      `mqtt.url: mqtt://, mqtts://, ws:// vagy wss:// kezdetű cím kell, ez érkezett: "${mqtt.url}"`,
    );

  let grid: MeterConfig | null = null;
  // Szigetüzemben nincs hálózati mérő: a grid elhagyható (vagy null).
  if (root.grid !== undefined && root.grid !== null)
    grid = parseMeter(r, root.grid, 'grid', 'grid');

  const energyRaw = r.obj(root.energy ?? {}, 'energy') ?? {};
  const defaultZone =
    process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const timeZone = r.str(energyRaw, 'timeZone', 'energy', defaultZone);
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    problems.push(
      `energy.timeZone: ismeretlen időzóna: "${timeZone}" (pl. Europe/Budapest)`,
    );
  }
  const energy: EnergyStorageConfig = {
    enabled: r.bool(energyRaw, 'enabled', 'energy', true),
    sampleIntervalMs: r.int(
      energyRaw,
      'sampleIntervalMs',
      'energy',
      1000,
      100,
      60_000,
    ),
    flushIntervalMs: r.int(
      energyRaw,
      'flushIntervalMs',
      'energy',
      60_000,
      1000,
      3_600_000,
    ),
    timeZone,
  };

  const authRaw = r.obj(root.auth ?? {}, 'auth') ?? {};
  const auth: AuthConfig = {
    passwordHash: r.optStr(authRaw, 'passwordHash', 'auth'),
    password: r.optStr(authRaw, 'password', 'auth'),
    sessionTtlHours: r.int(
      authRaw,
      'sessionTtlHours',
      'auth',
      720,
      1,
      24 * 366,
    ),
    sessionSecret: r.optStr(authRaw, 'sessionSecret', 'auth'),
  };
  problems.push(...authProblems(auth, 'auth'));

  const config: EnergyConfig = {
    mqtt,
    auth,
    energy,
    publishIntervalMs: r.int(root, 'publishIntervalMs', '', 1000, 100, 60_000),
    staleAfterMs: r.int(root, 'staleAfterMs', '', 30_000, 1000, 3_600_000),
    shellyPollIntervalMs: r.int(
      root,
      'shellyPollIntervalMs',
      '',
      15_000,
      0,
      3_600_000,
    ),
    tasmotaPollIntervalMs: r.int(
      root,
      'tasmotaPollIntervalMs',
      '',
      10_000,
      0,
      3_600_000,
    ),
    grid,
    sources: parseMeterList(r, root.sources, 'sources', 'source'),
    consumers: parseMeterList(r, root.consumers, 'consumers', 'consumer'),
  };

  if (!config.grid && config.sources.length === 0)
    problems.push(
      'grid: a központi mérő hiányzik, és áramforrás sincs; hálózatra kötött rendszerhez grid, szigetüzemhez legalább egy sources elem kell',
    );

  const seen = new Set<string>();
  for (const meter of allMeters(config)) {
    if (!meter?.id) continue;
    if (seen.has(meter.id))
      problems.push(`id: a(z) "${meter.id}" azonosító többször szerepel`);
    seen.add(meter.id);
  }

  // A gyökérszintű kulcsok hibaüzenetében ne legyen vezető pont.
  const cleaned = problems.map((p) => p.replace(/^\./, ''));
  if (cleaned.length > 0) throw new ConfigValidationError(file, cleaned);
  return config;
}

export function allMeters(config: EnergyConfig): MeterConfig[] {
  return [config.grid, ...config.sources, ...config.consumers].filter(
    (m): m is MeterConfig => m !== null && m !== undefined,
  );
}

/** Beolvassa a YAML (vagy JSON) konfigurációs fájlt. */
export function loadEnergyConfig(file: string): EnergyConfig {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new ConfigValidationError(file, [
      `a fájl nem olvasható (${(err as Error).message})`,
    ]);
  }
  let value: unknown;
  try {
    value = parseYaml(text);
  } catch (err) {
    throw new ConfigValidationError(file, [
      `nem értelmezhető YAML (${(err as Error).message})`,
    ]);
  }
  return parseEnergyConfig(value, file);
}
