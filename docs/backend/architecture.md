---
title: Backend Architecture
app: global
document_type: backend-architecture
author: dosepehr
created_at: 2026-12-06
updated_at: 2026-12-07
reviewed_at: null
status: draft
version: 1.3
---

# Backend Architecture

How the code is organised, how a request flows through it, and how to add a module. For the API contract, see [../frontend/](../frontend/).

## Stack

NestJS 12 on Express 5 · TypeScript 6 (strict, CommonJS) · MySQL via TypeORM 0.3 · Redis via ioredis 5 · AdminJS 7 · Winston · Swagger · Jest 30.

Version pins worth knowing:

- **TypeORM stays on 0.3** because `@adminjs/typeorm` requires `~0.3`. Moving to TypeORM 1.x means replacing or upgrading the admin adapter first.
- **ioredis stays on 5.x** because TypeORM 0.3 declares an optional peer of `ioredis@^5`.
- **Node ≥ 24.15** (`engines`, `.nvmrc`): the Nest 12 CLI generators require it. Building and running work on older 24.x.
- **Jest runs with `--experimental-vm-modules`** (in the npm scripts) because Nest 12 packages are ESM-only and Jest loads them through `require(esm)`.

## Folder structure

```
src/
  main.ts                 bootstrap: logger, http setup, prefix/versioning, swagger, listen
  app.module.ts           module list + global pipe, filter, guards, interceptors, middleware
  config/                 env schema (zod), database, http (helmet/CORS/static), logger, swagger, throttler
  common/                 domain-free HTTP plumbing
    decorators/           @DocsResponse, @DocsErrors, @ResponseMessage, @RequestTimeout, @ClientInfo
    exceptions/           ErrorCode enum, TooManyRequestsException
    filters/              AllExceptionsFilter → error envelope
    interceptors/         Response (success envelope), Timeout, CleanupUploads
    middlewares/          RequestId, AccessLog
    pipes/                global ValidationPipe options
    responses/            PaginatedResult
    utils/hash.ts         bcrypt + sha256 + constant-time compare
  infrastructure/         technical services
    cache/                CacheService (Redis)
    logger/               AppLogger (Winston)
    health/               GET /health
    sms/                  SmsService (stub; plug a provider here)
    admin/                AdminJS panel at /admin
  database/               persistence building blocks
    auditable.entity.ts   base entity: id, timestamps, soft delete, audit users
    base.service.ts       list / softRemove / recover / hardRemove
    audit/                request-scoped "who did it" context + subscriber
    query/                list toolkit: @ListQuery, filters, search, ordering, pagination
  modules/                business modules
    auth/                 signup, login, OTP, sessions, profile; global guards
    users/                User entity, UsersService, admin endpoints
    file/                 upload storage + image processing (no routes)
  test/                   shared test helpers
```

Dependencies point downward: `modules → database/infrastructure → common`. Exceptions are the auth decorators (`@Public`, `@Roles`) used by infrastructure controllers, and `AuditableEntity`'s relation to `User`.

## Request lifecycle

```
RequestIdMiddleware        X-Request-ID (client value if safe, else UUID)
AccessLogMiddleware        one log line per finished request (incl. rejected ones)
ThrottlerGuard             10/s and 100/min per IP (in-memory)
AuthGuard                  Bearer JWT → session must exist in Redis → user loaded from DB
RolesGuard                 @Roles()
TimeoutInterceptor         408 after 30s (@RequestTimeout to override)
CleanupUploadsInterceptor  deletes multer files if the request fails
ResponseInterceptor        { status, message, data, meta? }; only @Expose()d fields are sent
AuditInterceptor           AsyncLocalStorage with the acting user id
ValidationPipe             whitelist + transform, errors grouped by field
handler
AllExceptionsFilter        any error → { status:false, code, message, errors?, requestId }
```

