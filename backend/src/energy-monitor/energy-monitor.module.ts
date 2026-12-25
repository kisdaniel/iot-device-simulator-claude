import { Module } from '@nestjs/common';
import { SimulationModule } from '../simulation/simulation.module.js';
import { EnergyMonitorController } from './energy-monitor.controller.js';

/** Konfiguráció generálása a repó energiamonitorához a szimulált eszközökből. */
@Module({
  imports: [SimulationModule],
  controllers: [EnergyMonitorController],
})
export class EnergyMonitorModule {}
