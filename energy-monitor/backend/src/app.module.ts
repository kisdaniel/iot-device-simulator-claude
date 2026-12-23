import { Module } from '@nestjs/common';
import { ApiController } from './api/api.controller.js';
import { AppConfigModule } from './config/config.module.js';
import { EnergyState } from './energy/energy-state.service.js';
import { EnergyHistoryService } from './history/energy-history.service.js';
import { FroniusService } from './meters/fronius/fronius.service.js';
import { MqttMetersService } from './meters/mqtt-meters.service.js';
import { EnergyGateway } from './ws/energy.gateway.js';

@Module({
  imports: [AppConfigModule],
  controllers: [ApiController],
  providers: [
    EnergyState,
    MqttMetersService,
    FroniusService,
    EnergyGateway,
    EnergyHistoryService,
  ],
})
export class AppModule {}
