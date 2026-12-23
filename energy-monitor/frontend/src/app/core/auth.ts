import { Injectable, signal } from '@angular/core';
import type { AuthStatus } from '@energy-monitor/shared';

/** checking: az állapot lekérdezése; login: belépés kell; ready: használható (belépett vagy nincs védelem). */
export type AuthState = 'checking' | 'login' | 'ready';

const RETRY_MS = 3000;

/** Opcionális jelszóvédelem a frontenden: állapot, belépés, kijelentkezés. */
@Injectable({ providedIn: 'root' })
export class Auth {
  readonly state = signal<AuthState>('checking');
  readonly enabled = signal(false);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** Igaz, ha a backend nem érhető el az állapot lekérdezésekor. */
  readonly unreachable = signal(false);

  constructor() {
    void this.check();
  }

  async check(): Promise<void> {
    try {
      const response = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const status = (await response.json()) as AuthStatus;
      this.unreachable.set(false);
      this.enabled.set(status.enabled);
      this.state.set(status.authenticated ? 'ready' : 'login');
    } catch {
      this.unreachable.set(true);
      setTimeout(() => void this.check(), RETRY_MS);
    }
  }

  async login(password: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (response.ok) {
        this.state.set('ready');
        return;
      }
      if (response.status === 429) {
        const wait = Number(response.headers.get('retry-after') ?? 0);
        this.error.set(
          `Túl sok sikertelen próbálkozás. Próbáld újra ${Math.ceil(wait / 60) || 1} perc múlva.`,
        );
      } else if (response.status === 401) {
        this.error.set('Hibás jelszó.');
      } else {
        this.error.set(`A belépés nem sikerült (HTTP ${response.status}).`);
      }
    } catch {
      this.error.set('A backend nem érhető el.');
    } finally {
      this.busy.set(false);
    }
  }

  async logout(): Promise<void> {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    this.state.set('login');
  }

  /** A szerver 401-et vagy 4401-et adott: lejárt vagy hiányzó belépés. */
  unauthorized(): void {
    if (this.state() === 'ready') {
      this.error.set('A belépés lejárt, lépj be újra.');
      this.state.set('login');
    }
  }
}
