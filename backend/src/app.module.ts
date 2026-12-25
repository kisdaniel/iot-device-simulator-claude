import { Module } from '@nestjs/common';
import { BrokerModule } from './broker/broker.module.js';
import { AppConfigModule } from './config/config.module.js';
import { ConfigIoModule } from './config-io/config-io.module.js';
import { EnergyMonitorModule } from './energy-monitor/energy-monitor.module.js';
import { FroniusModule } from './fronius/fronius.module.js';
import { SwitchGroupsModule } from './switch-groups/switch-groups.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { EventsModule } from './events/events.module.js';
import { HealthController } from './health/health.controller.js';
import { HomeAssistantModule } from './homeassistant/homeassistant.module.js';
import { SimulationModule } from './simulation/simulation.module.js';
import { StorageModule } from './storage/storage.module.js';

@Module({
  imports: [
    AppConfigModule,
    StorageModule,
    EventsModule,
    BrokerModule,
    DevicesModule,
    SimulationModule,
    HomeAssistantModule,
    ConfigIoModule,
    SwitchGroupsModule,
    FroniusModule,
    EnergyMonitorModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
