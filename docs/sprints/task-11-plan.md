# Task 11 plan: sign-up page, code page and guide section (approved 2026-12-30)

Done when both pages work in Arabic and English. Three commits, each needs the owner's approval before the next, except that **11a** and **11b** were approved together:

1. **11a:** colours, layout, shared fields, API client and the small server change (point 9, row 1). `feat: add the sign-in look, shared form fields and API client`
2. **11b:** the sign-up page. Until 11c, a successful sign-up opens "Page not found". `feat: add the sign-up page`
3. **11c:** the code page and the guide files.

The learning note comes after the owner approves the feature, in its own commit. Pictures and approved texts: [`../wireframes/sprint-01.md`](../wireframes/sprint-01.md).

## 1. Pages

| Address | Page | If it does not apply |
|---|---|---|
| `/sign-up` | Form | Already signed in (`GET /me`): go to the first page |
| `/sign-up/code` | Code | No open attempt (`NOT_FOUND`): go to `/sign-up` |

- **After the correct code:** `firstPageFor(user)` picks the page (decision 133). It returns `/` until task 20. The code page is replaced in the history, so Back does not return to it.
- **Refresh:** the code page always loads from `GET /sign-up`, so the email and countdown survive. The typed code is lost.
- **"Go back and change it":** the form keeps the name and email, never the password. They travel in the router's state.

## 2. Files (in `web/src/`)

| File | Step | Reused by sign-in |
|---|---|---|
| `components/auth-layout.tsx`, `logo.tsx`: top bar, loop background, card | 11a | yes |
| `components/ui/input.tsx`, `form-field.tsx`: label, hint, error | 11a | yes |
| `components/password-field.tsx`: Show/Hide | 11a | yes |
| `components/error-box.tsx`, `submit-button.tsx` | 11a | yes |
| `lib/api.ts`: sends requests, checks answers with Zod, throws `ApiError` | 11a | yes |
| `features/accounts/first-page.ts`, `use-current-user.ts` | 11b | yes |
| `features/accounts/sign-up-page.tsx` | 11b | no |
| `locales/{ar,en}/accounts.json` | 11b, 11c | yes |
| `features/accounts/code-form.tsx`, `use-countdown.ts` | 11c | yes, with another title and text |
| `features/accounts/sign-up-code-page.tsx` | 11c | no |

`index.css` gets the approved colours, so the home page changes colour too.

## 3. States

| State | What the user sees |
|---|---|
| Loading | Button says "Creating account…", "Checking…" or "Sending…"; a second click does nothing |
| Field errors | Under each field, as in the pictures; focus moves to the first one |
| `CODE_INVALID` | Error under the code; the digits stay |
| `CODE_EXPIRED` | "Send a new code" replaces Confirm; it counts down if 60 seconds have not passed |
| `EMAIL_FAILED` | Red box and "Try again", without a code field |
| Countdown | "Resend the code in 0:42", then "Resend the code" |
| `RESEND_TOO_SOON` | No error; the countdown restarts from the server's number |
| New code sent | Field is emptied and focused, with "We sent a new code." |
| No connection or `INTERNAL` | "Something went wrong. Try again." / «حدث خطأ. حاول مرة أخرى.» |

**`TOO_MANY_ATTEMPTS`** appears in the red box, and the form stays. Times are rounded up:

| Wait | English | Arabic |
|---|---|---|
| Up to 1 minute | Too many attempts. Try again in a minute. | محاولات كثيرة. حاول مرة أخرى بعد دقيقة. |
| 2 to 59 minutes | Too many attempts. Try again in 12 minutes. | محاولات كثيرة. حاول مرة أخرى بعد 12 دقيقة. |
| 1 hour | Too many attempts. Try again in an hour. | محاولات كثيرة. حاول مرة أخرى بعد ساعة. |
| Longer | Too many attempts. Try again in 5 hours. | محاولات كثيرة. حاول مرة أخرى بعد 5 ساعات. |

Arabic also gets its other plural forms (دقيقتين، 3 دقائق، ساعتين).

**Other texts missing from the pictures:**

