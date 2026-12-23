import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'energy_session';

/**
 * Állapot nélküli munkamenet-token: <lejárat ms>.<véletlen>.<HMAC-SHA256>.
 * A kulcs a munkamenet-titokból és a jelszó azonosítójából készül, így
 * jelszócserekor (és véletlen titoknál újraindításkor) minden munkamenet érvénytelen.
 */
export class SessionSigner {
  constructor(
    private readonly key: Buffer,
    readonly ttlMs: number,
  ) {}

  sign(now = Date.now()): string {
    const payload = `${now + this.ttlMs}.${randomBytes(12).toString('base64url')}`;
    return `${payload}.${this.mac(payload)}`;
  }

  verify(token: string | undefined, now = Date.now()): boolean {
    if (!token) return false;
    const last = token.lastIndexOf('.');
    if (last <= 0) return false;
    const payload = token.slice(0, last);
    const expected = Buffer.from(this.mac(payload));
    const actual = Buffer.from(token.slice(last + 1));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      return false;
    const expires = Number(payload.split('.')[0]);
    return Number.isFinite(expires) && expires > now;
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}

/** A Cookie fejlécből a sütik (név → érték). */
export function parseCookies(
  header: string | undefined,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    try {
      result[name] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      result[name] = part.slice(eq + 1).trim();
    }
  }
  return result;
}
