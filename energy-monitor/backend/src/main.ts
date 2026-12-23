import 'reflect-metadata';
import { resolve } from 'node:path';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, serveFrontend } from './app.setup.js';
import { resolveEnergyConfig } from './config/config.module.js';
import { ConfigValidationError } from './config/energy-config.js';
import { EnvValidationError, loadEnv } from './config/env.js';

const NEST_LOG_LEVELS: Record<string, LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  info: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
};

async function bootstrap() {
  let env;
  try {
    env = loadEnv();
    // Előzetes ellenőrzés, hogy a hibás konfiguráció érthető üzenettel álljon le.
    resolveEnergyConfig(env);
  } catch (err) {
    if (
      err instanceof EnvValidationError ||
      err instanceof ConfigValidationError
    ) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: NEST_LOG_LEVELS[env.logLevel],
  });
  configureApp(app);

  const logger = new Logger('Bootstrap');
  const publicDir = resolve(process.env.PUBLIC_DIR ?? 'public');
  if (serveFrontend(app, publicDir))
    logger.log(`Frontend kiszolgálása innen: ${publicDir}`);

  await app.listen(env.port);
  logger.log(
    `Az energiamonitor fut: http://localhost:${env.port} (WebSocket: /ws, API: /api)`,
  );
}
await bootstrap();
