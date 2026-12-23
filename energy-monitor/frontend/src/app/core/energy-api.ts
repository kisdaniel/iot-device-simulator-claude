import { inject, Injectable, type OnDestroy, signal } from '@angular/core';
import type { EnergyPeriod, EnergySummary } from '@energy-monitor/shared';
import { Auth } from './auth';

const REFRESH_MS = 10_000;

/** Az időszakos energiaösszesítés lekérdezése; kiválasztott időszaknál 10 s-onként frissít. */
@Injectable({ providedIn: 'root' })
export class EnergyApi implements OnDestroy {
  readonly summary = signal<EnergySummary | null>(null);
  readonly error = signal<string | null>(null);

  private period: EnergyPeriod | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private request = 0;
  private readonly auth = inject(Auth);

  /** Időszak választása; null = élő nézet (nincs lekérdezés). */
  select(period: EnergyPeriod | null): void {
    if (period === this.period) return;
    this.period = period;
    this.summary.set(null);
    this.error.set(null);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (period === null) return;
    void this.load();
    this.timer = setInterval(() => void this.load(), REFRESH_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async load(): Promise<void> {
    const period = this.period;
    if (period === null) return;
    const id = ++this.request;
    try {
      const response = await fetch(`/api/energy?period=${period}`);
      if (response.status === 401) {
        this.auth.unauthorized();
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? `HTTP ${response.status}`);
      }
      const summary = (await response.json()) as EnergySummary;
      if (id === this.request) {
        this.summary.set(summary);
        this.error.set(null);
      }
    } catch (err) {
      if (id === this.request) this.error.set((err as Error).message);
    }
  }
}
