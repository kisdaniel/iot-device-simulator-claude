import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ENERGY_PERIODS, type EnergyPeriod } from '@energy-monitor/shared';
import { Auth } from './core/auth';
import { EnergyApi } from './core/energy-api';
import { EnergySocket } from './core/energy-socket';
import { Schematic } from './schematic/schematic';
import {
  energySnapshot,
  formatEnergy,
  formatPower,
  type ViewMode,
} from './schematic/schematic-layout';

const MODE_KEY = 'energy-monitor.viewMode';
const PERIOD_KEY = 'energy-monitor.period';

/** A választó: élő teljesítmény vagy az aktuális időszak energiája. */
export type DisplayPeriod = 'live' | EnergyPeriod;

export const PERIOD_OPTIONS: { value: DisplayPeriod; label: string; scope: string }[] = [
  { value: 'live', label: 'Pillanatnyi', scope: 'most' },
  { value: 'hour', label: 'Óra', scope: 'ebben az órában' },
  { value: 'day', label: 'Nap', scope: 'ma' },
  { value: 'week', label: 'Hét', scope: 'ezen a héten' },
  { value: 'month', label: 'Hónap', scope: 'ebben a hónapban' },
  { value: 'year', label: 'Év', scope: 'idén' },
];

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // a választás csak erre a munkamenetre marad meg
  }
}

const sinceFormat = new Intl.DateTimeFormat('hu-HU', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

@Component({
  selector: 'app-root',
  imports: [Schematic, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly auth = inject(Auth);
  protected readonly socket = inject(EnergySocket);
  protected password = '';
  protected readonly energyApi = inject(EnergyApi);
  protected readonly mode = signal<ViewMode>(stored(MODE_KEY, ['1', '3'], '1') === '3' ? 3 : 1);
  protected readonly period = signal<DisplayPeriod>(
    stored<DisplayPeriod>(PERIOD_KEY, ['live', ...ENERGY_PERIODS], 'live'),
  );
  protected readonly periods = PERIOD_OPTIONS;
  protected readonly Math = Math;

  constructor() {
    // Adat csak belépés után (vagy kikapcsolt védelemnél) jön.
    effect(() => {
      if (this.auth.state() === 'ready') {
        this.socket.start();
        this.energyApi.select(this.period() === 'live' ? null : (this.period() as EnergyPeriod));
      } else {
        this.socket.stop();
        this.energyApi.select(null);
      }
    });
  }

  protected async submitLogin(): Promise<void> {
    await this.auth.login(this.password);
    if (this.auth.state() === 'ready') this.password = '';
  }

  protected readonly isLive = computed(() => this.period() === 'live');
  protected readonly scope = computed(
    () => PERIOD_OPTIONS.find((p) => p.value === this.period())?.scope ?? '',
  );
  /** Az ábrának átadott összesítés; élő nézetben null. */
  protected readonly energy = computed(() => (this.isLive() ? null : this.energyApi.summary()));
  protected readonly format = computed(() => (this.isLive() ? formatPower : formatEnergy));
  protected readonly since = computed(() => {
    const summary = this.energy();
    return summary ? sinceFormat.format(new Date(summary.from)) : null;
  });

  protected readonly summary = computed(() => {
    const live = this.socket.snapshot();
    if (!live) return null;
    const energy = this.energy();
    if (!this.isLive() && !energy) return null;
    const s = energy ? energySnapshot(live, energy) : live;
    const grid = live.grid ? energy?.nodes[live.grid.id] : undefined;
    // Ugyanaz, mint a főmérőnél: energiamérleg nézetben a mérleg, 3 fázisnál a fázisok szerint.
    const threePhase = this.mode() === 3;
    const sum = (v: number[]) => v[0] + v[1] + v[2];
    return {
      /** Szigetüzem: nincs hálózati mérő. */
      island: s.grid === null,
      grid: s.grid?.total ?? 0,
      /** Összesítő nézetben a vételezés és a betáplálás (a nézet szerint). */
      gridImport: grid ? (threePhase ? sum(grid.pos) : grid.posSum) : null,
      gridExport: grid ? (threePhase ? sum(grid.neg) : grid.negSum) : null,
      production: s.sources.reduce((sum, src) => sum + src.total, 0),
      pv: s.sources.reduce((sum, src) => sum + (src.inverter?.pv ?? 0), 0),
      house: s.house.total,
      rest: s.rest.total,
      measured: s.consumers.reduce((sum, c) => sum + c.total, 0),
      offline: energy
        ? []
        : [s.grid, ...s.sources, ...s.consumers]
            .filter((n): n is NonNullable<typeof n> => n !== null && !n.online)
            .map((n) => n.name),
    };
  });

  protected setMode(mode: ViewMode): void {
    this.mode.set(mode);
    store(MODE_KEY, String(mode));
  }

  protected setPeriod(period: DisplayPeriod): void {
    this.period.set(period);
    store(PERIOD_KEY, period);
    if (this.auth.state() === 'ready') this.energyApi.select(period === 'live' ? null : period);
  }
}
