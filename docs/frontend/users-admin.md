---
title: Admin User Management API
app: users
document_type: frontend-api-reference
author: dosepehr
created_at: 2026-12-06
updated_at: 2026-12-06
reviewed_at: null
status: draft
version: 1.0
---

# Admin User Management API

Endpoints for an admin UI. Every endpoint needs an access token of a user with role `ADMIN`; others get `403 FORBIDDEN`. Source: [users.controller.ts](../../src/modules/users/users.controller.ts).

This is also the reference example of the list toolkit (filter, search, order, paginate), so the query rules below apply to any list endpoint built with `@ListQuery()`.

## `GET /api/v1/users`

```
GET /api/v1/users?page=1&limit=20&search=john&ordering=-createdAt&role=ADMIN
```

### Query parameters

| Param | Default | Rule |
|---|---|---|
| `page` | 1 | integer ≥ 1 |
| `limit` | 10 | integer 1–100 |
| `search` | – | case-insensitive "contains" across `name`, `mobile`, `email`; max 100 chars |
| `ordering` | `-createdAt` | comma-separated, `-` for descending; allowed: `id`, `name`, `createdAt` |
| `withDeleted` | false | `true` includes soft-deleted users |

### Filters

Allowed fields: `role`, `email` (nullable), `createdAt`, `deletedAt` (nullable). Other params are ignored.

| Form | Example | Meaning |
|---|---|---|
| equality | `role=ADMIN` | `role = 'ADMIN'` |
| repeated | `role=ADMIN&role=USER` | `role IN (…)` |
| operator | `createdAt[$gte]=2026-01-01` | see operators below |
| several operators | `createdAt[$gte]=2026-01-01&createdAt[$lt]=2026-02-01` | combined with AND |
| nullable | `email=true` / `email=false` | has a value / is null |
| deleted only | `deletedAt=true` | soft-deleted users (implies `withDeleted`) |

Operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$like`, `$ilike`, `$in` (comma-separated), `$between` (two comma-separated values). A bare date such as `2026-01-31` used as the end of `$between` covers that whole day.

Invalid values, unknown operators and non-orderable fields return `400` with a message naming the field.

### Response

```json
{
  "status": true,
  "message": "Users retrieved successfully",
  "data": [
    {
      "id": 21,
      "name": "john_doe",
      "mobile": "09123456789",
      "email": null,
      "role": "USER",
      "createdAt": "2026-07-08T21:54:40.640Z",
      "updatedAt": "2026-07-08T21:54:40.640Z",
      "deletedAt": null,
      "recoveredAt": null,
      "createdBy": null,
      "updatedBy": { "id": 1, "name": "admin" },
      "deletedBy": null,
      "recoveredBy": null
    }
  ],
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```

Audit fields are `{ id, name }` of the user who made the change, or `null`.

## `DELETE /api/v1/users/:id`

Soft-deletes the user and records `deletedBy`. Their sessions stop working immediately (`401 SESSION_REVOKED`), and they cannot log in. Returns the deleted user. Errors: `404`.

## `PATCH /api/v1/users/:id/recover`

Restores a soft-deleted user and records `recoveredBy` / `recoveredAt`. Returns the user. Errors: `400` (not deleted), `404`.
