import {
  type Device,
  ENERGY_MONITOR_CONFIG_PATH,
  type EnergyMonitorConfigResult,
  type EnergyMonitorMeter,
  type EnergyMonitorOptions,
  froniusBasePath,
  isEnergyMeterType,
  type PhaseId,
  shellyTopicPrefix,
} from '@iot-sim/shared';
import { stringify } from 'yaml';

/**
 * Az energiamonitor (energy-monitor/) konfigurációja a szimulált eszközökből.
 * A mezők és a típusok az energiamonitor `energy.yaml` formátumát követik
 * (energy-monitor/backend/src/config/energy-config.ts, ill. a README
 * „Konfiguráció” szakasza).
 */

/** Az energiamonitor foglalt csomópontazonosítói. */
const RESERVED_IDS = new Set(['rest', 'house']);

/** A Fronius lekérdezési időközei (az energiamonitor mintakonfigurációja szerint). */
const FRONIUS_POLL_MS = 2000;
const FRONIUS_TIMEOUT_MS = 1500;
const FRONIUS_PHASE_WEIGHTS_MS = 20000;

type Yaml = Record<string, unknown>;

interface Built {
  meter: EnergyMonitorMeter;
  yaml: Yaml;
}

/** Az energiamonitor azonosítója: ékezet nélkül, [a-z0-9-], legfeljebb 64 karakter. */
function slug(value: string): string {
  const base = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return base || 'meter';
}

class Ids {
  private readonly used = new Set(RESERVED_IDS);

  take(name: string): string {
    const base = slug(name);
    let id = base;
    for (let n = 2; this.used.has(id); n++) id = `${base}-${n}`;
    this.used.add(id);
    return id;
  }
}

/** Alkalmas-e az eszköz hálózati (központi) mérőnek. */
export function isGridCandidate(device: Device): boolean {
  if (device.fronius) return device.fronius.hasMeter;
  if (isEnergyMeterType(device.type)) return true;
  return device.tasmota?.hasEnergy ?? false;
}

/** Az automatikusan választott hálózati mérő: Fronius Smart Meter, majd 3EM-63. */
function autoGrid(devices: readonly Device[]): Device | undefined {
  return (
    devices.find((d) => d.fronius?.hasMeter) ??
    devices.find((d) => isEnergyMeterType(d.type))
  );
}

