import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import type { NextFunction, Request, Response } from 'express';

export const API_PREFIX = 'api';

/** A main.ts és a tesztek közös beállítása: előtag, WebSocket adapter. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  // Ingress / reverse proxy mögött a kliens IP-je és a https az X-Forwarded-* fejlécekből jön
  // (csak magánhálózati proxyknak hiszünk, pl. a Kubernetes ingressnek).
  const http = app.getHttpAdapter().getInstance() as {
    set?: (key: string, value: unknown) => void;
  };
  http.set?.('trust proxy', 'loopback, linklocal, uniquelocal');
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableShutdownHooks();
}

/** Éles futáskor a backend szolgálja ki a frontend buildjét is. */
export function serveFrontend(
  app: NestExpressApplication,
  publicDir: string,
): boolean {
  const indexFile = join(publicDir, 'index.html');
  if (!existsSync(indexFile)) return false;
  app.useStaticAssets(publicDir);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isApi =
      req.path === `/${API_PREFIX}` || req.path.startsWith(`/${API_PREFIX}/`);
    if (req.method !== 'GET' || isApi) {
      next();
      return;
    }
    res.sendFile(indexFile);
  });
  return true;
}
