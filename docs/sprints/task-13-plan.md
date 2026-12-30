# Task 13 plan: sign-in on the server (approved 2026-12-30)

UC03, S1.4. Done when the error is the same in every failed case. Three commits on the branch `s1.4-sign-in`, each needs the owner's approval before the next: **13a** the table, the renames, the device cookie for several people, and revoking the old session; **13b** the sign-in service and its four routes; **13c** the limits. The owner approved 13a and 13b together.

## 1. Routes (13b)
All under `/api/auth`, with the same shape as sign-up.

| Route | Request | Success | Errors |
|---|---|---|---|
| `POST /sign-in` | email, password, device cookie if any | Known device: `{ status: 'signed_in', user }` + session and device cookies. New device: `{ status: 'code_required', resendInSeconds }` + `loopline_sign_in` cookie | VALIDATION, INVALID_CREDENTIALS, TOO_MANY_ATTEMPTS, EMAIL_FAILED |
| `GET /sign-in` | sign-in cookie | `{ email, resendInSeconds, emailFailed }` | NOT_FOUND |
| `POST /sign-in/verify` | code + sign-in cookie | `{ user }` + session and device cookies; sign-in cookie removed | VALIDATION, CODE_INVALID, CODE_EXPIRED, NOT_FOUND, TOO_MANY_ATTEMPTS |
| `POST /sign-in/resend` | sign-in cookie | `{ resendInSeconds }` | NOT_FOUND, RESEND_TOO_SOON, TOO_MANY_ATTEMPTS, EMAIL_FAILED |

- INVALID_CREDENTIALS is a new code, HTTP 401.
- The password field only checks 1 to 128 characters. The rules for new passwords (8 or more, not common) do not apply here.

## 2. Hidden accounts (13b)
An unknown email, a wrong password and an account without a password give the same answer and take about the same time.

- **Same query:** one query finds the user and the matching device, whether or not the email exists.
- **Same work:** Argon2 always runs once. Without a user or a password it checks a dummy hash, made at startup with the same settings, and the result is always "wrong".
- **Same limits:** wrong passwords are counted by the typed email, even if it has no account.
- Only someone with the correct password can see `code_required`, EMAIL_FAILED or the email limit.

## 3. New device: remembering the password step

| | A. Table `sign_in_attempts` (chosen) | B. Signed cookie, no table |
|---|---|---|
| How | Random token in the cookie, its hash in the table | Cookie holds user id and expiry, signed by the server |
| Schema | One small table | None |
| Cancel early (password reset, already used) | Delete the row | Not possible without extra checks |
| New ideas or secrets | None, same as sign-up | A signing key and our own token format |

**Schema (13a):** `sign_in_attempts`: `id`, `token_hash` (unique), `user_id` (FK, indexed), `expires_at` (1 hour), `created_at`. `verification_codes` does not change: `new_device` codes already belong to the user.

- **Refresh:** `GET /sign-in` reads the attempt from the cookie.
- **Resend:** the existing `resendCode`.
- **60-second rule (D138):** signing in again within 60 seconds creates a new attempt but sends no email. The last code still works, in either browser, because it belongs to the user. After 60 seconds a new code replaces it.
- **EMAIL_FAILED:** the cookie is set before sending, so "Try again" works.
- **Verify:** one transaction marks the code used, deletes the attempt, and creates the session and the device.
- **Cleanup:** each new-device sign-in deletes that user's expired attempts.
- **Password changed in between:** the transaction locks the user and checks that the password hash is still the one that was tested. If not, INVALID_CREDENTIALS.

## 4. Known device
- **Check:** after the password is correct, the cookie's token must match a `trusted_devices` row **of this user**, used within the last year. The server checks the year itself.
- **Renewal:** each password sign-in updates `last_used_at` and gives the cookie another year. The token stays the same, so a lost response cannot break it.
- **Several people, one browser (13a):** the cookie holds up to 5 tokens, separated by dots, most recent first. Each person still needs their own code once. No schema change, and existing cookies keep working.
- One token is never shared between people: someone could plant a token they know and have it trusted for the next person.

