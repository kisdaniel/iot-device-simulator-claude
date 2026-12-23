#!/usr/bin/env node
/**
 * Jelszó-hash előállítása az energiamonitor auth.passwordHash beállításához
 * (vagy az AUTH_PASSWORD_HASH környezeti változóhoz / Kubernetes Secrethez).
 *
 *   npm run hash-password -w energy-monitor/backend          # bekéri kétszer
 *   echo -n 'jelszó' | npm run -s hash-password -w energy-monitor/backend
 *
 * Ugyanaz a formátum, mint a backend src/auth/password.ts fájljában.
 */
import { randomBytes, scryptSync } from 'node:crypto';
import { stdin, stdout, stderr } from 'node:process';

const N = 16384;
const R = 8;
const P = 1;

function hash(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { N, r: R, p: P });
  return [
    'scrypt',
    N,
    R,
    P,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

/** Jelszó bekérése a terminálon, kiírás nélkül. */
function ask(prompt) {
  return new Promise((resolve) => {
    stderr.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (char) => {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stderr.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        process.exit(130);
      } else if (char === '\u007f') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function readAll() {
  let data = '';
  for await (const chunk of stdin) data += chunk;
  return data.replace(/\r?\n$/, '');
}

let password;
if (stdin.isTTY) {
  password = await ask('Jelszó: ');
  const again = await ask('Jelszó újra: ');
  if (password !== again) {
    stderr.write('A két jelszó nem egyezik.\n');
    process.exit(1);
  }
} else {
  password = await readAll();
}
if (password.length < 8) {
  stderr.write('A jelszó legyen legalább 8 karakter.\n');
  process.exit(1);
}
stdout.write(`${hash(password)}\n`);
