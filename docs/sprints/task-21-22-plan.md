# Tasks 21 and 22 plan: password reset (approved 2026-12-31)

UC04, S1.5. A person who forgot their password proves with an emailed code that they own the email, then sets a new password. The old password is never shown or sent. Branch `s1.5-reset-password`.

There are two pages: **email**, then **code + new password**. Both are sent together, so one transaction uses the code and saves the password.

## 1. Routes and table

All routes are under `/api/auth`, with the same shape as sign-up.

| Route | Request | Success | Errors |
|---|---|---|---|
| `POST /password-reset` | email, page language | `{ resendInSeconds }` + cookie `loopline_password_reset` (1 hour) | `VALIDATION`, `TOO_MANY_ATTEMPTS`, `EMAIL_FAILED` |
| `GET /password-reset` | cookie | typed email, `resendInSeconds`, `emailFailed` | `NOT_FOUND` |
| `POST /password-reset/resend` | cookie | `{ resendInSeconds }` | `NOT_FOUND`, `RESEND_TOO_SOON`, `TOO_MANY_ATTEMPTS`, `EMAIL_FAILED` |
| `POST /password-reset/verify` | cookie, code, new password | `{ user }` + session and device cookies | `VALIDATION`, `CODE_INVALID`, `CODE_EXPIRED`, `NOT_FOUND`, `TOO_MANY_ATTEMPTS` |

No new error codes. A weak password is refused before the code is checked, so it does not use up a try.

**A table is needed: `password_reset_attempts`**, with `id`, `token_hash` (unique), `email`, `locale`, `expires_at` (1 hour) and `created_at`.

- An unknown email has no user, so its code must belong to the attempt, as in sign-up.
- The table does not store whether an account exists.
- `verification_codes` gets a `password_reset_attempt_id` column, and its owner check changes. Before, that check required a user for `password_reset`.
- Each new reset deletes attempts that expired more than a day ago, with their codes and emails.

## 2. Hiding accounts

**Every request sends one email**, as sign-up does:

- **Account exists:** the code, in the account's language.
- **No account:** "Someone asked to reset the password for this email, but it has no Loopline account." It has no code and uses the page's language.

The steps, waiting time, limits, wrong-code answers and `EMAIL_FAILED` are then the same for both. The API returns the email **as typed**, never as stored, because different capital letters would reveal the account.

UC04 said "send nothing" for an unknown email. Then a fast answer, or one that never fails, would reveal that there is no account. Hiding that would need fake waits or background sending, which D137 excludes.

## 3. After the new password

In one transaction: mark the code as used, save the password, then:

| What | Result |
|---|---|
| Sessions | All of this user's are closed, on every browser. This browser's old session is closed too, whoever it belongs to (D144) |
| Unfinished sign-ins | Deleted |
| Other open resets for this email | Their codes stop working. Changed while building: ending them would show a stranger with an open request that the email has an account |
| Known devices | **All forgotten**; this browser becomes known again |
| This browser | **Signed in at once**, then `firstPageFor`, including the return page (D151) |

- **Known devices:** a reset is the only way to remove a lost device today. The cost is one code on each other device.
- **Signing in at once:** OWASP advises against it because it complicates session code. We already have that code, and email code + password is what a new device needs anyway.

## 4. Account without a password

It uses the same flow: the reset **sets a first password**, and Google or GitHub sign-in keeps working. The person proved that they own the email, and the same email means the same account (D33). It needs no special code, only a test.

## 5. Limits

| Limit | Number | Shared? |
|---|---|---|
| Reset requests per IP | 20 per hour | New |
| Reset emails per address (both kinds) | 5 per hour, 10 per day | Same numbers, counted apart |
| Resends per IP | 20 per hour | Shared with sign-up and sign-in |
| Failed codes per IP | 30 per hour | Shared with sign-up and sign-in |
| Wrong tries per code | 5 | Same rule |

- That allows at most 50 guesses a day per account, out of a million codes.
- A person blocked by too many wrong passwords can still reset.
- **Known weakness:** a stranger can use up an address's 10 emails and block resets for up to a day. Signing in still works. Sign-up has the same weakness (D141).

## 6. Pages and texts

**Link on `/sign-in`:** "Forgot your password?" / «نسيت كلمة المرور؟», between the password field and the button, as in `07-sign-in-later`. It carries the typed email and the return page.

There are no pictures for the two new pages. Both use the existing card, fields, buttons and red box.

- **`/password-reset`:** title, one line of text, email field, blue button, "Back to sign in" link.
- **`/password-reset/code`:** the existing code page plus a "New password" field with "Show" under the code. The resend button, countdown, and expired and failed-email states stay the same.

