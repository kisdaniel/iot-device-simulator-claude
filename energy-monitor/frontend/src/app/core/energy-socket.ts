import { inject, Injectable, type OnDestroy, signal } from '@angular/core';
import {
  ENERGY_WS_PATH,
  type EnergySnapshot,
  type EnergyWsMessage,
  WS_CLOSE_UNAUTHORIZED,
} from '@energy-monitor/shared';
import { Auth } from './auth';

export type SocketStatus = 'connecting' | 'open' | 'closed';

const MAX_RETRY_MS = 10_000;

/**
 * WebSocket kapcsolat a backendhez (start után); megszakadás után növekvő
 * várakozással újracsatlakozik. Belépés nélküli elutasításnál (4401) megáll.
 */
@Injectable({ providedIn: 'root' })
export class EnergySocket implements OnDestroy {
  readonly snapshot = signal<EnergySnapshot | null>(null);
  readonly status = signal<SocketStatus>('connecting');

  private socket: WebSocket | null = null;
  private retryMs = 500;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private readonly auth = inject(Auth);

  /** Kapcsolódás (ha még nem fut). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.retryMs = 500;
    this.connect();
  }

  /** Kapcsolat bontása, újracsatlakozás nélkül. */
  stop(): void {
    this.running = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.socket?.close();
    this.socket = null;
    this.snapshot.set(null);
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private connect(): void {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.status.set('connecting');
    const socket = new WebSocket(`${protocol}//${location.host}${ENERGY_WS_PATH}`);
    this.socket = socket;
    socket.onopen = () => {
      this.retryMs = 500;
      this.status.set('open');
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data as string) as EnergyWsMessage;
        if (message.type === 'snapshot') this.snapshot.set(message.data);
      } catch {
        // hibás üzenet: kihagyjuk
      }
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return; // egy korábbi, már leállított kapcsolat
      this.status.set('closed');
      if (event.code === WS_CLOSE_UNAUTHORIZED) {
        this.stop();
        this.auth.unauthorized();
        return;
      }
      if (!this.running) return;
      this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    };
  }
}
