import type { EnergySnapshot } from '@energy-monitor/shared';
import { Controller, Get } from '@nestjs/common';
import { EnergyState } from '../energy/energy-state.service.js';

@Controller()
export class ApiController {
  constructor(private readonly state: EnergyState) {}

  @Get('health')
  health(): { status: 'ok'; mqttConnected: boolean } {
    return { status: 'ok', mqttConnected: this.state.snapshot().mqttConnected };
  }

  /** Ugyanaz a pillanatkép, amit a WebSocket küld (hibakereséshez, más rendszereknek). */
  @Get('snapshot')
  snapshot(): EnergySnapshot {
    return this.state.snapshot();
  }
}
