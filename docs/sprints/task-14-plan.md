# Task 14 plan: sign-in page, new-device code page and guide section (approved 2026-12-30)

UC03, S1.4. Done when both pages work in Arabic and English. Three commits on the branch `s1.4-sign-in`: **14a** and **14b** were approved together; **14c** needs the owner's approval after 14b.

1. **14a:** make the code page parts shared; no change for the user.
2. **14b:** both pages, links, guide and the first browser test.
3. **14c:** session end, protected home page and the second browser test.

The Arabic learning note comes after the owner approves the feature, in its own commit. Pictures: [`../wireframes/sprint-01.md`](../wireframes/sprint-01.md).

## 1. Pages

| Address | Page | If it does not apply |
|---|---|---|
| `/sign-in` | Email and password | Already signed in: `firstPageFor(user)` |
| `/sign-in/code` | Code for a new device | No open attempt: back to `/sign-in` with a message |

After a known device signs in, or after the correct code, `firstPageFor(user)` picks the page (decision 133). It still returns `/` until tasks 17 and 20. The page is replaced in the history, so Back does not return to it.

## 2. Reused and new

- **Reused as is:** the layout, fields, password field, error box, buttons, `CodeForm`, countdown, `apiRequest`, `errorText`, `useCurrentUser`.
- **Made shared (14a):** `use-sign-up-code.ts`, the body of `sign-up-code-page.tsx`, and `sign-up-state.ts`. Both code pages then differ only in API address, texts and bottom link.
- **New:** `sign-in-page.tsx`, `use-sign-in.ts`, `sign-in-code-page.tsx` (14b), `require-user.tsx` (14c).
- No new package, and no API or schema change.

## 3. States

| State | What the user sees |
|---|---|
| Sending | "Signing in…"; a second click does nothing |
| `INVALID_CREDENTIALS` | Red box above the fields; both values stay |
| `TOO_MANY_ATTEMPTS` | Red box with the waiting time (text exists) |
| No connection or `INTERNAL` | General error (text exists) |
| `code_required` or `EMAIL_FAILED` | Opens the code page; after a failed email it shows "Try again" |
| Code page | Same states as sign-up: wrong, expired, resend, countdown, refresh |

**Texts from the pictures:** "Email or password is incorrect" / «الإيميل أو كلمة المرور غير صحيحة», "Confirm this new device" / «تأكيد الجهاز الجديد», "Back to sign in" / «العودة إلى تسجيل الدخول».

**Missing texts:**

| Case | English | Arabic |
|---|---|---|
| Sending | Signing in… | جارٍ تسجيل الدخول… |
| Empty password | Enter your password. | اكتب كلمة المرور. |
| Attempt ended | This sign-in has ended. Sign in again. | انتهت محاولة الدخول هذه. سجّل الدخول من جديد. |
| Session ended | Your session has ended. Sign in again. | انتهت جلستك. سجّل الدخول من جديد. |
| Code page, email failed | We need to confirm this device with a 6-digit code sent to {email}. | نحتاج إلى تأكيد هذا الجهاز برمز من 6 أرقام نرسله إلى {email}. |

## 4. Links

- **Sign-in page:** "New to Loopline? Create an account" / «ليس لديك حساب؟ إنشاء حساب».
- **Sign-up page:** "Already have an account? Sign in" / «لديك حساب؟ تسجيل الدخول».
- The typed email moves with the link; the password never does.
- Google, GitHub and "Forgot your password?" are not shown.

## 5. When a session ends (14c)

- `RequireUser` wraps pages that need sign-in. A visitor goes to `/sign-in` without a message.
- If any request answers `UNAUTHENTICATED`, the app forgets the user and all loaded data, then opens `/sign-in` with "Your session has ended". A wrong password is also HTTP 401, so the app checks the code, not the number.
- A lost connection does not sign anybody out.
- Returning to the exact page waits until there is more than one protected page (task 17).

**Added by the owner:**

- A visitor who was never signed in must not see "Your session has ended". Only somebody who was signed in on this page sees it.
- If several requests answer `UNAUTHENTICATED` at the same moment, there is one redirect and one message. The message is gone after a refresh.
- When another person signs in on the same browser, no loaded data of the previous person may appear, not even for a moment.
- If the current user cannot be loaded because the connection is lost, `RequireUser` shows the general error with "Try again". It does not redirect.

## 6. Guide and tests

- **Guide (14b):** new `sign-in.md` in both languages: steps, new device, no email, wrong password, too many attempts, shared browser. `sign-up.md` gets the new link.
- **Unit tests:** both languages, every state above, double click, password forgotten, refresh, ended attempt, already signed in, links, keyboard order, and session end (14c), including each point added by the owner.
- **Browser tests, 2 new:**
  1. Arabic (14b): a new browser needs the code, then signs in again without one.
  2. English (14c): a wrong password, then the correct one; then the session cookie is removed and the app returns to sign-in.
- **Docs in the same commits:** decision 145, the wireframes file, and code shown in `docs/learn/sign-up-pages.md`.

## 7. Unclear points (all recommendations approved)

| # | Problem | Decision |
|---|---|---|
| 1 | No page needs sign-in yet, so session end cannot be seen | Protect `/` in 14c. Visitors then land on `/sign-in`, but no longer see the public home page |
| 2 | The picture says "This is your first sign-in on this device". That is false after clearing cookies, after a year, or for the person pushed out by a sixth | "We don't recognize this device." / «لم نتعرّف على هذا الجهاز.» The rest stays |
| 3 | The picture puts the red box above the fields; sign-up has it below | Follow the picture on sign-in; leave sign-up alone |
| 4 | Signing in again within 60 seconds sends no new email, but the page says "We sent a code" | Keep it: the last code still works, and the countdown is correct |
| 5 | The code email uses the account's language, not the page's | Accept for now, as in task 11 |
