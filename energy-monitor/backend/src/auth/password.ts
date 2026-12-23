import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Jelszó-hash: scrypt$<N>$<r>$<p>$<só base64>$<hash base64>.
 * Előállítás: npm run hash-password -w energy-monitor/backend
 */
const PREFIX = 'scrypt';
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;
const HASH_PATTERN =
  /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/;

export function isPasswordHash(value: string): boolean {
  const match = HASH_PATTERN.exec(value);
  if (!match) return false;
  const n = Number(match[1]);
  return n >= 1024 && n <= 1_048_576 && (n & (n - 1)) === 0;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LENGTH, { N, r: R, p: P });
  return [
    PREFIX,
    N,
    R,
    P,
    salt.toString('base64'),
    hash.toString('base64'),
  ].join('$');
}

/** Állandó idejű összehasonlítás; a tárolt érték scrypt hash vagy (nem javasolt) sima jelszó. */
export function verifyPassword(
  password: string,
  stored: { hash: string } | { plain: string },
): boolean {
  if ('plain' in stored) {
    const a = createHash('sha256').update(password).digest();
    const b = createHash('sha256').update(stored.plain).digest();
    return timingSafeEqual(a, b);
  }
  const match = HASH_PATTERN.exec(stored.hash);
  if (!match) return false;
  const [, n, r, p, salt, hash] = match;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(
    password,
    Buffer.from(salt, 'base64'),
    expected.length,
    {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 256 * Number(n) * Number(r) + 1024 * 1024,
    },
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
