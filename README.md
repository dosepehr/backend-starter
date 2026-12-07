# Nest Backend Starter

A NestJS starter for production APIs: password and OTP authentication with revocable sessions, role-based access, an audit trail, a filter/search/paginate toolkit, file uploads, an admin panel, structured logging and health checks.

**Documentation:** [docs/DOCUMENTATION_INDEX.md](docs/DOCUMENTATION_INDEX.md)

## Stack

NestJS 12 (Express 5) · TypeScript 6 · MySQL + TypeORM 0.3 · Redis · AdminJS 7 · Winston · Swagger · Jest

## Getting started

Requirements: Node ≥ 24.15 (see `.nvmrc`), MySQL, Redis.

```bash
npm install
cp .env.example .env      # fill in DB credentials and two secrets:
openssl rand -hex 32      # → JWT_SECRET, then again → ADMIN_SESSION_SECRET
npm run start:dev
```

| URL | What |
|---|---|
| `http://localhost:<PORT>/api/v1` | API |
| `http://localhost:<PORT>/docs` | Swagger (when `SWAGGER_ENABLED=true`) |
| `http://localhost:<PORT>/admin` | Admin panel (ADMIN users; log in with mobile + password) |
| `http://localhost:<PORT>/api/v1/health` | Health check (public) |

## Scripts

| Script | Does |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build` / `npm run start:prod` | Compile to `dist/` / run `dist/main.js` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` / `npm run lint:fix` | ESLint (type-aware) + Prettier |
| `npm test` | All tests (needs the MySQL and Redis from `.env`) |
| `npm run test:unit` / `npm run test:e2e` | Unit tests only / end-to-end tests only |
| `npm run test:cov` | All tests with coverage; fails below the thresholds |

## First admin

Signup only creates `USER`s. Promote an existing user in the database:

```sql
UPDATE users SET role = 'ADMIN' WHERE mobile = '09120000000';
```

## Environment variables

Validated at startup by [src/config/env.validation.ts](src/config/env.validation.ts); the app refuses to start on invalid values.

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `production` / `test`. In production, OTPs are never returned in responses. |
| `PORT` | `3000` | HTTP port |
| `TRUST_PROXY` | `0` | Reverse-proxy hops to trust for the client IP |
| `CORS_ORIGIN` | – | Comma-separated origins, or `*` (then without credentials) |
| `SWAGGER_ENABLED` | `true` | Serve Swagger at `/docs` |
| `HEALTH_DISK_THRESHOLD` | `0.9` | `/health` reports the disk down above this used fraction |
| `DB_HOST` / `DB_PORT` / `DB_USERNAME` / `DB_PASSWORD` / `DB_NAME` | – / `3306` | MySQL connection |
| `DB_SYNCHRONIZE` | `false` | Sync schema from entities. Development only. |
| `JWT_SECRET` | – | ≥ 32 characters |
| `ADMIN_SESSION_SECRET` | – | ≥ 32 characters |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` / `REDIS_DB` | `localhost` / `6379` / – / `0` | Redis connection |
| `REDIS_KEY_PREFIX` | `app:` | Prefix for every key |
| `REDIS_DEFAULT_TTL` | `300` | Default cache TTL in seconds |

## Project layout

```
src/
  config/          env schema, database, http, logger, swagger, throttler
  common/          filters, interceptors, middlewares, decorators, error codes
  infrastructure/  cache (Redis), logger, health, sms, admin panel
  database/        AuditableEntity, BaseService, audit trail, list toolkit
  modules/         auth, users, file
```

Details, the request lifecycle and "adding a module": [docs/backend/architecture.md](docs/backend/architecture.md).

## Before going to production

- Plug a real SMS provider into [src/infrastructure/sms/sms.service.ts](src/infrastructure/sms/sms.service.ts).
- Replace `DB_SYNCHRONIZE` with TypeORM migrations.
- Use a shared store for rate limiting and for the admin session if you run more than one instance.
- Set `TRUST_PROXY` correctly behind a load balancer, otherwise every client shares one rate-limit bucket.
