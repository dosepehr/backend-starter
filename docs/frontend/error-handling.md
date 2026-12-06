---
title: Frontend Error Handling Guide
app: global
document_type: frontend-error-handling
author: dosepehr
created_at: 2026-07-10
updated_at: 2026-12-06
reviewed_at: null
status: draft
version: 2.0
---

# Frontend Error Handling Guide

Every error shape the API returns and how a client should react. One global filter ([all-exceptions.filter.ts](../../src/common/filters/all-exceptions.filter.ts)) produces them, so the rules are the same for every endpoint.

## Rule of thumb

- **Control flow** (retry, refresh, redirect, which form field to highlight): branch on the HTTP status and on `code`.
- **Display**: use `message` and `errors`.
- Never write `if (message === '…')`. Messages can be reworded; `code` values are stable.

## Error envelope

```json
{
  "status": false,
  "code": "USER_NOT_FOUND",
  "message": "User not found",
  "requestId": "8841d7ad-5a06-46e3-9273-a72031663553"
}
```

- `status` is always `false` on errors (`true` on success).
- `code` is always present: either a specific code from the table below, or the HTTP status name when there is none (`BAD_REQUEST`, `NOT_FOUND`, `TOO_MANY_REQUESTS`, `INTERNAL_SERVER_ERROR`, …).
- `message` is safe to show as is, except on 500s (see below).
- `requestId` matches the `X-Request-ID` response header. Log it with every reported error, and show it in "contact support" flows. You may send your own `X-Request-ID` (letters, digits, `-`, `_`, max 64 characters) to correlate client and server logs.

### Field errors

Validation failures add `errors`, keyed by field path (nested fields use dots, e.g. `address.city`):

```json
{
  "status": false,
  "code": "BAD_REQUEST",
  "message": "Validation failed",
  "errors": {
    "mobile": ["Invalid mobile number format"],
    "password": ["password must be longer than or equal to 8 characters"]
  },
  "requestId": "…"
}
```

Show each entry under its input. If a key matches no field in your form, show it in a general error summary rather than dropping it. Some business errors also use `errors` to point at a field, e.g. `400 WRONG_PASSWORD` carries `errors.oldPassword`.

## Error codes

| `code` | Status | Meaning |
|---|---|---|
| `TOKEN_MISSING` | 401 | No `Authorization: Bearer` header on a protected route |
| `TOKEN_INVALID` | 401 | Access token malformed or expired |
| `SESSION_REVOKED` | 401 | The token's session was ended (logout, revoke, password change/reset, reuse detection, user deleted) |
| `REFRESH_TOKEN_INVALID` | 401 | Refresh token unknown, expired, already used, or malformed |
| `INVALID_CREDENTIALS` | 401 | Wrong mobile/password on login |
| `ACCOUNT_LOCKED` | 429 | Too many failed logins; locked 15 minutes |
| `FORBIDDEN` | 403 | Logged in, but the role does not allow this |
| `OTP_INVALID` | 401 | Wrong or expired OTP |
| `OTP_TOO_MANY_ATTEMPTS` | 429 | Too many wrong guesses; the code is burned, request a new one |
| `OTP_RATE_LIMITED` | 429 | Too many codes sent to this mobile; wait 10 minutes |
| `SIGNUP_EXPIRED` | 404 | Signup details expired or were never submitted |
| `USER_NOT_FOUND` | 404 | No such user |
| `MOBILE_TAKEN` / `USERNAME_TAKEN` / `EMAIL_TAKEN` | 409 | Value already used by another account |
| `WRONG_PASSWORD` | 400 | `oldPassword` is wrong when changing the password |
| `SESSION_NOT_FOUND` | 404 | Session to revoke does not exist or is not the caller's |

The authoritative list is [error-code.enum.ts](../../src/common/exceptions/error-code.enum.ts).

## Status codes

| Status | When | Client should |
|---|---|---|
| **400** | Invalid input; also `WRONG_PASSWORD` and invalid list filters/ordering | Show `errors` inline, else `message`. Don't retry until the input changes. |
| **401** | Missing/invalid/revoked token, or wrong credentials/OTP on an auth form | See [Handling 401s](#handling-401s). |
| **403** | Role not allowed | Show a permission message. Don't retry, don't log out. |
| **404** | Resource does not exist | Show `message`; drop the item from local state / navigate back. |
| **408** | Request took longer than 30s | Offer a manual retry; don't auto-retry more than once. |
| **409** | Unique value taken (also from DB-level duplicates) | Show next to the field. Don't resend the same payload. |
| **429** | Rate limit or lockout (see `code`) | Show `message` (it says how long to wait). Never auto-retry. |
| **500** | Unexpected server failure | Show your own generic text, log `requestId`. Retry only idempotent requests. |
| **503** | Health check failed (`/health` only) | Different envelope, see below. |

### 500s

The server never sends internals to the client: a 500 always says `"Internal server error"`. The real error is in the server log under the same `requestId`. Never build UI copy that expects a specific 500 message.

### The 503 health envelope

Only `GET /api/v1/health` returns this, using Terminus' own format:

```json
{
  "status": "error",
  "info": { "database": { "status": "up" } },
  "error": { "redis": { "status": "down", "message": "…" } },
  "requestId": "…"
}
```

`status` is the string `"error"` here, not `false`. Don't parse it with the normal envelope parser.

## Handling 401s

Decide by `code`, not by message text:

```
switch (error.code) {
  case 'TOKEN_MISSING':
  case 'TOKEN_INVALID':
  case 'SESSION_REVOKED':
    // The session is the problem.
    try POST /auth/refresh once
      success → retry the original request with the new access token
      401     → clear tokens, redirect to login (no error toast needed)
    break

  case 'REFRESH_TOKEN_INVALID':
    // Final: clear tokens, redirect to login. Never retry /auth/refresh.
    break

  case 'INVALID_CREDENTIALS':
  case 'OTP_INVALID':
    // Wrong input on a login/verify/reset form. Show message inline.
    // Do NOT clear tokens, redirect, or call /auth/refresh.
    break
}
```

The most common integration bug is treating every 401 as "log out". A wrong password on the login form is not a session problem.

**Multiple tabs:** a refresh token is single use, and reusing an already-rotated one revokes *all* the user's sessions. Let one tab own refreshing (a lock or a shared worker). See the [auth guide](./auth-guide.md#token-lifecycle).

## Network failures

There is no response to parse (offline, DNS, CORS, aborted request):

- Show "check your connection". Don't read `message`/`errors`.
- Retry with backoff is fine.
- Never treat it as a 401: losing connectivity must not log the user out.

## Checklist for a new API call

- [ ] Parse the envelope with one shared helper (`status`, `code`, `message`, `errors`, `requestId`).
- [ ] Map `errors` to form fields before falling back to `message`.
- [ ] One shared 401 → refresh → retry-once → login handler (an HTTP-client interceptor), driven by `code`.
- [ ] Never auto-retry 400 / 401 on auth forms / 403 / 404 / 409 / 429.
- [ ] Allow manual or backoff retry for 408, 500, 503 and network errors.
- [ ] Log `requestId` with every reported error.
