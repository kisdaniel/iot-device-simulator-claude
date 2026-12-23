import type { IncomingMessage } from 'node:http';
import {
  ENERGY_WS_PATH,
  type EnergyWsMessage,
  WS_CLOSE_UNAUTHORIZED,
} from '@energy-monitor/shared';
import {
  Inject,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  type OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { WebSocket, type Server } from 'ws';
import { ENERGY_CONFIG } from '../config/config.module.js';
import type { EnergyConfig } from '../config/energy-config.js';
import { AuthService } from '../auth/auth.service.js';
import { EnergyState } from '../energy/energy-state.service.js';

/**
 * WebSocket végpont (/ws): csatlakozáskor azonnal, majd publishIntervalMs-enként
 * küldi a pillanatképet minden kliensnek ({ type: 'snapshot', data }).
 */
@WebSocketGateway({ path: ENERGY_WS_PATH })
export class EnergyGateway
  implements
    OnGatewayConnection<WebSocket>,
    OnApplicationBootstrap,
    OnApplicationShutdown
{
  private readonly logger = new Logger(EnergyGateway.name);
  private timer: NodeJS.Timeout | null = null;

  @WebSocketServer()
  server: Server;

  constructor(
    @Inject(ENERGY_CONFIG) private readonly config: EnergyConfig,
    private readonly state: EnergyState,
    private readonly auth: AuthService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(
      () => this.broadcast(),
      this.config.publishIntervalMs,
    );
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    if (!this.auth.isAuthenticatedRequest(request)) {
      client.close(WS_CLOSE_UNAUTHORIZED, 'Belépés szükséges');
      return;
    }
    this.logger.debug('Új WebSocket kliens');
    this.send(client, this.message());
  }

  broadcast(): void {
    if (!this.server || this.server.clients.size === 0) return;
    const text = JSON.stringify(this.message());
    for (const client of this.server.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(text);
    }
  }

  private message(): EnergyWsMessage {
    return { type: 'snapshot', data: this.state.snapshot() };
  }

  private send(client: WebSocket, message: EnergyWsMessage): void {
    if (client.readyState === WebSocket.OPEN)
      client.send(JSON.stringify(message));
  }
}
