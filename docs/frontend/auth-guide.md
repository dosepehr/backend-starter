---
title: Frontend Auth Integration Guide
app: global
document_type: frontend-api-reference
author: dosepehr
created_at: 2026-07-10
updated_at: 2026-12-06
reviewed_at: null
status: draft
version: 2.0
---

# Frontend Auth Integration Guide

How a frontend app signs users up, logs them in, keeps them logged in and logs them out. Covers every `/auth` endpoint, the exact request/response shapes and the token lifecycle.

> **Status: draft.** Shapes are taken from the code ([auth.controller.ts](../../src/modules/auth/auth.controller.ts)) and its unit tests, not yet re-checked against a running server.

## Base setup

- **Base path**: `/api/v1` (global prefix `api` + URI version `1`). Example: `POST {BASE_URL}/api/v1/auth/login`.
- **Auth model**: mobile + password, or mobile + OTP. No email/username login, no OAuth.
- **Tokens** are returned in the JSON body, never in cookies:
  - `accessToken` — JWT, 15 minutes. Send as `Authorization: Bearer <accessToken>`.
  - `refreshToken` — opaque string, rotates on every refresh. The session it belongs to lives 7 days from its last use.
  - `sessionExpiry` — Unix timestamp **in seconds** when the access token expires; schedule a silent refresh from it.
- Swagger UI (when `SWAGGER_ENABLED=true`): `{BASE_URL}/docs`.

## Response envelope

Every success:

```json
{ "status": true, "message": "Logged in successfully", "data": { } }
```

`data` is omitted when an endpoint has nothing to return (e.g. logout). Every error:

```json
{
  "status": false,
  "code": "INVALID_CREDENTIALS",
  "message": "Invalid credentials",
  "requestId": "8841d7ad-5a06-46e3-9273-a72031663553"
}
```

Branch on `code`, show `message`. Full rules: [error-handling.md](./error-handling.md).

## Field rules

| Field | Rule |
|---|---|
| `mobile` | `^09\d{9}$`, e.g. `09123456789` |
| `otp` | exactly 6 digits |
| `name` | 3–20 characters, unique |
| `email` | valid email, max 100, unique |
| new password (`password` at signup, `newPassword`) | 8–64 characters with an uppercase letter, a lowercase letter, a digit and a symbol, e.g. `SecurePass123!` |
| existing password (`password` at login, `oldPassword`) | non-empty, max 64 |

## OTP delivery

OTPs are 6 digits, valid for **2 minutes**, sent by SMS.

- **Outside production** the code is also returned as `data.otp` so flows can be tested without SMS. In production `otp` is never in the response. Do not build UI that depends on it.
- Each code allows **5 wrong guesses**; the 6th attempt burns it (`429 OTP_TOO_MANY_ATTEMPTS`) and the user must request a new one.
- One mobile can receive **3 codes per 10 minutes** across all OTP endpoints (`429 OTP_RATE_LIMITED`).
- A correct code is consumed: it cannot be used twice.

---

## Signup (two steps)

### 1. `POST /auth/signup/details` — public

```json
{ "mobile": "09123456789", "name": "john_doe", "password": "SecurePass123!" }
```

**200**

```json
{ "status": true, "message": "Signup details saved, OTP sent", "data": { "otp": "123456" } }
```

(`data` is `{}` in production.) The details wait **10 minutes** for step 2.

Errors: `400` validation · `409 MOBILE_TAKEN` / `USERNAME_TAKEN` · `429 OTP_RATE_LIMITED`.

### 2. `POST /auth/signup/verify` — public

```json
{ "mobile": "09123456789", "otp": "123456" }
```

**201** — account created and logged in:

```json
{
  "status": true,
  "message": "Account created successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs…",
    "refreshToken": "3f0c2a8e-…-9d1b.kZ8u…",
    "sessionExpiry": 1783548580
  }
}
```

Errors: `400` · `401 OTP_INVALID` · `404 SIGNUP_EXPIRED` (step 1 expired or never done) · `409 MOBILE_TAKEN` / `USERNAME_TAKEN` (taken meanwhile) · `429 OTP_TOO_MANY_ATTEMPTS`.

---

## Login

### `POST /auth/check-mobile` — public (optional first step)

For a single "continue" field. **Side effect:** for a registered mobile it immediately sends a login OTP, so don't call it speculatively.

```json
{ "mobile": "09123456789" }
```

**200** — registered (`otp` only outside production):

