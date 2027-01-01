import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(_scrypt);

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

// scrypt cost parameters: N=16384, r=8, p=1 is the current OWASP-recommended
// baseline for interactive logins and is memory-hard enough to be expensive to
// brute force without needing extra native dependencies.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

/**
 * Hashes a password with scrypt and a random per-user salt.
 *
 * Returns a self-describing string: `scrypt$N$r$p$saltB64$hashB64`.
 * Storing the parameters alongside the hash lets us raise cost later without
 * invalidating existing passwords.
 */
export async function hashPassword(password) {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 128 * SCRYPT_N * SCRYPT_R * 2,
  });
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64'),
    Buffer.from(derived).toString('base64'),
  ].join('$');
}

/**
 * Verifies a password against a stored hash in constant time.
 *
 * Any malformed stored value returns false rather than throwing, so a corrupt
 * row can never be used to distinguish accounts or crash a login request.
 */
export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') {
    return false;
  }
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number.parseInt(parts[1], 10);
  const r = Number.parseInt(parts[2], 10);
  const p = Number.parseInt(parts[3], 10);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }

  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }

  try {
    const derived = Buffer.from(
      await scrypt(password, salt, expected.length, {
        N,
        r,
        p,
        maxmem: 128 * N * r * 2,
      }),
    );
    if (derived.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