export function buildEnergyMonitorConfig(
  all: readonly Device[],
  options: EnergyMonitorOptions,
  timeZone: string,
  now: Date = new Date(),
): EnergyMonitorConfigResult {
  const wanted = options.ids ? new Set(options.ids) : null;
  const devices = all.filter((d) => !wanted || wanted.has(d.id));
  const warnings: string[] = [];
  const ids = new Ids();
  // A felületen választott fázis, különben az eszköznél elmentett, végül L1.
  const byId = new Map(devices.map((d) => [d.id, d]));
  const phaseOf = (key: string): PhaseId =>
    options.phases?.[key] ??
    byId.get(key.slice(0, key.lastIndexOf(':')))?.phase ??
    'L1';
  const base = options.simulatorUrl.replace(/\/+$/, '');

  const gridDevice =
    options.gridId === null
      ? undefined
      : options.gridId !== undefined
        ? devices.find((d) => d.id === options.gridId && isGridCandidate(d))
        : autoGrid(devices);
  if (options.gridId && !gridDevice) {
    warnings.push(
      'A választott hálózati mérő nincs a kiválasztott eszközök között, vagy nem alkalmas rá; a konfiguráció hálózati mérő nélkül készült.',
    );
  }

  let grid: Built | null = null;
  const sources: Built[] = [];
  const consumers: Built[] = [];

  for (const device of devices) {
    if (!device.enabled) {
      warnings.push(
        `${device.name}: le van kapcsolva, az energiamonitorban elérhetetlenként (0 W-tal) jelenik meg, amíg vissza nem kapcsolod.`,
      );
    }
    const isGrid = device === gridDevice;

    if (device.fronius) {
      const f = device.fronius;
      const host = `${base}${froniusBasePath(f)}`;
      const key = `${device.id}:inverter`;
      const phase = f.phases === 1 ? phaseOf(key) : null;
      const id = ids.take(device.name);
      sources.push({
        meter: {
          key,
          id,
          name: device.name,
          role: 'source',
          type: 'fronius-gen24',
          phases: f.phases,
          phase,
        },
        yaml: {
          id,
          name: device.name,
          type: 'fronius-gen24',
          phases: f.phases,
          ...(phase ? { phase } : {}),
          host,
          deviceId: f.inverterDeviceId,
          pollIntervalMs: FRONIUS_POLL_MS,
          timeoutMs: FRONIUS_TIMEOUT_MS,
          phaseWeightsIntervalMs: f.phases === 3 ? FRONIUS_PHASE_WEIGHTS_MS : 0,
        },
      });
      if (isGrid) {
        const meterKey = `${device.id}:meter`;
        const meterPhase = f.phases === 1 ? phaseOf(meterKey) : null;
        const meterId = ids.take(`${device.name} smart meter`);
        const name = `${device.name} – Smart Meter`;
        grid = {
          meter: {
            key: meterKey,
            id: meterId,
            name,
            role: 'grid',
            type: 'fronius-meter',
            phases: f.phases,
            phase: meterPhase,
          },
          yaml: {
            id: meterId,
            name,
            type: 'fronius-meter',
            phases: f.phases,
            ...(meterPhase ? { phase: meterPhase } : {}),
            host,
            deviceId: f.meterDeviceId,
            pollIntervalMs: FRONIUS_POLL_MS,
            timeoutMs: FRONIUS_TIMEOUT_MS,
          },
        };
      } else if (f.hasMeter) {
        warnings.push(
          `${device.name}: a Smart Meter kimaradt, mert nem ez a hálózati mérő (a Fronius mérője csak hálózati mérő lehet).`,
        );
      }
      continue;
    }

    if (device.shelly && isEnergyMeterType(device.type)) {
      const profile = device.shelly.emProfile ?? 'triphase';
      const key = `${device.id}:em`;
      const id = ids.take(device.name);
      const built: Built = {
        meter: {
          key,
          id,
          name: device.name,
          role: isGrid ? 'grid' : 'consumer',
          type: 'shelly-3em-gen3',
          phases: 3,
          phase: null,
        },
        yaml: {
          id,
          name: device.name,
          type: 'shelly-3em-gen3',
          phases: 3,
          topicPrefix: shellyTopicPrefix(device.shelly),
          profile,
        },
      };
      if (isGrid) grid = built;
      else consumers.push(built);
      if (profile === 'monophase') {
        warnings.push(
          `${device.name}: monophase profilban az energiamonitor a három csatornát az L1, L2, L3 fázisnak veszi.`,
        );
      }
      continue;
    }

    if (device.shelly) {
      const prefix = shellyTopicPrefix(device.shelly);
      for (const state of device.switches) {
        if (!state.meter) continue;
        const key = `${device.id}:${state.index}`;
        const name =
          device.switches.length > 1
            ? `${device.name} – Kimenet ${state.index + 1}`
            : device.name;
        const id = ids.take(name);
        const phase = phaseOf(key);
        consumers.push({
          meter: {
            key,
            id,
            name,
            role: 'consumer',
            type: 'shelly-gen2',
            phases: 1,
            phase,
          },
          yaml: {
            id,
            name,
            type: 'shelly-gen2',
            phases: 1,
            phase,
            topicPrefix: prefix,
            component: `switch:${state.index}`,
          },
        });
      }
      continue;
    }

    if (device.tasmota) {
      const t = device.tasmota;
      if (!t.hasEnergy) {
        warnings.push(`${device.name}: kimaradt, mert nincs fogyasztásmérője.`);
        continue;
      }
      // Az egyetlen ENERGY blokk az egész eszközt méri, a relék számától függetlenül.
      const key = `${device.id}:0`;
      const id = ids.take(device.name);
      const phase = phaseOf(key);
      const built: Built = {
        meter: {
          key,
          id,
          name: device.name,
          role: isGrid ? 'grid' : 'consumer',
          type: 'tasmota',
          phases: 1,
          phase,
        },
        yaml: {
          id,
          name: device.name,
          type: 'tasmota',
          phases: 1,
          phase,
          topic: t.topic,
          fullTopic: t.fullTopic,
        },
      };
      if (isGrid) grid = built;
      else consumers.push(built);
    }
  }

  if (!grid) {
    warnings.push(
      'Nincs hálózati mérő: az energiamonitor szigetüzemként számol (a házat csak a források látják el).',
    );
  }
  if (sources.length === 0 && consumers.length === 0 && !grid) {
    warnings.push('Nincs egyetlen mérő sem a kiválasztott eszközök között.');
  }

  const mqtt: Yaml = { url: options.mqtt.url };
  if (options.mqtt.username) mqtt.username = options.mqtt.username;
  mqtt.clientId = 'energy-monitor';
  const body: Yaml = {
    mqtt,
    shellyPollIntervalMs: 15000,
    tasmotaPollIntervalMs: 10000,
    energy: { enabled: true, timeZone },
    grid: grid ? (grid as Built).yaml : null,
    sources: sources.map((s) => s.yaml),
    consumers: consumers.map((c) => c.yaml),
  };

  const header = [
    '# Energiamonitor-konfiguráció az IoT szimulátor eszközeihez.',
    `# Generálva: ${now.toISOString()}.`,
    `# A generált docker-compose.yml mellé ide mentsd: ${ENERGY_MONITOR_CONFIG_PATH}`,
    '# Önálló futtatásnál: ENERGY_CONFIG=<ez a fájl> (lásd energy-monitor/README.md).',
    ...(options.mqtt.username
      ? [
          '# A broker jelszava nincs a fájlban: MQTT_PASSWORD környezeti változóval add meg',
          '# (a generált compose ezt beállítja).',
        ]
      : []),
    '#',
    '# Előjelek: hálózat + = vételezés, − = betáplálás; forrás + = termelés; fogyasztó + = fogyasztás.',
    '',
  ].join('\n');

  return {
    yaml:
      header +
      stringify(body, {
        lineWidth: 0,
        aliasDuplicateObjects: false,
        nullStr: 'null',
      }),
    meters: [
      ...(grid ? [(grid as Built).meter] : []),
      ...sources.map((s) => s.meter),
      ...consumers.map((c) => c.meter),
    ],
    gridCandidates: devices
      .filter(isGridCandidate)
      .map((d) => ({ id: d.id, name: d.name })),
    gridId: gridDevice?.id ?? null,
    warnings,
  };
}
