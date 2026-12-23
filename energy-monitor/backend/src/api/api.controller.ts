import {
  ENERGY_PERIODS,
  type EnergyPeriod,
  type EnergySnapshot,
  type EnergySummary,
} from '@energy-monitor/shared';
import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Query,
} from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import { EnergyState } from '../energy/energy-state.service.js';
import { EnergyHistoryService } from '../history/energy-history.service.js';

@Controller()
export class ApiController {
  constructor(
    private readonly state: EnergyState,
    private readonly history: EnergyHistoryService,
  ) {}

  @Public()
  @Get('health')
  health(): { status: 'ok'; mqttConnected: boolean } {
    return { status: 'ok', mqttConnected: this.state.snapshot().mqttConnected };
  }

  /** Ugyanaz a pillanatkép, amit a WebSocket küld (hibakereséshez, más rendszereknek). */
  @Get('snapshot')
  snapshot(): EnergySnapshot {
    return this.state.snapshot();
  }

  /** Az aktuális időszak (óra, nap, hét, hónap, év) energiája csomópontonként (Wh). */
  @Get('energy')
  energy(@Query('period') period = 'day'): EnergySummary {
    if (!this.history.enabled)
      throw new NotFoundException(
        'Az energiaösszesítés ki van kapcsolva (energy.enabled: false)',
      );
    if (!(ENERGY_PERIODS as readonly string[]).includes(period))
      throw new BadRequestException(
        `period: lehetséges értékek: ${ENERGY_PERIODS.join(', ')}`,
      );
    return this.history.summary(period as EnergyPeriod);
  }
}
