import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { hashPassword, verifyPassword } from '../src/passwords.js';
import {
  validateDisplayName,
  validateEmail,
  validatePassword,
  ValidationError,
} from '../src/validation.js';
import {
  generateSessionToken,
  hashSessionToken,
} from '../src/sessions.js';

describe('password hashing', () => {
  it('never stores the plaintext password', async () => {
    const hash = await hashPassword('correct horse battery staple');
    assert.ok(!hash.includes('correct horse battery staple'));
    assert.ok(hash.startsWith('scrypt$'));
  });

  it('produces a different hash for the same password (unique salt)', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');
    assert.notEqual(a, b);
  });

  it('verifies the correct password and rejects the wrong one', async () => {
    const hash = await hashPassword('my-secret-123');
    assert.equal(await verifyPassword('my-secret-123', hash), true);
    assert.equal(await verifyPassword('my-secret-124', hash), false);
  });

  it('rejects malformed stored hashes without throwing', async () => {
    assert.equal(await verifyPassword('x', 'not-a-hash'), false);
    assert.equal(await verifyPassword('x', 'scrypt$bad'), false);
    assert.equal(await verifyPassword('x', ''), false);
    assert.equal(await verifyPassword('x', null), false);
  });
});

describe('email validation', () => {
  it('normalises case and whitespace', () => {
    assert.equal(validateEmail('  User@Example.COM '), 'user@example.com');
  });

  it('rejects malformed addresses', () => {
    for (const bad of ['', 'notanemail', 'a@b', 'a@b.c', '@example.com', 'x@.com']) {
      assert.throws(() => validateEmail(bad), ValidationError, `expected ${bad} to fail`);
    }
  });

  it('rejects non-strings', () => {
    assert.throws(() => validateEmail(123), ValidationError);
    assert.throws(() => validateEmail(null), ValidationError);
  });
});

describe('password validation', () => {
  const limits = { minLength: 8, maxLength: 256 };

  it('accepts a password at the minimum length', () => {
    assert.equal(validatePassword('12345678', limits), '12345678');
  });

  it('rejects short, long, and non-string passwords', () => {
    assert.throws(() => validatePassword('short', limits), ValidationError);
    assert.throws(
      () => validatePassword('x'.repeat(257), limits),
      ValidationError,
    );
    assert.throws(() => validatePassword(42, limits), ValidationError);
  });
});

describe('display name validation', () => {
  it('treats blank input as absent', () => {
    assert.equal(validateDisplayName(''), null);
    assert.equal(validateDisplayName('   '), null);
    assert.equal(validateDisplayName(undefined), null);
  });

  it('trims and length-checks', () => {
    assert.equal(validateDisplayName('  Ada  '), 'Ada');
    assert.throws(() => validateDisplayName('x'.repeat(81)), ValidationError);
  });
});

describe('session tokens', () => {
  it('are long, unique, and not stored in plaintext form', () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    assert.notEqual(a, b);
    assert.ok(a.length >= 40);
    const hash = hashSessionToken(a);
    assert.notEqual(hash, a);
    assert.equal(hashSessionToken(a), hash, 'hashing must be deterministic');
  });
});
