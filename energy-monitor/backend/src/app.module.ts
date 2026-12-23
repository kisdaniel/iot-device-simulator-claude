import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ApiController } from './api/api.controller.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { AppConfigModule } from './config/config.module.js';
import { EnergyState } from './energy/energy-state.service.js';
import { EnergyHistoryService } from './history/energy-history.service.js';
import { FroniusService } from './meters/fronius/fronius.service.js';
import { MqttMetersService } from './meters/mqtt-meters.service.js';
import { EnergyGateway } from './ws/energy.gateway.js';

@Module({
  imports: [AppConfigModule],
  controllers: [ApiController, AuthController],
  providers: [
    AuthService,
    { provide: APP_GUARD, useClass: AuthGuard },
    EnergyState,
    MqttMetersService,
    FroniusService,
    EnergyGateway,
    EnergyHistoryService,
  ],
})
export class AppModule {}
