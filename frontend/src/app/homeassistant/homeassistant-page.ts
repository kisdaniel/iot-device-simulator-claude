import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  type BrokerSettingsView,
  type ComposeOptions,
  DEFAULT_COMPOSE_OPTIONS,
  type DeviceView,
  ENERGY_MONITOR_CONFIG_PATH,
  ENERGY_MONITOR_DATA_DIR,
  type EnergyMonitorConfigResult,
  type EnergyMonitorMeter,
  type EnergyMonitorOptions,
  PHASE_IDS,
  type PhaseId,
  HOMEASSISTANT_CONFIG_PATH,
  HOMEASSISTANT_DATA_DIR,
  type HomeAssistantComposeResult,
  type HomeAssistantConfigResult,
  MOSQUITTO_DATA_DIR,
  NODERED_DATA_DIR,
  SIMULATOR_DATA_DIR,
} from '@iot-sim/shared';
import { Api, errorMessage, homeAssistantParams } from '../core/api';
import { DeviceStore } from '../core/device-store';
import { identity, typeLabel } from '../devices/device-labels';
import { ComposeOptionsForm } from './compose-options-form';

/** Ennyi ms-ot vár a compose előnézete a beállítások utolsó változása után. */
export const COMPOSE_DEBOUNCE_MS = 300;

/** A megjelenített fájlok: a Home Assistant konfiguráció, a compose és az energiamonitoré. */
export type HomeAssistantView = 'config' | 'compose' | 'energy';

/** Az energiamonitor-konfiguráció célja: a generált compose vagy önálló futtatás. */
export type EnergyTarget = 'compose' | 'standalone';

/**
 * Az energiamonitor brokere és a szimulátor címe a cél szerint. A compose-ban a
 * szolgáltatásnevek (mosquitto, simulator), önállóan a szimulátor saját brokere és címe.
 */
export function energyConnection(
  target: EnergyTarget,
  compose: ComposeOptions,
  broker: BrokerSettingsView | null,
  origin: string,
): Pick<EnergyMonitorOptions, 'mqtt' | 'simulatorUrl'> {
  if (target === 'compose') {
    const mqtt = compose.mosquitto.enabled
      ? { url: 'mqtt://mosquitto:1883', username: compose.mosquitto.auth?.username ?? null }
      : {
          url: `mqtt://${compose.broker?.host ?? 'localhost'}:${compose.broker?.port ?? 1883}`,
          username: compose.broker?.username ?? null,
        };
    return {
      mqtt,
      simulatorUrl: compose.simulator.enabled
        ? 'http://simulator:3000'
        : 'http://host.docker.internal:3000',
    };
  }
  return {
    mqtt: {
      url: `${broker?.tls ? 'mqtts' : 'mqtt'}://${broker?.host ?? 'localhost'}:${broker?.port ?? 1883}`,
      username: broker?.username ?? null,
    },
    simulatorUrl: origin,
  };
}

/**
 * Home Assistant MQTT-konfiguráció a felvett eszközökből, és egy docker-compose.yml
 * Home Assistanttel, valamint választhatóan Mosquittóval, Node-RED-del és magával a
 * szimulátorral: kiválasztás, beállítások, előnézet, másolás és letöltés. A fájlokat a
 * backend állítja elő; a felület megmutatja, hová kell menteni őket.
 */
@Component({
  selector: 'app-homeassistant-page',
  imports: [RouterLink, ComposeOptionsForm],
  templateUrl: './homeassistant-page.html',
})
export class HomeAssistantPage {
  private readonly api = inject(Api);
  protected readonly store = inject(DeviceStore);

  /** A kizárt eszközök; alapból minden eszköz benne van, az újak is. */
  protected readonly excluded = signal<ReadonlySet<string>>(new Set());
  protected readonly includeDiscovered = signal(false);
  protected readonly result = signal<HomeAssistantConfigResult | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly view = signal<HomeAssistantView>('config');

  /** Ide kell menteni a konfigurációt a docker-compose.yml mellé. */
  protected readonly configPath = HOMEASSISTANT_CONFIG_PATH;