Everything is registered in [app.module.ts](../../src/app.module.ts) (and `AuditInterceptor` in [database.module.ts](../../src/database/database.module.ts)), so there is no hidden `app.useGlobal*` setup in `main.ts`. AdminJS is a plain Express router: none of the above applies to `/admin`. Its edit action is wrapped with `withAudit()` ([admin-access.ts](../../src/infrastructure/admin/admin-access.ts)), so panel edits are still audited as the logged-in admin.

## Authentication

- **Session store (Redis):**
  - `session:<id>` holds `{ userId, secretHash, ip, userAgent, createdAt, lastUsedAt }` and expires 7 days after its last use.
  - `user-sessions:<userId>` is a sorted set of session ids scored by last use. It drives the session list and the cap of 5, which evicts the least recently used.
- **Refresh token:** `<sessionId>.<secret>`. Only `sha256(secret)` is stored. Each refresh rotates the secret with an atomic compare-and-swap in Redis (`CacheService.replaceIf`, a Lua script), so of two concurrent refreshes with one token exactly one succeeds. Presenting an old secret revokes every session of the user (reuse detection).
- **Access token:** a JWT (HS256, 15 minutes) carrying `{ sub, sid }`. `SessionService.authenticate` accepts it only while `session:<sid>` exists. That makes logout, revoke and password changes take effect immediately, with no blacklist. The role is read from the DB on each request, so role changes apply at once and the token carries no role.
- **OTP:**
  - The code is stored for 2 minutes.
  - 5 wrong guesses burn it.
  - At most 3 codes per mobile per 10 minutes.
  - Codes are compared in constant time and consumed on success. Only the request that actually deletes the code wins, so concurrent submissions of one code cannot both succeed.
  - Sent via `SmsService`; returned in responses only when `NODE_ENV !== 'production'`.
- **Password login:** 5 failures per mobile lock it for 15 minutes using an atomic Redis counter. Unknown mobiles still go through a bcrypt compare (cost 12), so timing does not reveal which numbers are registered. The admin panel login uses the same `AuthService.validateCredentials`.

Error codes for all of these are in [error-code.enum.ts](../../src/common/exceptions/error-code.enum.ts).

## Data layer

- **Every entity** extends [`AuditableEntity`](../../src/database/auditable.entity.ts): `id`, `createdAt`, `updatedAt`, `deletedAt` (soft delete), `recoveredAt`, and `createdBy` / `updatedBy` / `deletedBy` / `recoveredBy`, which are nullable relations to `User` (`ON DELETE SET NULL`). [auditable-entities.spec.ts](../../src/database/auditable-entities.spec.ts) fails if any `*.entity.ts` does not extend it.
- **The audit columns fill themselves.** [`AuditSubscriber`](../../src/database/audit/audit.subscriber.ts) stamps the acting user (from the request; nothing is stamped outside a request) for every TypeORM write path:

  | Call | Columns set |
  |---|---|
  | `save()` new / `insert()` | `createdBy`, `updatedBy` |
  | `save()` existing / `update()` | `updatedBy` |
  | `softRemove(entity)` | `deletedAt`, `deletedBy` |
  | `recover(entity)` | `recoveredAt`, `recoveredBy`; `deletedAt`, `deletedBy` cleared |
  | `softDelete()` / `restore()` | rejected with an error; TypeORM does not tell subscribers which rows they touch |

  TypeORM's `softRemove()`/`recover()` SQL only writes `deletedAt`, so the subscriber records `deletedBy`/`recoveredBy` with a follow-up `UPDATE` in the same transaction.
