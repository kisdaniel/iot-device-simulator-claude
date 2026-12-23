import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { EnergySocket } from './core/energy-socket';
import { Schematic } from './schematic/schematic';
import { formatPower, type ViewMode } from './schematic/schematic-layout';

const MODE_KEY = 'energy-monitor.viewMode';

function storedMode(): ViewMode {
  try {
    return localStorage.getItem(MODE_KEY) === '3' ? 3 : 1;
  } catch {
    return 1;
  }
}

@Component({
  selector: 'app-root',
  imports: [Schematic],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly socket = inject(EnergySocket);
  protected readonly mode = signal<ViewMode>(storedMode());
  protected readonly format = formatPower;
  protected readonly Math = Math;

  protected readonly summary = computed(() => {
    const s = this.socket.snapshot();
    if (!s) return null;
    const production = s.sources.reduce((sum, src) => sum + src.total, 0);
    const pv = s.sources.reduce((sum, src) => sum + (src.inverter?.pv ?? 0), 0);
    return {
      grid: s.grid.total,
      production,
      pv,
      house: s.house.total,
      rest: s.rest.total,
      measured: s.consumers.reduce((sum, c) => sum + c.total, 0),
      offline: [s.grid, ...s.sources, ...s.consumers].filter((n) => !n.online).map((n) => n.name),
    };
  });

  protected setMode(mode: ViewMode): void {
    this.mode.set(mode);
    try {
      localStorage.setItem(MODE_KEY, String(mode));
    } catch {
      // a választás csak erre a munkamenetre marad meg
    }
  }
}
