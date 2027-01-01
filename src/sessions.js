import { createHash, randomBytes } from 'node:crypto';

import { config } from './config.js';
import { query, withTransaction } from './db.js';

/** Opaque bearer token: 32 random bytes, base64url encoded. */
export function generateSessionToken() {
  return randomBytes(32).toString('base64url');
}

/**
 * Sessions are stored as SHA-256 hashes of the bearer token.
 *
 * A database leak therefore exposes no usable session tokens, the same reason
 * passwords are hashed rather than encrypted.
 */
export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function expiryDate() {
  const expires = new Date();
  expires.setUTCDate(expires.getUTCDate() + config.sessionTtlDays);
  return expires;
}

/**
 * Creates a session row for `userId` and returns the plaintext bearer token.
 * The plaintext is returned once and never persisted.
 */
export async function createSession(userId, userAgent = null) {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = expiryDate();

  await query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, expiresAt, userAgent ? userAgent.slice(0, 512) : null],
  );

  return { token, expiresAt };
}

/**
 * Resolves a bearer token to its user, or null when the token is unknown,
 * expired, or revoked. Touches `last_used_at` on success.
 */
export async function resolveSession(token) {
  if (!token) {
    return null;
  }
  const tokenHash = hashSessionToken(token);
  const result = await query(
    `SELECT s.id            AS session_id,
            s.expires_at    AS expires_at,
            u.id            AS user_id,
            u.email         AS email,
            u.display_name  AS display_name,
            u.created_at    AS created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [tokenHash],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await query('DELETE FROM sessions WHERE id = $1', [row.session_id]);
    return null;
  }

  await query('UPDATE sessions SET last_used_at = now() WHERE id = $1', [
    row.session_id,
  ]);

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/** Revokes one session. */
export async function revokeSession(token) {
  const tokenHash = hashSessionToken(token);
  await query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

/** Revokes every session for a user (used when an account is deleted). */
export async function revokeAllSessions(userId) {
  await withTransaction(async (client) => {
    await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  });
}

/** Deletes expired sessions; safe to call periodically. */
export async function purgeExpiredSessions() {
  await query('DELETE FROM sessions WHERE expires_at <= now()');
}
