import { Injectable, type OnDestroy, signal } from '@angular/core';
import { ENERGY_WS_PATH, type EnergySnapshot, type EnergyWsMessage } from '@energy-monitor/shared';

export type SocketStatus = 'connecting' | 'open' | 'closed';

const MAX_RETRY_MS = 10_000;

/** WebSocket kapcsolat a backendhez; megszakadás után növekvő várakozással újracsatlakozik. */
@Injectable({ providedIn: 'root' })
export class EnergySocket implements OnDestroy {
  readonly snapshot = signal<EnergySnapshot | null>(null);
  readonly status = signal<SocketStatus>('connecting');

  private socket: WebSocket | null = null;
  private retryMs = 500;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor() {
    this.connect();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.socket?.close();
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
    socket.onclose = () => {
      this.status.set('closed');
      if (this.destroyed) return;
      this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    };
  }
}
