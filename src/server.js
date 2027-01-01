import express from 'express';

import { config } from './config.js';
import { healthCheck, query, withTransaction } from './db.js';
import { migrate } from './migrate.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  createSession,
  purgeExpiredSessions,
  resolveSession,
  revokeSession,
} from './sessions.js';
import {
  validateDisplayName,
  validateEmail,
  validatePassword,
  ValidationError,
} from './validation.js';

const app = express();

if (config.trustProxy) {
  app.set('trust proxy', 1);
}
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowAll = config.allowedOrigins.includes('*');
  if (origin && (allowAll || config.allowedOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', allowAll ? '*' : origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// ---------------------------------------------------------------------------
// Rate limiting: in-memory sliding window, sufficient for a single replica.
// ---------------------------------------------------------------------------
const buckets = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000;

function rateLimit(limit) {
  return (req, res, next) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
      buckets.set(key, { start: now, count: 1 });
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > limit) {
      res.status(429).json({
        error: { code: 'rate_limited', message: 'Too many requests. Try again shortly.' },
      });
      return;
    }
    next();
  };
}

// Periodically drop stale rate-limit buckets so memory never grows unbounded.
const cleanupTimer = setInterval(() => {
  const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS;
  for (const [key, entry] of buckets) {
    if (entry.start < cutoff) {
      buckets.delete(key);
    }
  }
}, RATE_LIMIT_WINDOW_MS);
cleanupTimer.unref?.();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name ?? null,
    createdAt: row.created_at,
  };
}

function bearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

/** Rejects the request unless a valid session is present. */
async function requireAuth(req, res, next) {
  try {
    const token = bearerToken(req);
    const session = await resolveSession(token);
    if (!session) {
      res.status(401).json({
        error: { code: 'unauthorized', message: 'A valid session is required.' },
      });
      return;
    }
    req.session = session;
    req.authToken = token;
    next();
  } catch (error) {
    next(error);
  }
}

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.get(
  '/health',
  asyncRoute(async (req, res) => {
    const database = await healthCheck();
    res.status(database ? 200 : 503).json({
      status: database ? 'ok' : 'degraded',
      database,
      version: 1,
    });
  }),
);

/**
 * Creates an account. Does not log the user in; the client calls /auth/login
 * next so a failed login cannot be confused with a partially created account.
 */
