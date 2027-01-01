-- Accounts schema for the Bluetooth Audio app.
-- Stores identity and preferences only. No audio, recordings, or mic samples
-- are ever written to this database (spec section 13).

CREATE TABLE IF NOT EXISTS users (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email        TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Case-insensitive uniqueness without relying on a collation. Postgres does
-- not accept expression-based UNIQUE table constraints, so this is an index.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique
    ON users (lower(email));

CREATE TABLE IF NOT EXISTS sessions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at   TIMESTAMPTZ NOT NULL,
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    user_agent   TEXT
);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_gain       DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    noise_suppression  BOOLEAN NOT NULL DEFAULT FALSE,
    echo_cancellation  BOOLEAN NOT NULL DEFAULT FALSE,
    buffer_profile     TEXT NOT NULL DEFAULT 'balanced',
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
