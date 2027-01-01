# Deployment (Railway)

The service runs on Railway as a Dockerfile build, with Railway's Postgres for
storage. Two services live in one project:

```
bluetooth-audio  (project)
├── backend     ← this repo, Dockerfile build, public domain
└── Postgres    ← Railway Postgres template, private networking
```

## Environment variables

| Variable | Where it comes from |
|---|---|
| `PORT` | Injected by Railway |
| `DATABASE_URL` | Added as a reference to the Postgres service |
| `DATABASE_SSL` | Set to `false` when using Railway's private network |
| `ALLOWED_ORIGINS` | Comma-separated list, or `*` |

## Deploy source

Railway builds `Dockerfile` from `railway.json`:

```json
{ "build": { "builder": "DOCKERFILE" }, "deploy": { "healthcheckPath": "/health" } }
```

## Migrations

`src/schema.sql` is idempotent. Apply it once after the database is provisioned,
either by running `npm run migrate` with `DATABASE_URL` pointed at the Railway
Postgres, or from a Railway shell.