## 5. Limits (13c)

| Limit | Number | Stored in |
|---|---|---|
| Wrong passwords per IP | 20 per hour | memory |
| Wrong passwords per email, from unknown devices | 30 per 15 minutes | memory |
| Wrong passwords per known device | 30 per 15 minutes, counted separately | memory |
| New-device emails per account | 5 per hour, 10 per day | PostgreSQL (`emails`) |
| Resends and failed codes per IP | the existing limits, shared with sign-up | memory |

- **Owner lockout:** one IP is stopped at 20, so it cannot reach the account's 30 alone. An attacker with several IPs can block only new devices, for at most 15 minutes at a time. The owner's known devices keep working.
- **Known weakness:** a continuous attack from many IPs can keep blocking the owner on new devices.
- **Known weakness, added by the owner:** people in one office share an IP address, so 20 wrong passwords can block all of them for up to an hour. The number stays. Record this in decision 144, to be checked in the human testing.
- **Guessing:** 30 per 15 minutes is at most 2,880 guesses a day. Common passwords are already refused, and a new device still needs the code.
- **Counting:** each try counts on arrival and is given back if the password was correct, so parallel guesses cannot pass together. Over the limit, even a correct password gets TOO_MANY_ATTEMPTS.
- **Email limit:** without it, someone who knows the password could keep requesting codes and guessing. It is separate from sign-up emails, so a stranger cannot use it up.
- **Memory** is enough for one server. A restart resets the counters, as in D141.

## 6. An existing session in this browser
- A successful sign-in creates a new session and revokes the one in this browser's cookie, in the same transaction, even if it belongs to someone else.
- A wrong password, or waiting for the code, leaves the old session alone. Other browsers are never affected.
- Sign-up does the same, with the same function (13a). Before, it left the old session open in the database.

## 7. Reuse and changes
- **Reused as is:** token functions, code creation, checking and resending, the new-device email in both languages, and the IP limiter.
- **Renamed (13a), with no change in behaviour:**
  - `verifySignUpRequestSchema` → `verifyCodeRequestSchema`
  - `openSignUpResponseSchema` → `openCodeResponseSchema`, and its type
  - `signUpEmailsPerAddress` → `codeEmailsPerAddress`
  - `sign-up-test-world.ts` → `auth-test-world.ts`
- **Changed:** `createSession` also revokes the old session (13a); the device cookie holds several tokens (13a); the email limit covers `new_device` (13c).
- **New:** `sign-in-service.ts` and `sign-in-repository.ts` (13b), `attempt-counter.ts` (13c).

## 8. Tests
- **Same error:** unknown email, wrong password and no password give the same status, body and cookies, with one Argon2 check each. No stopwatch tests.
- **New device:** no session before the code; refresh; resend; the 60-second rule in one and two browsers; EMAIL_FAILED; every UC05 error; an attempt after 1 hour.
- **Known device:** no code needed; another user's token; after 1 year; renewal; two people taking turns; a sixth person.
- **Limits (13c):** each number; the same for unknown emails; a known device works while the account is blocked; sign-up emails do not use up the sign-in limit.
- **Sessions:** the old one is revoked only on success; other browsers untouched.
- **At the same time:** parallel wrong passwords cannot pass a limit (13c); two new-device sign-ins send one email; one code sent twice creates one session; a password changed during sign-in gives INVALID_CREDENTIALS.
- **Secrets:** no password, code or token in the database or the log.

## 9. Docs (approved)
Each commit updates the docs it affects: UC02, UC03, UC05, the constants, the ERD, new decision 144, and code shown in `docs/learn/`. The Arabic learning note comes after the owner approves the feature. Screens, their text and the guide are task 14.

1. UC03: the token matches a row **of this user, used within the last year**, not just "a" row.
2. UC03: add TOO_MANY_ATTEMPTS, the same for every email, and the missing writes.
3. UC04: a password reset deletes unfinished sign-ins. Written in UC04 now, built in task 21.
4. No rule deletes old sessions, devices or `new_device` codes. Left for later; not needed now.