```json
{ "status": true, "message": "Mobile checked successfully", "data": { "action": "login", "otp": "123456" } }
```

**200** — not registered:

```json
{ "status": true, "message": "Mobile checked successfully", "data": { "action": "signup" } }
```

Errors: `400` · `429 OTP_RATE_LIMITED`.

### `POST /auth/login` — public (password)

```json
{ "mobile": "09123456789", "password": "SecurePass123!" }
```

**200** — token pair (same `data` shape as signup step 2).

Errors: `400` · `401 INVALID_CREDENTIALS` · `429 ACCOUNT_LOCKED` (5 failures → locked 15 minutes; show "try again later", don't retry).

### `POST /auth/otp/resend` — public

```json
{ "mobile": "09123456789", "type": "login" }
```

`type` is `login` or `signup`. **200** — `data: { "otp": "…" }` outside production.

Errors: `400` · `404 USER_NOT_FOUND` (login, unknown mobile) · `404 SIGNUP_EXPIRED` (signup, no pending details) · `409 MOBILE_TAKEN` (signup, already registered) · `429 OTP_RATE_LIMITED`.

### `POST /auth/login/otp/verify` — public

```json
{ "mobile": "09123456789", "otp": "123456" }
```

**200** — token pair. Errors: `400` · `401 OTP_INVALID` · `404 USER_NOT_FOUND` · `429 OTP_TOO_MANY_ATTEMPTS`.

---

## Token lifecycle

### `POST /auth/refresh` — public

```json
{ "refreshToken": "3f0c2a8e-…-9d1b.kZ8u…" }
```

**200** — a new pair. **Refresh tokens are single use:** store the new one and discard the old.

```
scheduleRefresh(sessionExpiry):
  delay = sessionExpiry * 1000 - Date.now() - 60_000   // refresh a minute early
  setTimeout(refresh, max(delay, 0))

refresh():
  POST /auth/refresh { refreshToken }
  success → store { accessToken, refreshToken, sessionExpiry }; scheduleRefresh(...)
  401     → clear tokens, go to login (do not retry)
```

Errors: `400` · `401 REFRESH_TOKEN_INVALID`.

**Reuse detection:** presenting a refresh token that was already rotated means a copy exists somewhere, so the server **revokes every session of that user**. Two tabs refreshing the same token at once trigger this — let exactly one tab own refreshing (a lock or a shared worker).

### `POST /auth/logout` — authenticated, no body

**200** — `{ "status": true, "message": "Logged out successfully" }`. The session is deleted, so the current access token stops working **immediately** (not after 15 minutes). Clear local tokens even if the call fails.

### On a 401 from a protected endpoint

1. Call `/auth/refresh` once.
2. Success → retry the original request with the new access token.
3. `401` again → clear tokens, go to login.

A protected call returns `401` with:

| `code` | Meaning |
|---|---|
| `TOKEN_MISSING` | no `Authorization: Bearer` header |
| `TOKEN_INVALID` | malformed or expired access token |
| `SESSION_REVOKED` | the session was ended: logout, revoked from another device, password reset/change, session cap, reuse detection, or the user was deleted |

A user's **role** is read from the database on every request, so a role change applies on the next call without a 401.

---

## Sessions

### `GET /auth/sessions` — authenticated

Most recently used first:

```json
{
  "status": true,
  "message": "Active sessions retrieved",
  "data": [
    {
      "id": "3f0c2a8e-5b8d-4c47-9a7e-2c1f0b6d9d1b",
      "ip": "203.0.113.4",
      "userAgent": "Mozilla/5.0 …",
      "createdAt": "2026-07-08T21:54:40.646Z",
      "lastUsedAt": "2026-07-09T08:12:03.120Z",
      "current": true
    }
  ]
}
```

- `current: true` marks the session making the request.
- At most **5 sessions** per user; logging in a 6th time ends the least recently used one.
- `id` is only an identifier. Refresh tokens are never listed.

### `DELETE /auth/sessions/:id` — authenticated

Ends one of the caller's sessions (`id` from the list). Its access token stops working immediately.

**200** — `{ "status": true, "message": "Session revoked successfully" }`. Errors: `400` (not a UUID) · `404 SESSION_NOT_FOUND`.

---

## Profile

### `GET /auth/me` — authenticated

```json
{
  "status": true,
  "message": "Profile retrieved successfully",
  "data": {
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
    "updatedBy": null,
    "deletedBy": null,
    "recoveredBy": null
  }
}
```

`role` is `USER` or `ADMIN`. The audit fields (`createdBy`, …) are not loaded on this endpoint and are always `null` here.

### `PATCH /auth/me` — authenticated

Send only what changes:

```json
{
  "name": "new_name",
  "email": "user@example.com",
  "oldPassword": "SecurePass123!",
  "newPassword": "EvenMoreSecure456!",
  "rePassword": "EvenMoreSecure456!"
}
```

- `email: null` removes the email.
- With `newPassword`, both `oldPassword` and a matching `rePassword` are required.
- Changing the password **signs out all other sessions**; the current one stays.

**200** — the updated user (same shape as `GET /auth/me`).

Errors:

- `400` validation (field errors in `errors`).
- `400 WRONG_PASSWORD` — `oldPassword` is wrong. It comes back with `errors.oldPassword`; show it inline. This is deliberately **not** a 401, so it never triggers your refresh/logout handling.
- `409 USERNAME_TAKEN` / `EMAIL_TAKEN`.

---

## Forgot / reset password

### `POST /auth/password/forgot` — public

```json
{ "mobile": "09123456789" }
```

**200** — `data: { "otp": "…" }` outside production. Errors: `400` · `404 USER_NOT_FOUND` · `429 OTP_RATE_LIMITED`.

### `POST /auth/password/reset` — public

```json
{ "mobile": "09123456789", "otp": "123456", "newPassword": "NewSecurePass123!" }
```

**200** — a token pair for a fresh session. **Every other session of the user is ended.**

Errors: `400` · `401 OTP_INVALID` · `404 USER_NOT_FOUND` · `429 OTP_TOO_MANY_ATTEMPTS`.

---

## Endpoint summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/check-mobile` | – | Login or signup? Sends a login OTP if registered |
| POST | `/auth/otp/resend` | – | Resend a `login` / `signup` OTP |
| POST | `/auth/login` | – | Password login |
| POST | `/auth/login/otp/verify` | – | OTP login |
| POST | `/auth/signup/details` | – | Signup step 1 |
| POST | `/auth/signup/verify` | – | Signup step 2 (creates account, logs in) |
| POST | `/auth/refresh` | – | Rotate the token pair |
| POST | `/auth/logout` | ✓ | End the current session |
| GET | `/auth/sessions` | ✓ | List sessions |
| DELETE | `/auth/sessions/:id` | ✓ | End one session |
| GET | `/auth/me` | ✓ | Own profile |
| PATCH | `/auth/me` | ✓ | Update profile / password |
| POST | `/auth/password/forgot` | – | Send a reset OTP |
| POST | `/auth/password/reset` | – | Reset password, logs in |

Admin-only user management (`GET /users`, `DELETE /users/:id`, `PATCH /users/:id/recover`) is documented in [users-admin.md](./users-admin.md).

## Rate limits

| What | Limit | Error |
|---|---|---|
| Any request, per client IP | 10/second and 100/minute | `429 TOO_MANY_REQUESTS` |
| OTP codes sent, per mobile | 3 per 10 minutes | `429 OTP_RATE_LIMITED` |
| Wrong guesses, per OTP code | 5, then the code is burned | `429 OTP_TOO_MANY_ATTEMPTS` |
| Failed password logins, per mobile | 5, then locked for 15 minutes | `429 ACCOUNT_LOCKED` |

Never auto-retry a 429. Show `message`, which says how long to wait.

## Not supported

- Email/username login, OAuth, email verification.
- 2FA as an extra factor (OTP replaces the password, it is not layered on top).
- Device names: sessions only carry IP, user agent and timestamps.

## Changes since 1.0

For clients written against the earlier version of this guide:

- `data.message` is gone from all auth responses; the message is the top-level `message`.
- `data.otp` is only returned outside production.
- Refresh tokens are now `<sessionId>.<secret>` (still opaque; treat them as strings).
- `POST /auth/logout` takes no body.
- `GET /auth/sessions` returns an array of `{ id, …, current }`. It no longer returns `{ count, sessions }` with refresh-token values.
- `DELETE /auth/sessions/:token` is now `DELETE /auth/sessions/:id`.
- A wrong `oldPassword` returns `400 WRONG_PASSWORD` instead of `401`.
- Password reset and password change now sign out other sessions.
- Errors now include `code`.
- `name` is 3–20 characters everywhere (it was 4–20 in `PATCH /auth/me`).
