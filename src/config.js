/// <reference types="node" />

/**
 * Runtime configuration, read once at process start.
 *
 * Every value has a safe default so the service can boot in a fresh
 * environment; production overrides arrive as Railway environment variables.
 */

function requiredEnv(name) {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    return null;
  }
  return value.trim();
}

export const config = {
  /** Railway injects PORT; 3000 is the local fallback. */
  port: Number.parseInt(process.env.PORT ?? '3000', 10),

  /** Postgres connection string. Railway's Postgres service provides DATABASE_URL. */
  databaseUrl:
    requiredEnv('DATABASE_URL') ??
    requiredEnv('DATABASE_PUBLIC_URL') ??
    `postgresql://${requiredEnv('PGUSER') ?? 'postgres'}:${requiredEnv('PGPASSWORD') ?? ''}@${requiredEnv('PGHOST') ?? '127.0.0.1'}:${requiredEnv('PGPORT') ?? '5432'}/${requiredEnv('PGDATABASE') ?? 'postgres'}`,

  /** Session lifetime. Default 30 days. */
  sessionTtlDays: Number.parseInt(process.env.SESSION_TTL_DAYS ?? '30', 10),

  /** Comma-separated allowed origins for browser clients; `*` means any. */
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '*')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  /** Minimum accepted password length. */
  minPasswordLength: 8,

  /** Upper bound prevents a hostile client from making scrypt expensive. */
  maxPasswordLength: 256,

  /** Trust the proxy headers Railway sets so rate limiting sees real client IPs. */
  trustProxy: process.env.TRUST_PROXY !== 'false',
};
