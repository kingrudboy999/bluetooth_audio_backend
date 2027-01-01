# Accounts API

Base URL: the Railway service domain (see `docs/DEPLOYMENT.md`).
All request and response bodies are JSON. Auth uses an opaque bearer token.

Errors are always shaped as:

```json
{ "error": { "code": "machine_readable_code", "message": "Human readable." } }
```

## Endpoints

### `GET /health`

Liveness and database reachability. No auth.

```json
{ "status": "ok", "database": true, "version": 1 }
```

Returns `503` with `"status": "degraded"` when Postgres is unreachable.

---

### `POST /auth/signup`

Creates an account. Does **not** sign the user in — the client calls
`/auth/login` next.

Request:

```json
{ "email": "user@example.com", "password": "at-least-8-chars", "displayName": "Ada" }
```

- `201` → `{ "user": { "id", "email", "displayName", "createdAt" } }`
- `409` → `email_taken` (also returned for a case variant of an existing address)
- `400` → `invalid_email` | `password_too_short` | `password_too_long` | `invalid_display_name`
- `429` → `rate_limited` (10 requests/minute per IP)

---

### `POST /auth/login`

Request:

```json
{ "email": "user@example.com", "password": "at-least-8-chars" }
```

Response `200`:

```json
{
  "token": "opaque-bearer-token",
  "expiresAt": "2027-01-31T02:04:47.291Z",
  "user": { "id": "…", "email": "…", "displayName": "…", "createdAt": "…" }
}
```

- `401` → `invalid_credentials` for both unknown email and wrong password
  (identical response and comparable timing, so the endpoint cannot be used to
  enumerate accounts)
- `429` → `rate_limited` (20 requests/minute per IP)

Send the token on every authenticated call:

```
Authorization: Bearer <token>
```

---

### `POST /auth/logout`

Revokes the presented session. `204` on success, even if the token was already
invalid. No auth required.

---

### `GET /auth/me` — auth required

```json
{
  "user": { "id": "…", "email": "…", "displayName": "…", "createdAt": "…" },
  "sessionExpiresAt": "2027-01-31T02:04:47.291Z"
}
```

- `401` → `unauthorized` when the token is missing, revoked, or expired

---

### `GET /account/preferences` — auth required

```json
{
  "preferences": {
    "defaultGain": 1.5,
    "noiseSuppression": true,
    "echoCancellation": false,
    "bufferProfile": "lowLatency",
    "updatedAt": "2027-01-01T02:05:05.193Z"
  }
}
```

Preferences are audio **settings**, never audio data. No sample, recording, or
microphone buffer is ever sent to or stored by this service (spec section 13).

---

### `PATCH /account/preferences` — auth required

Any subset of `defaultGain` (0–4), `noiseSuppression` (bool),
`echoCancellation` (bool), `bufferProfile` (string ≤ 32). Unknown fields are
ignored; an empty body returns `400 invalid_argument`.

---

### `DELETE /account` — auth required

Permanently deletes the account along with its sessions and preferences.
`204` on success. The token is invalid immediately afterwards.

---

## Data model

```
users(id uuid pk, email text, password_hash text, display_name text,
      created_at timestamptz, updated_at timestamptz)
  unique index on lower(email)

sessions(id uuid pk, user_id uuid fk cascade, token_hash text unique,
         created_at, expires_at, last_used_at, user_agent)

user_preferences(user_id uuid pk fk cascade, default_gain float8,
                 noise_suppression bool, echo_cancellation bool,
                 buffer_profile text, updated_at timestamptz)
```

Passwords are hashed with **scrypt** (`N=16384, r=8, p=1`) using a random
16-byte salt per user. Session tokens are stored only as **SHA-256 hashes**, so
a database dump yields no usable bearer tokens.

## Not implemented yet

- **Password reset / email verification.** Deferred by request until an email
  provider is chosen. The schema already has the columns it will need
  (`users.email` is verified-by-construction today; a `verified_at` column and a
  `password_reset_tokens` table would be added with the feature).
