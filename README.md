# Bluetooth Audio — Accounts Backend

Small Express + Postgres service that provides user accounts for the
Bluetooth Music Player & Live Microphone app. Deployed on Railway.

**Scope:** identity and audio *preferences* only. No audio, recordings, or
microphone buffers are ever uploaded or stored here (spec section 13).

## Endpoints

`GET /health` · `POST /auth/signup` · `POST /auth/login` · `POST /auth/logout`
· `GET /auth/me` · `GET|PATCH /account/preferences` · `DELETE /account`

Full contract with payloads and error codes: [`docs/API.md`](docs/API.md).
Deployment notes: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Local development

Requires Node 20+ and a Postgres database.

```sh
npm install
export DATABASE_URL="postgresql://user:pass@host:5432/dbname"
export DATABASE_SSL=false          # omit for a TLS-required host
npm run migrate                    # applies src/schema.sql
npm start                          # http://localhost:3000
```

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Listen port (Railway injects this) |
| `DATABASE_URL` | — | Postgres connection string (Railway provides it) |
| `DATABASE_SSL` | on for Railway/production | Force TLS on or off |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `ALLOWED_ORIGINS` | `*` | Comma-separated CORS origins |
| `TRUST_PROXY` | `true` | Trust `X-Forwarded-For` from Railway's proxy |

## Tests

```sh
npm test        # node:test — password hashing, validation, session tokens
```

The HTTP surface was additionally verified end to end against a real Postgres
instance: signup, duplicate-email conflict, login, wrong password, unknown
account, `/auth/me` with and without a token, preferences read and patch,
logout and session revocation, account deletion with cascade, and rate limiting.

## Security notes

- Passwords: scrypt (N=16384, r=8, p=1), random 16-byte salt per user.
- Session tokens: 32 random bytes, stored only as SHA-256 hashes.
- Login returns an identical response for unknown email and wrong password.
- `/auth/signup` and `/auth/login` are rate limited per IP.
- `x-powered-by` is disabled; request bodies are capped at 32 kB.
- No third-party runtime dependency beyond `express` and `pg`
  (`npm audit`: 0 vulnerabilities).