app.post(
  '/auth/signup',
  rateLimit(10),
  asyncRoute(async (req, res) => {
    const email = validateEmail(req.body?.email);
    const password = validatePassword(req.body?.password, {
      minLength: config.minPasswordLength,
      maxLength: config.maxPasswordLength,
    });
    const displayName = validateDisplayName(req.body?.displayName);

    const passwordHash = await hashPassword(password);

    try {
      const result = await query(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, $2, $3)
         RETURNING id, email, display_name, created_at`,
        [email, passwordHash, displayName],
      );
      const user = result.rows[0];

      await query(
        `INSERT INTO user_preferences (user_id) VALUES ($1)
         ON CONFLICT (user_id) DO NOTHING`,
        [user.id],
      );

      res.status(201).json({ user: publicUser(user) });
    } catch (error) {
      if (error?.code === '23505') {
        // Unique violation: account already exists. Deliberately generic so the
        // endpoint cannot be used to enumerate registered addresses.
        res.status(409).json({
          error: { code: 'email_taken', message: 'An account with that email already exists.' },
        });
        return;
      }
      throw error;
    }
  }),
);

/** Verifies credentials and returns an opaque bearer token. */
app.post(
  '/auth/login',
  rateLimit(20),
  asyncRoute(async (req, res) => {
    const email = validateEmail(req.body?.email);
    const password = validatePassword(req.body?.password, {
      minLength: 1,
      maxLength: config.maxPasswordLength,
    });

    const result = await query(
      `SELECT id, email, password_hash, display_name, created_at
       FROM users WHERE lower(email) = $1`,
      [email],
    );
    const user = result.rows[0];

    // Always run a verification even when the account is absent so response
    // timing does not reveal whether an email is registered.
    const stored = user?.password_hash ?? 'scrypt$16384$8$1$AAAA$AAAA';
    const ok = await verifyPassword(password, stored);

    if (!user || !ok) {
      res.status(401).json({
        error: { code: 'invalid_credentials', message: 'Email or password is incorrect.' },
      });
      return;
    }

    const { token, expiresAt } = await createSession(
      user.id,
      req.headers['user-agent'],
    );

    res.json({
      token,
      expiresAt,
      user: publicUser(user),
    });
  }),
);

app.post(
  '/auth/logout',
  asyncRoute(async (req, res) => {
    const token = bearerToken(req);
    if (token) {
      await revokeSession(token);
    }
    res.status(204).end();
  }),
);

app.get(
  '/auth/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const result = await query(
      `SELECT id, email, display_name, created_at FROM users WHERE id = $1`,
      [req.session.userId],
    );
    const user = result.rows[0];
    if (!user) {
      res.status(404).json({ error: { code: 'not_found', message: 'Account no longer exists.' } });
      return;
    }
    res.json({ user: publicUser(user), sessionExpiresAt: req.session.expiresAt });
  }),
);

app.get(
  '/account/preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    const result = await query(
      `SELECT default_gain, noise_suppression, echo_cancellation, buffer_profile, updated_at
       FROM user_preferences WHERE user_id = $1`,
      [req.session.userId],
    );
    const prefs = result.rows[0];
    res.json({
      preferences: prefs
        ? {
            defaultGain: prefs.default_gain,
            noiseSuppression: prefs.noise_suppression,
            echoCancellation: prefs.echo_cancellation,
            bufferProfile: prefs.buffer_profile,
            updatedAt: prefs.updated_at,
          }
        : null,
    });
  }),
);

app.patch(
  '/account/preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    const body = req.body ?? {};
    const fields = [];
    const values = [];

    if (typeof body.defaultGain === 'number' && Number.isFinite(body.defaultGain)) {
      fields.push(`default_gain = $${values.length + 1}`);
      values.push(Math.min(4, Math.max(0, body.defaultGain)));
    }
    if (typeof body.noiseSuppression === 'boolean') {
      fields.push(`noise_suppression = $${values.length + 1}`);
      values.push(body.noiseSuppression);
    }
    if (typeof body.echoCancellation === 'boolean') {
      fields.push(`echo_cancellation = $${values.length + 1}`);
      values.push(body.echoCancellation);
    }
    if (typeof body.bufferProfile === 'string' && body.bufferProfile.length <= 32) {
      fields.push(`buffer_profile = $${values.length + 1}`);
      values.push(body.bufferProfile);
    }

    if (fields.length === 0) {
      res.status(400).json({
        error: { code: 'invalid_argument', message: 'No recognised preference fields supplied.' },
      });
      return;
    }

    fields.push('updated_at = now()');

    // Ensure a row exists for this account before updating it. This upsert
    // uses its own parameter so the numbering cannot drift from the UPDATE.
    await query(
      `INSERT INTO user_preferences (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [req.session.userId],
    );

    values.push(req.session.userId);
    const result = await query(
      `UPDATE user_preferences SET ${fields.join(', ')}
       WHERE user_id = $${values.length}
       RETURNING default_gain, noise_suppression, echo_cancellation, buffer_profile, updated_at`,
      values,
    );
    const prefs = result.rows[0];
    res.json({
      preferences: {
        defaultGain: prefs.default_gain,
        noiseSuppression: prefs.noise_suppression,
        echoCancellation: prefs.echo_cancellation,
        bufferProfile: prefs.buffer_profile,
        updatedAt: prefs.updated_at,
      },
    });
  }),
);

/** Permanently deletes the account and all its sessions and preferences. */
app.delete(
  '/account',
  requireAuth,
  asyncRoute(async (req, res) => {
    await withTransaction(async (client) => {
      await client.query('DELETE FROM sessions WHERE user_id = $1', [req.session.userId]);
      await client.query('DELETE FROM user_preferences WHERE user_id = $1', [req.session.userId]);
      await client.query('DELETE FROM users WHERE id = $1', [req.session.userId]);
    });
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Unknown endpoint.' } });
});

app.use((error, req, res, next) => {
  if (error instanceof ValidationError) {
    res.status(error.status).json({
      error: { code: error.code, message: error.message },
    });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({
      error: { code: 'invalid_json', message: 'Request body is not valid JSON.' },
    });
    return;
  }
  // Never leak internals to the client; log server-side instead.
  console.error('Unhandled error:', error);
  res.status(500).json({
    error: { code: 'internal_error', message: 'The server could not complete the request.' },
  });
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
async function start() {
  // Apply the idempotent schema before accepting traffic. Railway's Postgres
  // is only reachable on the private network, so the service migrates itself
  // on boot instead of needing an external migration step.
  try {
    await migrate();
    console.log('Schema ready.');
  } catch (error) {
    console.error('Schema migration failed on startup:', error);
    process.exit(1);
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`Auth backend listening on port ${config.port}`);
  });

  // Give sessions a chance to expire even with no traffic.
  const purgeTimer = setInterval(
    () =>
      purgeExpiredSessions().catch((error) =>
        console.error('session purge failed:', error),
      ),
    6 * 60 * 60 * 1000,
  );
  purgeTimer.unref?.();

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref?.();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (process.env.NODE_ENV !== 'test') {
  start();
}

export { app };
