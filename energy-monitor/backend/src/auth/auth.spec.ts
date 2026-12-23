import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseEnergyConfig } from '../config/energy-config.js';
import { AuthService } from './auth.service.js';
import { LoginLimiter } from './login-limiter.js';
import { hashPassword, isPasswordHash, verifyPassword } from './password.js';
import { parseCookies, SessionSigner } from './session.js';

const base = { grid: { id: 'main', type: 'fronius-meter', host: 'http://h' } };

describe('jelszó-hash', () => {
  it('scrypt hash: a helyes jelszót elfogadja, a hibásat nem', () => {
    const hash = hashPassword('titkos-jelszo');
    expect(isPasswordHash(hash)).toBe(true);
    expect(verifyPassword('titkos-jelszo', { hash })).toBe(true);
    expect(verifyPassword('titkos-jelszó', { hash })).toBe(false);
    expect(verifyPassword('abc', { plain: 'abc' })).toBe(true);
    expect(verifyPassword('abd', { plain: 'abc' })).toBe(false);
  });

  it('a hash-password szkript a backenddel kompatibilis hash-t ad', () => {
    const script = join(import.meta.dirname, '../../scripts/hash-password.mjs');
    const hash = execFileSync('node', [script], { input: 'nagyon-titkos\n' })
      .toString()
      .trim();
    expect(verifyPassword('nagyon-titkos', { hash })).toBe(true);
  });
});

describe('munkamenet', () => {
  it('az aláírt token a lejáratig érvényes, a módosított nem', () => {
    const signer = new SessionSigner(Buffer.alloc(32, 1), 1000);
    const token = signer.sign(0);
    expect(signer.verify(token, 999)).toBe(true);
    expect(signer.verify(token, 1000)).toBe(false);
    expect(
      signer.verify(
        token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
        10,
      ),
    ).toBe(false);
    expect(new SessionSigner(Buffer.alloc(32, 2), 1000).verify(token, 10)).toBe(
      false,
    );
  });

  it('parseCookies', () => {
    expect(parseCookies('a=1; energy_session=x.y.z; b=%20c')).toEqual({
      a: '1',
      energy_session: 'x.y.z',
      b: ' c',
    });
  });
});

describe('LoginLimiter', () => {
  it('a sok hibás próbálkozás után az ablak végéig tilt', () => {
    const limiter = new LoginLimiter(3, 1000);
    for (let i = 0; i < 3; i++) limiter.fail('1.2.3.4', i);
    expect(limiter.retryAfter('1.2.3.4', 10)).toBe(990);
    expect(limiter.retryAfter('5.6.7.8', 10)).toBe(0);
    expect(limiter.retryAfter('1.2.3.4', 1000)).toBe(0);
  });
});

describe('AuthService és konfiguráció', () => {
  it('jelszó nélkül kikapcsolt: mindenki beléphet', () => {
    const auth = new AuthService(parseEnergyConfig(base));
    expect(auth.enabled).toBe(false);
    expect(auth.isAuthenticated(undefined)).toBe(true);
  });

  it('hash-sel: hibás jelszóra nem, helyesre érvényes munkamenetet ad', () => {
    const auth = new AuthService(
      parseEnergyConfig({
        ...base,
        auth: { passwordHash: hashPassword('jelszo-123') },
      }),
    );
    expect(auth.enabled).toBe(true);
    expect(auth.login('rossz', '1.1.1.1')).toEqual({
      ok: false,
      retryAfterMs: 0,
    });
    const result = auth.login('jelszo-123', '1.1.1.1');
    expect(result.ok).toBe(true);
    const token = (result as { token: string }).token;
    expect(auth.isAuthenticated(`energy_session=${token}`)).toBe(true);
    expect(auth.isAuthenticated(undefined)).toBe(false);
  });

  it('hibás beállításnál érthető hibát ad', () => {
    expect(() =>
      parseEnergyConfig({ ...base, auth: { passwordHash: 'md5:abc' } }),
    ).toThrow(/scrypt\$/);
    expect(() =>
      parseEnergyConfig({ ...base, auth: { password: 'rovid' } }),
    ).toThrow(/legalább 8/);
    expect(() =>
      parseEnergyConfig({
        ...base,
        auth: {
          password: 'elegendoen-hosszu',
          passwordHash: hashPassword('x'),
        },
      }),
    ).toThrow(/csak az egyik/);
  });
});