- Audit relations are loaded only when asked for: pass `relations: AUDIT_RELATIONS`.
- **Timestamps have whole-second precision.** TypeORM's query builders (used by `update()`, `softRemove()` and `save()` of an existing row) write a bare `CURRENT_TIMESTAMP`, while inserts would use `CURRENT_TIMESTAMP(6)`. Mixing the two could store an `updatedAt` earlier than `createdAt`, so every audit timestamp is `datetime` without fractions.
- **Serialisation is opt-in:** `ResponseInterceptor` uses `excludeExtraneousValues`, so a column reaches the client only if it has `@Expose()`.
- **Schema:** `DB_SYNCHRONIZE=true` syncs tables from entities (development only). There are no migrations yet (see the index's Known gaps).

## Adding a list endpoint

1. Entity extends `AuditableEntity`, registered with `TypeOrmModule.forFeature([…])` in its module (entities are auto-loaded from there).
2. Service extends `BaseService<Entity>` and passes the repository to `super()`.
3. Define a `ListConfig<Entity>`: `filterableFields`, `searchableFields`, `orderableFields`, `defaultOrdering`, `relations`.
4. Controller:

```ts
@Get()
@DocsList('Products retrieved successfully', Product)
findAll(@ListQuery() query: ListQuery) {
  return this.productsService.findAll(query, PRODUCT_LIST_CONFIG);
}
```

[users.controller.ts](../../src/modules/users/users.controller.ts) is the working example, and [users-admin.md](../frontend/users-admin.md) documents the resulting query syntax.

`@ListQuery()` is a custom parameter decorator on purpose. The global ValidationPipe whitelist would strip filter params from a `@Query()` DTO, and Express 5's default "simple" query parser would not nest `field[$op]`, which is why [http.config.ts](../../src/config/http.config.ts) switches to the extended parser.

## File uploads

[`uploadTo(folder, rules)`](../../src/modules/file/file-storage.ts) returns multer options: MIME allowlist, size limit, and a random file name whose extension comes from the MIME type, never from the client's filename. `FileService.upload()` can then resize or convert with sharp, which also rejects bytes that are not an image, and records the file. `/uploads` is served with `Content-Security-Policy: sandbox`, so an uploaded HTML/SVG file cannot run script.

## Testing

| Script | Runs |
|---|---|
| `npm test` | everything |
| `npm run test:unit` | unit tests (`*.spec.ts` next to the code) |
| `npm run test:e2e` | end-to-end tests (`<unit>/e2e/*.e2e.spec.ts`) |
| `npm run test:cov` | everything, with coverage (HTML report in `coverage/`) |

- **Requirements:** the MySQL and Redis from `.env`. Unit tests that need Redis use DB 15 with a per-run key prefix ([src/test/redis-cache.ts](../../src/test/redis-cache.ts)).
- **End-to-end tests** boot the real `AppModule` with the same setup as `main.ts` (`configureApp()` in [app.setup.ts](../../src/app.setup.ts)) and call it over HTTP ([src/test/e2e-app.ts](../../src/test/e2e-app.ts)). Each Jest worker gets its own database, `<DB_NAME>_e2e_<worker>`, created at start and dropped at the end, plus Redis DB 14. The database named in `.env` is never touched. Requests carry a random `X-Forwarded-For`, so the per-IP throttler only applies when a test pins an IP.
- **AdminJS is replaced by an empty module in e2e runs**, because it is ESM-only and deadlocks Jest's module loader. Its logic (`isAdmin`, `withAudit`, `adminAuthenticator`, the resources) has unit tests. `admin.module.ts` is the only file excluded from coverage.
- **Coverage thresholds** (`package.json` → `jest.coverageThreshold`): 95% statements, lines and functions, and 80% branches. Most uncovered branches are the ones TypeScript emits for decorator metadata.

`@SkipThrottle()` without arguments only skips a throttler named `default`. Use `@SkipThrottling()` ([skip-throttling.decorator.ts](../../src/common/decorators/skip-throttling.decorator.ts)), which skips every configured throttler.

## Known limitations

- Throttling is per process (in-memory). Multiple instances need a Redis-backed throttler storage.
- The AdminJS session uses express-session's default in-memory store: sessions are lost on restart and it is not meant for production scale.
- Two simultaneous refreshes with the same refresh token: one succeeds, the other is treated as reuse and revokes all sessions. Clients must serialise refreshes.
- Login lockout is per mobile, so anyone can lock a known number for 15 minutes. This is a deliberate trade-off against password guessing.
