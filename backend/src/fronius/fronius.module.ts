import { Module } from '@nestjs/common';
import { SimulationModule } from '../simulation/simulation.module.js';
import { FroniusController } from './fronius.controller.js';

/** A Fronius Solar API kiszolgálása a szimulált inverterekből. */
@Module({
  imports: [SimulationModule],
  controllers: [FroniusController],
})
export class FroniusModule {}