| Case | English | Arabic |
|---|---|---|
| Short password | Use at least 8 characters. | استخدم 8 أحرف أو أرقام أو رموز على الأقل. |
| Long password | Use 128 characters or fewer. | استخدم 128 حرفًا أو رقمًا أو رمزًا على الأكثر. |
| Long name | Use 100 characters or fewer. | استخدم 100 حرف على الأكثر. |
| Incomplete code | Enter all 6 digits. | اكتب الأرقام الستة كلها. |
| Attempt ended | This sign-up has ended. Fill in the form again. | انتهت محاولة التسجيل هذه. املأ النموذج من جديد. |

## 4. Form and API calls

- The form uses the Zod rules from `shared/`. The server still checks everything, and only it knows the common passwords.
- Errors are stored as codes and translated on screen, so switching language also translates them.
- The password is removed from memory once the request is finished and the page closes (`gcTime: 0`).

| Package | Status |
|---|---|
| `react-hook-form` 7.94.0 | Already in `architecture.md` |
| `@hookform/resolvers` 7.1.0 | New, approved. Connects the form to our Zod rules |

**New concepts:**

- **Custom hook:** your own `use...` function that holds state logic, so components can share it.
- **`useQuery`:** reads data from the server and remembers it. The home page already uses it.
- **`useMutation`:** sends a change to the server and tells you if it is running or failed.
- **`useForm`:** keeps the field values and errors, so you don't need a `useState` for each field.
- **`useRef`:** holds a page element, here to move focus to it.
- **`useNavigate`:** opens another page from code.
- **Layout route:** a shared frame around several pages. `AppLayout` is already one.

## 5. Languages and accessibility

- Only logical CSS classes. Email and code are always typed left to right.
- Arabic digits (٤٨٢٩١٥) become 482915, and spaces are removed. Without this, the server refuses them.
- Enter submits, and Show/Hide is a real button that works from the keyboard.
- Errors use `aria-invalid` and `aria-describedby`. The red box and "We sent a new code" are read aloud; the countdown is not read every second.
- A waiting button uses `aria-disabled`, so keyboard focus is not lost.
- The code page starts with focus in the code field, which is linked to the text above it.

## 6. Guide

- **Now (11c):** `web/src/guide/ar/sign-up.md` and `en/sign-up.md`. They cover the steps, no email arriving, a code that stopped working, too many attempts, stopping halfway, and already having an account.
- **Later:** the guide page, roles, "first day" and menu link (S10.1), the "?" button (S10.2) and usage counts (S10.3). `react-markdown` waits for S10.1.
- So users cannot read the guide in the app yet.

## 7. Tests

- Main flow in both languages, including direction.
- Every state in section 3, and every error code has a text.
- Refresh, no open attempt, and already signed in.
- Countdown with a fake clock, double click, Arabic digits, keyboard order and focus.
- Both guide files exist and have matching sections.
- No other-company test, because there is no company data yet. The real browser test is task 12.

## 8. Before finishing 11b

- Compare the page with the pictures in both languages, on a wide screen and at phone width, and report every difference.
- Record the lasting choices as decision 142, and update the docs that change.
- If code shown in `docs/learn/` changes, update that file in the same commit.

## 9. Differences and unclear points (all recommendations approved)

| # | Problem | Decision |
|---|---|---|
| 1 | After `EMAIL_FAILED` and a refresh, `GET /sign-up` does not say the email failed, so the page would wrongly say "We sent a code" | Add `emailFailed` to that answer. No schema change; it is the same for registered emails |
| 2 | The picture has a "Sign in" link, but that page comes in task 14 | Leave the link out until task 14 |
| 3 | A code from a late email still works after `EMAIL_FAILED`, but the picture has no code field | Follow the picture; "Try again" sends a new code |
| 4 | The expired picture shows an active button; the text says it waits | Follow the text |
| 5 | Someone who changes language on the code page still gets emails and an account in the form's language | Accept for now; no API changes it yet |
| 6 | The red box and grey button colours are not in the colour table | Use lighter shades of `--destructive`, and `--secondary` for grey |
| 7 | Nothing on the home page links to `/sign-up` | Leave it; the final page order comes in task 20 |
