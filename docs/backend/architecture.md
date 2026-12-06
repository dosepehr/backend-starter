---
title: Backend Architecture
app: global
document_type: backend-architecture
author: dosepehr
created_at: 2026-12-06
updated_at: 2026-12-06
reviewed_at: null
status: draft
version: 1.0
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

Everything is registered in [app.module.ts](../../src/app.module.ts) (and `AuditInterceptor` in [database.module.ts](../../src/database/database.module.ts)), so there is no hidden `app.useGlobal*` setup in `main.ts`. AdminJS is a plain Express router: none of the above applies to `/admin`.

## Authentication

- **Session store (Redis):**
  - `session:<id>` holds `{ userId, secretHash, ip, userAgent, createdAt, lastUsedAt }` and expires 7 days after its last use.
  - `user-sessions:<userId>` is a sorted set of session ids scored by last use. It drives the session list and the cap of 5, which evicts the least recently used.
- **Refresh token:** `<sessionId>.<secret>`. Only `sha256(secret)` is stored. Each refresh rotates the secret. Presenting an old secret revokes every session of the user (reuse detection).
- **Access token:** a JWT (HS256, 15 minutes) carrying `{ sub, sid }`. `SessionService.authenticate` accepts it only while `session:<sid>` exists. That makes logout, revoke and password changes take effect immediately, with no blacklist. The role is read from the DB on each request, so role changes apply at once and the token carries no role.
- **OTP:**
  - The code is stored for 2 minutes.
  - 5 wrong guesses burn it.
  - At most 3 codes per mobile per 10 minutes.
  - Codes are compared in constant time and consumed on success.
  - Sent via `SmsService`; returned in responses only when `NODE_ENV !== 'production'`.
- **Password login:** 5 failures per mobile lock it for 15 minutes using an atomic Redis counter. Unknown mobiles still go through a bcrypt compare (cost 12), so timing does not reveal which numbers are registered. The admin panel login uses the same `AuthService.validateCredentials`.

Error codes for all of these are in [error-code.enum.ts](../../src/common/exceptions/error-code.enum.ts).

## Data layer

- **Entities** extend [`AuditableEntity`](../../src/database/auditable.entity.ts): `id`, `createdAt`, `updatedAt`, `deletedAt` (soft delete), `recoveredAt`, and `createdBy` / `updatedBy` / `deletedBy` / `recoveredBy`, which are relations to `User`.
  - `createdBy`/`updatedBy` are stamped by `AuditSubscriber` on save during a request.
  - `deletedBy`/`recoveredBy` are stamped by `BaseService`, because TypeORM's `softRemove()`/`recover()` only write `deletedAt`.
  - Audit relations are loaded only when asked for: pass `relations: AUDIT_RELATIONS`.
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

`npm test` runs the unit tests (`*.spec.ts`, next to the code). OTP and session tests use the local Redis on DB 15 with a per-run key prefix, via [src/test/redis-cache.ts](../../src/test/redis-cache.ts), so a Redis server must be running. There are no end-to-end tests against MySQL yet.

## Known limitations

- Throttling is per process (in-memory). Multiple instances need a Redis-backed throttler storage.
- The AdminJS session uses express-session's default in-memory store: sessions are lost on restart and it is not meant for production scale.
- Two simultaneous refreshes with the same refresh token are treated as reuse and revoke all sessions. Clients must serialise refreshes.
- Login lockout is per mobile, so anyone can lock a known number for 15 minutes. This is a deliberate trade-off against password guessing.