  /** A compose beállításai; null, ha az űrlap valamelyik mezője hibás. */
  protected readonly composeOptions = signal<ComposeOptions | null>(DEFAULT_COMPOSE_OPTIONS);
  protected readonly composeResult = signal<HomeAssistantComposeResult | null>(null);
  protected readonly composeError = signal<string | null>(null);

  /** Az energiamonitor-konfiguráció beállításai és eredménye. */
  protected readonly energyTarget = signal<EnergyTarget>('compose');
  /** undefined: automatikus; null: nincs hálózati mérő. */
  protected readonly energyGrid = signal<string | null | undefined>(undefined);
  protected readonly energyPhases = signal<Record<string, PhaseId>>({});
  protected readonly energyResult = signal<EnergyMonitorConfigResult | null>(null);
  protected readonly energyError = signal<string | null>(null);
  private readonly broker = signal<BrokerSettingsView | null>(null);
  protected readonly energyConfigPath = ENERGY_MONITOR_CONFIG_PATH;
  protected readonly phaseIds = PHASE_IDS;

  protected readonly energyOptions = computed((): EnergyMonitorOptions => {
    const connection = energyConnection(
      this.energyTarget(),
      this.composeOptions() ?? DEFAULT_COMPOSE_OPTIONS,
      this.broker(),
      location.origin,
    );
    const grid = this.energyGrid();
    return {
      ...(this.allSelected() ? {} : { ids: this.selectedIds() }),
      ...(grid !== undefined ? { gridId: grid } : {}),
      phases: this.energyPhases(),
      ...connection,
    };
  });

  /** Az éppen látható fájl tartalma; ezt másolja a Másolás gomb. */
  protected readonly content = computed(() => {
    switch (this.view()) {
      case 'compose':
        return this.composeResult()?.compose ?? '';
      case 'energy':
        return this.energyResult()?.yaml ?? '';
      default:
        return this.result()?.yaml ?? '';
    }
  });
  protected readonly canExport = computed(() => {
    switch (this.view()) {
      case 'compose':
        return this.composeOptions() !== null && this.composeResult() !== null;
      case 'energy':
        return (this.energyResult()?.meters.length ?? 0) > 0;
      default:
        return (this.result()?.entityCount ?? 0) > 0;
    }
  });
  protected readonly warnings = computed(() => {
    switch (this.view()) {
      case 'compose':
        return this.composeResult()?.warnings ?? [];
      case 'energy':
        return this.energyResult()?.warnings ?? [];
      default:
        return this.result()?.warnings ?? [];
    }
  });

  /** A compose melletti mappák, ahová az adatok kerülnek. */
  protected readonly dataFolders = computed(() => {
    const options = this.composeOptions() ?? DEFAULT_COMPOSE_OPTIONS;
    return [
      HOMEASSISTANT_DATA_DIR,
      ...(options.mosquitto.enabled ? [MOSQUITTO_DATA_DIR] : []),
      ...(options.nodeRed.enabled ? [NODERED_DATA_DIR] : []),
      ...(options.simulator.enabled ? [SIMULATOR_DATA_DIR] : []),
      ...(options.energyMonitor?.enabled ? [ENERGY_MONITOR_DATA_DIR] : []),
    ].map((folder) => `${folder}/`);
  });

  protected readonly typeLabel = typeLabel;
  protected readonly identity = identity;

  protected readonly selectedIds = computed(() =>
    this.store
      .devices()
      .map((d) => d.id)
      .filter((id) => !this.excluded().has(id)),
  );
  protected readonly allSelected = computed(() => this.excluded().size === 0);

  /** A konfiguráció letöltésének címe a kiválasztás szerint (a compose POST-tal töltődik le). */
  protected readonly downloadUrl = computed(() => {
    const params = new URLSearchParams(
      homeAssistantParams(this.allSelected() ? null : this.selectedIds(), this.includeDiscovered()),
    ).toString();
    return `/api/homeassistant/config.yaml${params ? `?${params}` : ''}`;
  });

