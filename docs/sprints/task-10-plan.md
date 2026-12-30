# Task 10 plan: sign-up, session and limits (approved 2026-12-30)

Done when an account does not work before the correct code. Three commits, each needs the owner's approval before the next: **10a** tables, password hashing, attempts and the new email, without routes; **10b** routes, cookies, session, CSRF, `GET /me`; **10c** limits.

## 1. Routes (10b)
All under `/api/auth`. Every body is checked by a Zod schema in `shared/`.

| Route | Request | Success | Errors |
|---|---|---|---|
| `POST /sign-up` | name, email, password, locale | `{ resendInSeconds }` + attempt cookie | VALIDATION, TOO_MANY_ATTEMPTS, EMAIL_FAILED |
| `GET /sign-up` | cookie | `{ email, resendInSeconds }` | NOT_FOUND |
| `POST /sign-up/verify` | code + cookie | `{ user }` + session and device cookies | VALIDATION, CODE_INVALID, CODE_EXPIRED, NOT_FOUND, TOO_MANY_ATTEMPTS |
| `POST /sign-up/resend` | cookie | `{ resendInSeconds }` | RESEND_TOO_SOON, EMAIL_FAILED, NOT_FOUND, TOO_MANY_ATTEMPTS |
| `GET /me` | session cookie | `{ user }` | UNAUTHENTICATED |

- `user` is `{ id, name, email, locale, profileCompleted }`.
- `GET /sign-up` lets the code screen survive a page refresh. NOT_FOUND means there is no open attempt, so the app returns to the form.
- TOO_MANY_ATTEMPTS is a new code: HTTP 429 with `retryAfterSeconds`.
- After EMAIL_FAILED the cookie is still set, so "Try again" works.

## 2. Hidden accounts and replaced passwords (10a): design B
New table `sign_up_attempts`; the user is created only after the correct code.

- `sign_up_attempts`: id, token_hash (unique), email, name, password_hash, locale, expires_at (1 hour), created_at.
- `verification_codes`: user_id becomes optional, sign_up_attempt_id is added, and a CHECK requires `sign_up` codes to belong to an attempt and all others to a user.
- **Replaced password:** the browser holds a random token in an httpOnly cookie; the server stores its hash. A code works only with the attempt it was sent for.
- **Two people, same email:** each has their own attempt, code and password. A code typed in the other person's browser gives CODE_INVALID. The first correct code creates the account; the unique email index allows only one, even at the same moment. Any later correct code gives CODE_EXPIRED.
- **Hidden accounts:** a registered email follows the same path: hash the password, save an attempt and a code, send one email, set the cookie. Only the email text differs, and its code is never sent to anyone. Wrong codes, resends, limits, EMAIL_FAILED and timing therefore behave the same.
- **"Account already exists" email, in the owner's language:**
  - EN: You already have a Loopline account. Someone tried to sign up with this email. If it was you, sign in instead. If not, ignore this email.
  - AR: لديك حساب في Loopline بالفعل. حاول شخص التسجيل بهذا الإيميل. إذا كنت أنت، فسجّل الدخول بدلًا من ذلك. وإذا لم تكن أنت، فتجاهل هذا الإيميل.
- **Cleanup:** each sign-up also deletes attempts that expired more than a day ago, with their codes.
- **Addition:** `emails` keeps the address of people who never confirmed, even after their attempt is deleted. Recommend a simple cleanup that does not break the daily limit, and include it if it is small.

## 3. Passwords (10a)
- 8 to 128 characters, any kind, and not in a list of about 38,000 common passwords (SecLists, MIT licence, a file on the server only).
- Normalise (NFKC) first, so the same Arabic password works from any keyboard.
- Argon2id: 19 MiB, 2 passes, 1 thread (OWASP minimum).

| Package | Step | Reason |
|---|---|---|
| `@node-rs/argon2` 2.2.2 | 10a | in architecture.md |
| `cookie-parser` 1.4.7 and its types | 10b | new: Express can set cookies but not read them |
| `express-rate-limit` 8.7.6 | 10c | in architecture.md |

## 4. Session (10b)
- Token: 32 random bytes in the cookie, only its SHA-256 hash in the table.
- All cookies: HttpOnly, SameSite=Lax, Secure in production. `loopline_session` 30 days, fixed. `loopline_device` 1 year. `loopline_sign_up` 1 hour.
- One transaction creates the user, session and trusted device and marks the code as used.
- CSRF: SameSite=Lax, plus a check on every request that changes data: if `Sec-Fetch-Site` is not same-origin, answer FORBIDDEN. No CSRF token.
- **Addition:** say what happens when `Sec-Fetch-Site` is missing. Suggested: check `Origin` instead, and allow the request only if both are missing.
- `requireUser` middleware finds a session that is not expired or revoked. The app calls `GET /me` when it loads.

## 5. Limits (10c)

| Limit | Number | Stored in |
|---|---|---|
| Sign-up emails per address | 5 per hour, 10 per day | PostgreSQL, counted from `emails` |
| Wrong codes per code | 5 | PostgreSQL (task 9) |
| Sign-ups per IP | 20 per hour | memory |
| Resends per IP | 20 per hour | memory |
| Failed code checks per IP | 30 per hour | memory |

- Failed emails don't count per address, so "Try again" still works.
- After a restart the IP counters start again; the per-address limits remain.
- `TRUST_PROXY_HOPS` (default 0) says how many proxies to trust. Set it at S12.1.
- Known weakness: someone can use up an address's 5 emails and delay its owner's sign-up. Without the limit they could flood the inbox.
- **Addition:** the limit per address ignores letter case, counts the "account already exists" emails too, and holds when several sign-ups arrive at the same moment.

## 6. Which page opens
The API returns facts (`profileCompleted`, later the company), and one function in the web app picks the page (decision 133). Until task 20 that is the current home page.

## 7. Tests
- Done when: no user or session exists before the correct code, and `GET /me` gives 401.
- Hidden accounts: the same script for a new and a registered email (sign-up, wrong codes, resend, EMAIL_FAILED, limits). Status, body and cookies must match, with one hash and one email each. No stopwatch tests.
- Replaced password: two attempts for one email; the account gets the name and password of the confirmed attempt.
- Same moment: two correct codes for one email create one account.
- Limits: each number, and the per-address limits after a restart.
- Session: only hashes stored, cookie settings, expired and revoked sessions, a request from another site.
- Passwords: length, common list, Arabic text, never in a log.

## 8. Doc changes (approved)
- UC02: no unverified user; the account is created after the code. UC03: remove "Email not verified yet". Someone who stops before the code signs up again.
- Decision 138's "signing up again within 60 seconds sends nothing" no longer applies to a second sign-up, which is a new attempt with its own code, limited per address. It stays for resends and new devices.
- Add the "account already exists" email to S9.3 and decision 81.
- Session 30 days, password maximum 128.
- Record all of this as decision 139. Also update the ERD and the sequence diagram in sprint-01.md.

## 9. Later
- Task 11: TOO_MANY_ATTEMPTS has no approved screen text; suggest one.
- Task 13: sign-in must take the same time for an unknown email.
