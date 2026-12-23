import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENERGY_CONFIG } from '../config/config.module.js';
import type { AuthConfig, EnergyConfig } from '../config/energy-config.js';
import { LoginLimiter } from './login-limiter.js';
import { verifyPassword } from './password.js';
import { parseCookies, SESSION_COOKIE, SessionSigner } from './session.js';

export type LoginResult =
  { ok: true; token: string } | { ok: false; retryAfterMs: number };

/** Opcionális jelszóvédelem: belépés, munkamenet-süti ellenőrzése. */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly auth: AuthConfig;
  private readonly signer: SessionSigner | null = null;
  private readonly limiter = new LoginLimiter();

  constructor(@Inject(ENERGY_CONFIG) config: EnergyConfig) {
    this.auth = config.auth;
    const identity = this.auth.passwordHash ?? this.auth.password;
    if (identity === null) return;
    const secret = this.auth.sessionSecret ?? randomBytes(32).toString('hex');
    const key = createHash('sha256')
      .update(secret)
      .update('\0')
      .update(identity)
      .digest();
    this.signer = new SessionSigner(key, this.auth.sessionTtlHours * 3_600_000);
    this.logger.log(
      `Jelszóvédelem bekapcsolva (belépés ${this.auth.sessionTtlHours} óráig érvényes${
        this.auth.sessionSecret ? '' : ', újraindításkor újra be kell lépni'
      })`,
    );
    if (this.auth.password)
      this.logger.warn(
        'A jelszó sima szövegként van megadva; javasolt a passwordHash',
      );
  }

  get enabled(): boolean {
    return this.signer !== null;
  }

  get sessionMaxAgeSeconds(): number {
    return this.auth.sessionTtlHours * 3600;
  }

  login(password: string, ip: string, now = Date.now()): LoginResult {
    if (!this.signer) return { ok: true, token: '' };
    const wait = this.limiter.retryAfter(ip, now);
    if (wait > 0) return { ok: false, retryAfterMs: wait };
    const stored = this.auth.passwordHash
      ? { hash: this.auth.passwordHash }
      : { plain: this.auth.password! };
    if (!verifyPassword(password, stored)) {
      this.limiter.fail(ip, now);
      this.logger.warn(`Sikertelen belépés: ${ip}`);
      return { ok: false, retryAfterMs: 0 };
    }
    this.limiter.succeed(ip);
    return { ok: true, token: this.signer.sign(now) };
  }

  /** Belépett-e a Cookie fejléc szerint (kikapcsolt védelemnél mindig igen). */
  isAuthenticated(cookieHeader: string | undefined, now = Date.now()): boolean {
    if (!this.signer) return true;
    return this.signer.verify(parseCookies(cookieHeader)[SESSION_COOKIE], now);
  }

  isAuthenticatedRequest(request: Pick<IncomingMessage, 'headers'>): boolean {
    return this.isAuthenticated(request.headers.cookie);
  }
}
