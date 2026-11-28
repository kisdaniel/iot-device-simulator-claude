import { Module } from '@nestjs/common';
import { SimulationModule } from '../simulation/simulation.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { SwitchGroupsController } from './switch-groups.controller.js';
import { SwitchGroupsService } from './switch-groups.service.js';

/** Kapcsolócsoportok kezelése (REST). */
@Module({
  imports: [StorageModule, SimulationModule],
  controllers: [SwitchGroupsController],
  providers: [SwitchGroupsService],
})
export class SwitchGroupsModule {}