| Text | English | Arabic |
|---|---|---|
| Title 1 | Reset your password | إعادة تعيين كلمة المرور |
| Intro 1 | Enter your email and we will send you a 6-digit code. | اكتب إيميلك، وسنرسل إليك رمزًا من 6 أرقام. |
| Button 1 | Send the code | إرسال الرمز |
| Title 2 | Set a new password | تعيين كلمة مرور جديدة |
| Intro 2 | We sent an email to {email}. If it has a Loopline account, you will find a 6-digit code that works for 10 minutes. | أرسلنا إيميلًا إلى {email}. إذا كان له حساب في Loopline، فستجد فيه رمزًا من 6 أرقام صلاحيته 10 دقائق. |
| Field | New password | كلمة المرور الجديدة |
| Button 2 | Save and sign in | حفظ وتسجيل الدخول |
| Ended | This password reset has ended. Start again. | انتهت محاولة إعادة التعيين هذه. ابدأ من جديد. |

The other texts already exist. The code email adds: "If you didn't ask for this, don't share this code. Your password has not changed."

## 7. "Password changed" email

Google and Dropbox send one, Okta offers it as a setting, and OWASP recommends it. It helps most when somebody tricked the owner into sharing the code.

- **English:** "A new password was set for your Loopline account. If it was you, there is nothing to do. If not, secure your email account first, then reset your password."
- **Arabic:** «عُيّنت كلمة مرور جديدة لحسابك في Loopline. إذا كنت أنت، فلا داعي لفعل شيء. وإذا لم تكن أنت، فأمّن حساب إيميلك أولًا، ثم أعد تعيين كلمة المرور.»
- It is sent after the save. If it fails, the reset still succeeds and the failure is recorded. In the worst case the person waits about 9 seconds more.

## 8. Changing the password while signed in

A separate story for later: S1.8 and UC64, on the profile page.

- **Reuse:** the password rules and hashing, the password field, the wrong-password limits, the section 7 email, and the function that saves a password and closes sessions.
- **New:** asking for the current password.

## 9. Guide, tests, commits, reuse

**Guide:** new `password-reset.md` in both languages. `sign-in.md` gets the link, and a new reason under "Your session has ended".

**Tests**

- **Hidden accounts:** known and unknown emails give the same status, body, cookies and limits, also when the email fails. No stopwatch tests.
- **Codes and limits:** every error in section 1, and each limit.
- **After the reset:** the old password fails and the new one works, other browsers are signed out, other devices need a code, and other users are untouched.
- **Special cases:** an account without a password, a failed "password changed" email, a code sent twice, two resets at once, and a reset during a sign-in.
- **Secrets:** no password, code or token in the database or the log.
- **Pages:** both languages, all states, double click, refresh, keyboard.
- **Browser:** one full reset in Arabic and one in English.

**Commits**

1. **Docs:** this plan, the Arabic name, and S1.8 with UC64, each in its own commit.
2. **21a:** migration, code owner, email templates.
3. **21b:** service, routes, limits, "password changed" email. The owner reviews before the pages.
4. **22a:** pages, link, texts, guide.
5. **22b:** browser tests.
6. After the owner approves the feature: the Arabic learning note.

Commits 2–5 also update the docs they affect: UC04, UC05, UC07, constants, ERD, glossary, wireframes, a new decision, and code shown in `docs/learn/`.

**Reused:** tokens, codes, resend, email sending, IP limits, sessions, devices, the password rules, `CodePage`, `CodeForm` and `useOpenCode`. No new package.

**Docs that need «إعادة تعيين كلمة المرور»**

| File | Lines |
|---|---|
| `docs/01-backlog.md` | 75, 76, 478, 507 |
| `docs/decisions.md` | 87 (D81) |
| `docs/diagrams/use-case-descriptions.md` | 195 |
| `docs/diagrams/use-case.md` | 62, 116 |
| `docs/diagrams/use-case/01-accounts.puml` | 29, and its PNG |
| `docs/sprints/sprint-01.md` | 23, 95, 96 |

## 10. Unclear points (all recommendations approved)

| # | Problem | Decision |
|---|---|---|
| 1 | UC04 sends nothing to an unknown email, which reveals accounts | Send the "no account" email (section 2) |
| 2 | D81 and S9.3 list the only allowed emails | Add "no account" and "password changed" |
| 3 | The ERD, UC05 and the database say that a reset code belongs to a user | It belongs to the attempt |
| 4 | UC04 does not mention known devices | Forget them all |
| 5 | UC04 lists only `VALIDATION`, and misses some writes | Complete it from sections 1 and 3 |
| 6 | S1.5, D28 and the ERD say "changing" the password («تغيير»), which can also mean section 8 | Say «إعادة تعيين» in S1.5 and the ERD. The new S1.8 decision clarifies D28 |
| 7 | Signing out (UC07, D146) clears only the sign-up and sign-in attempt cookies | Clear the reset cookie too, because it shows an email |
| 8 | S1.5 is outside the sprint's 17 points | Count its 3 points in the velocity only if it is finished by 2/1 |