  constructor() {
    // Minden változásra (kiválasztás, eszközök, beállítások) újragenerál.
    effect(() => {
      if (!this.store.loaded()) return;
      const ids = this.allSelected() ? null : this.selectedIds();
      if (ids?.length === 0) {
        // Üres ids paraméter a backendnek „minden eszközt” jelentene.
        // A compose nem függ a kiválasztástól, ezért az előző marad.
        const compose = untracked(() => this.result()?.compose) ?? '';
        this.result.set({ yaml: '', compose, deviceCount: 0, entityCount: 0, warnings: [] });
        this.error.set(null);
        return;
      }
      this.api.homeAssistantConfig(ids, this.includeDiscovered()).subscribe({
        next: (result) => {
          this.result.set(result);
          this.error.set(null);
        },
        error: (err) => this.error.set(errorMessage(err)),
      });
    });

    // A compose a beállítások változására, rövid várakozás után frissül, hogy ne
    // menjen kérés minden leütésre. Hibás beállításnál az előző előnézet marad, de
    // a másolás és a letöltés tiltva van.
    effect((onCleanup) => {
      const options = this.composeOptions();
      if (!options) return;
      const timer = setTimeout(() => {
        this.api.homeAssistantCompose(options).subscribe({
          next: (result) => {
            this.composeResult.set(result);
            this.composeError.set(null);
          },
          error: (err) => this.composeError.set(errorMessage(err)),
        });
      }, COMPOSE_DEBOUNCE_MS);
      onCleanup(() => clearTimeout(timer));
    });

    this.api.getBroker().subscribe({
      next: (broker) => this.broker.set(broker),
      error: () => undefined,
    });

    // Az energiamonitor-konfiguráció a kiválasztás és a beállítások változására,
    // rövid várakozás után frissül (a compose beállításai is benne vannak).
    effect((onCleanup) => {
      if (!this.store.loaded()) return;
      this.store.devices();
      const options = this.energyOptions();
      const timer = setTimeout(() => {
        this.api.energyMonitorConfig(options).subscribe({
          next: (result) => {
            this.energyResult.set(result);
            this.energyError.set(null);
          },
          error: (err) => this.energyError.set(errorMessage(err)),
        });
      }, COMPOSE_DEBOUNCE_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected setEnergyTarget(event: Event): void {
    this.energyTarget.set((event.target as HTMLSelectElement).value as EnergyTarget);
  }

  protected setEnergyGrid(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.energyGrid.set(value === 'auto' ? undefined : value === 'none' ? null : value);
  }

  protected setPhase(meter: EnergyMonitorMeter, event: Event): void {
    const phase = (event.target as HTMLSelectElement).value as PhaseId;
    this.energyPhases.update((phases) => ({ ...phases, [meter.key]: phase }));
  }

  protected roleLabel(meter: EnergyMonitorMeter): string {
    return { grid: 'hálózat', source: 'forrás', consumer: 'fogyasztó' }[meter.role];
  }

  /** Az energiamonitor-konfiguráció letöltése fájlként. */
  protected downloadEnergy(): void {
    this.api.energyMonitorConfigFile(this.energyOptions()).subscribe({
      next: (blob) => saveBlob(blob, 'energy.yaml'),
      error: (err) => this.energyError.set(errorMessage(err)),
    });
  }

  /** A compose letöltése: POST, mert a beállítások jelszót is tartalmazhatnak. */
  protected downloadCompose(): void {
    const options = this.composeOptions();
    if (!options) return;
    this.api.homeAssistantComposeFile(options).subscribe({
      next: (blob) => saveBlob(blob, 'docker-compose.yml'),
      error: (err) => this.composeError.set(errorMessage(err)),
    });
  }

  protected isSelected(device: DeviceView): boolean {
    return !this.excluded().has(device.id);
  }

  protected toggle(device: DeviceView): void {
    this.excluded.update((set) => {
      const next = new Set(set);
      if (next.has(device.id)) next.delete(device.id);
      else next.add(device.id);
      return next;
    });
  }

  protected selectAll(selected: boolean): void {
    this.excluded.set(selected ? new Set() : new Set(this.store.devices().map((d) => d.id)));
  }

  protected show(view: HomeAssistantView): void {
    this.view.set(view);
    this.copied.set(false);
  }

  protected setIncludeDiscovered(event: Event): void {
    this.includeDiscovered.set((event.target as HTMLInputElement).checked);
  }

  protected async copy(): Promise<void> {
    const text = this.content();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.error.set('A vágólapra másolás nem sikerült; jelöld ki és másold kézzel.');
    }
  }
}

/** Egy letöltött fájl mentése a böngészővel. */
function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
