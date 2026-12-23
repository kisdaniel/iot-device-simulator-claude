import { Global, Module } from '@nestjs/common';
import {
  authProblems,
  ConfigValidationError,
  type EnergyConfig,
  loadEnergyConfig,
} from './energy-config.js';
import { type AppEnv, loadEnv } from './env.js';

export const APP_ENV = Symbol('APP_ENV');
export const ENERGY_CONFIG = Symbol('ENERGY_CONFIG');

/** A konfigurációs fájl, a környezeti MQTT-beállításokkal felülírva. */
export function resolveEnergyConfig(env: AppEnv): EnergyConfig {
  const config = loadEnergyConfig(env.configFile);
  const auth = { ...config.auth, ...env.authOverride };
  const problems = authProblems(auth, 'auth (környezeti változókkal)');
  if (problems.length > 0)
    throw new ConfigValidationError(env.configFile, problems);
  return { ...config, mqtt: { ...config.mqtt, ...env.mqttOverride }, auth };
}

@Global()
@Module({
  providers: [
    { provide: APP_ENV, useFactory: () => loadEnv() },
    {
      provide: ENERGY_CONFIG,
      inject: [APP_ENV],
      useFactory: (env: AppEnv) => resolveEnergyConfig(env),
    },
  ],
  exports: [APP_ENV, ENERGY_CONFIG],
})
export class AppConfigModule {}
