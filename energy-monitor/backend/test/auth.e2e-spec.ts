import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AuthStatus, WS_CLOSE_UNAUTHORIZED } from '@energy-monitor/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { hashPassword } from '../src/auth/password.js';

describe('Jelszóvédelem (e2e)', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'energy-auth-'));
    const configFile = join(dir, 'energy.yaml');
    writeFileSync(
      configFile,
      `
mqtt: { url: "mqtt://127.0.0.1:1", clientId: e2e-auth }
energy: { enabled: false }
auth: { passwordHash: "${hashPassword('helyes-jelszo')}" }
grid: { id: main, type: fronius-meter, host: "http://127.0.0.1:1", pollIntervalMs: 600000 }
`,
    );
    process.env.ENERGY_CONFIG = configFile;
    process.env.DATA_DIR = ':memory:';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', 'localhost');
  });

  afterAll(async () => {
    await app?.close();
  });

  const login = (password: string) =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });

  /** Megnyit egy WebSocketet; a bezárási kódot vagy az első üzenet típusát adja. */
  const openWs = (cookie?: string) =>
    new Promise<{ code?: number; type?: string }>((resolve) => {
      const ws = new WebSocket(`${baseUrl.replace('http', 'ws')}/ws`, {
        headers: cookie ? { cookie } : {},
      });
      ws.on('message', (data: Buffer) => {
        resolve({
          type: (JSON.parse(data.toString('utf8')) as { type: string }).type,
        });
        ws.close();
      });
      ws.on('close', (code) => resolve({ code }));
    });

  it('belépés nélkül az adatok és a WebSocket nem érhetők el, az állapot és a health igen', async () => {
    expect((await fetch(`${baseUrl}/api/health`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/snapshot`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/energy?period=day`)).status).toBe(401);
    const status = (await (
      await fetch(`${baseUrl}/api/auth/status`)
    ).json()) as AuthStatus;
    expect(status).toEqual({ enabled: true, authenticated: false });
    expect(await openWs()).toEqual({ code: WS_CLOSE_UNAUTHORIZED });
  });

  it('hibás jelszóra 401, helyesre HttpOnly süti; azzal minden elérhető', async () => {
    expect((await login('rossz-jelszo')).status).toBe(401);
    const ok = await login('helyes-jelszo');
    expect(ok.status).toBe(204);
    const setCookie = ok.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^energy_session=[^;]+;/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    const cookie = setCookie.split(';')[0];

    expect(
      (await fetch(`${baseUrl}/api/snapshot`, { headers: { cookie } })).status,
    ).toBe(200);
    const status = (await (
      await fetch(`${baseUrl}/api/auth/status`, { headers: { cookie } })
    ).json()) as AuthStatus;
    expect(status.authenticated).toBe(true);
    expect(await openWs(cookie)).toEqual({ type: 'snapshot' });

    const logout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { cookie },
    });
    expect(logout.status).toBe(204);
    expect(logout.headers.get('set-cookie')).toMatch(/energy_session=;/);
  });

  it('https mögött (X-Forwarded-Proto) Secure sütit ad', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ password: 'helyes-jelszo' }),
    });
    expect(res.headers.get('set-cookie')).toMatch(/Secure/);
  });
});
