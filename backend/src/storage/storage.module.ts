import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { DeviceEntity } from './entities/device.entity.js';
import { SettingEntity } from './entities/setting.entity.js';
import { SwitchGroupMemberEntity } from './entities/switch-group-member.entity.js';
import { SwitchGroupEntity } from './entities/switch-group.entity.js';
import { SwitchEntity } from './entities/switch.entity.js';
import { TemperatureSensorEntity } from './entities/temperature-sensor.entity.js';
import { InitialSchema1794650000000 } from './migrations/1794650000000-initial-schema.js';
import { SwitchGroups1795900000000 } from './migrations/1795900000000-switch-groups.js';
import { DeviceState1796700000000 } from './migrations/1796700000000-device-state.js';
import { DevicePhase1797000000000 } from './migrations/1797000000000-device-phase.js';
import { DeviceStore } from './device.store.js';
import { SettingsStore } from './settings.store.js';
import { SwitchGroupStore } from './switch-group.store.js';

export const ENTITIES = [
  SettingEntity,
  DeviceEntity,
  SwitchEntity,
  TemperatureSensorEntity,
  SwitchGroupEntity,
  SwitchGroupMemberEntity,
];
export const MIGRATIONS = [
  InitialSchema1794650000000,
  SwitchGroups1795900000000,
  DeviceState1796700000000,
  DevicePhase1797000000000,
];

export const DATABASE_FILE = 'simulator.sqlite';

/** Az adatbázis helye; a ":memory:" adatkönyvtár memóriabeli adatbázist ad (tesztekhez). */
export function databasePath(dataDir: string): string {
  if (dataDir === ':memory:') return ':memory:';
  mkdirSync(dataDir, { recursive: true });
  return join(dataDir, DATABASE_FILE);
}

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): TypeOrmModuleOptions => ({
        type: 'better-sqlite3',
        database: databasePath(config.dataDir),
        entities: ENTITIES,
        migrations: MIGRATIONS,
        migrationsRun: true,
        synchronize: false,
        enableWAL: config.dataDir !== ':memory:',
      }),
    }),
    TypeOrmModule.forFeature(ENTITIES),
  ],
  providers: [SettingsStore, DeviceStore, SwitchGroupStore],
  exports: [TypeOrmModule, SettingsStore, DeviceStore, SwitchGroupStore],
})
export class StorageModule {}
