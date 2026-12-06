---
title: Documentation Index
app: global
document_type: documentation-index
author: dosepehr
created_at: 2026-12-06
updated_at: 2026-12-06
reviewed_at: null
status: active
version: 1.0
---

# Documentation Index

## Frontend (API contract)

- [frontend/auth-guide.md](./frontend/auth-guide.md) — signup, login, OTP, tokens, sessions, profile and password endpoints.
- [frontend/error-handling.md](./frontend/error-handling.md) — error envelope, error codes, status handling, 401 strategy.
- [frontend/users-admin.md](./frontend/users-admin.md) — admin user list/delete/recover and the list query syntax (filters, search, ordering, pagination).

## Backend (internals)

- [backend/architecture.md](./backend/architecture.md) — folder structure, request lifecycle, auth/session design, data layer, adding a module, testing, known limitations.

## Known gaps (flagged, not fabricated)

- Database migrations: none exist; schema changes rely on `DB_SYNCHRONIZE` in development.
- End-to-end tests against MySQL, and a verification of the response examples in `frontend/*` against a running server (all three are `draft` until then).
- An SMS provider integration guide (`SmsService` is a stub).
- ADRs for the session redesign (Redis sessions replacing the token blacklist) and the Nest 12 / TypeScript 6 upgrade.
