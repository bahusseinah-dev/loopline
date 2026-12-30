# Task 15 plan: sign-out (approved 2026-12-30)

UC07, S1.6. Done when only the session of this device is closed. Two commits on the branch `s1.6-sign-out`: **15a** the server, **15b** the menu, the other tabs and the guide. The branch starts from `s1.4-sign-in`, locally. S1.4 is merged first, later.

No new package and no schema change. The Arabic learning note comes after the owner approves the feature, in its own commit. Picture: `06-account-menu` in [`../wireframes/sprint-01.md`](../wireframes/sprint-01.md).

## 1. Server (15a)

`POST /api/auth/sign-out`, with no body. It answers `200 {}`, because `apiRequest` expects JSON.

- **Database:** set `revoked_at` on the session of this browser only. The row stays, and other devices stay signed in.
- **Cookies deleted:** `loopline_session`, and any unfinished `loopline_sign_up` or `loopline_sign_in`. Those two could show the email to the next person.
- **Cookie kept:** `loopline_device`, so the next sign-in needs no code.
- **Order:** the cookies are deleted only after the database has saved.
- **Another site** that calls this route gets `FORBIDDEN`, from the existing check.

## 2. When something goes wrong

| Case | What happens |
|---|---|
| Session already ended, or no cookie | The same success. The user wanted to be out, and is |
| No connection, or `INTERNAL` | The user stays on the page and sees an error. The app must not claim a sign-out: only the server can delete this cookie |
| The answer got lost on the way | Trying again gives success |
| Another request gets `UNAUTHENTICATED` during sign-out | No "session has ended" message |
| Double click | One request |

## 3. Button and texts (15b)

As in the picture: a circle with the first letter of the name, next to the language button. It opens a menu with the name, the email and "Sign out". It uses the dropdown of `radix-ui`, which is already installed.

| Where | English | Arabic |
|---|---|---|
| Circle, for screen readers | Account menu | قائمة الحساب |
| Button | Sign out | تسجيل الخروج |
| Sending | Signing out… | جارٍ تسجيل الخروج… |
| Error, at the top of the page | We could not sign you out. You may still be signed in. Try again. | تعذّر تسجيل الخروج. قد تكون ما زلت داخل الموقع. حاول مرة أخرى. |

Afterwards the user sees `/sign-in`, empty and without a message. It replaces the page in the history, and Back to a protected page leads to sign-in again.

## 4. Data and other tabs (15b)

- **This tab:** cancel "who am I?", forget all loaded data, and set the user to nobody. This reuses `session.ts`, without the "ended" mark.
- **Other tabs:** they are told at once through `BroadcastChannel`, which is built into browsers. They also go to sign-in without a message. The signal carries the user's id, so a tab that already belongs to somebody else ignores it.
- **If the signal is missed:** the tab notices when the user returns to it, and then shows "Your session has ended".

## 5. Guide, docs and tests

- **Guide (15b):** new `sign-out.md` in both languages: steps, shared computer, other devices, what the error means. `sign-in.md` mentions it under "Several people use this browser".
- **Docs:** UC07 and new decision 146 (15a); the wireframes file and the S1.6 box (15b).
- **Server tests (15a):** only this session closes; the device stays known; no, unknown, expired or already closed session; another site; a database failure keeps the cookie.
- **Page tests (15b):** both languages, keyboard, double click, each error, no message, no old data for the next person, other tabs.
- **Browser test (15b):** two tabs. Sign out in one, both leave, then sign in again without a code.

## 6. Unclear points

| # | Problem | Decision |
|---|---|---|
| 1 | Rule G1 says a request without a session gets `UNAUTHENTICATED` | Sign-out is an exception, written in UC07 |
| 2 | The picture shows "Profile", but that page comes in task 17 | Left out until then |
| 3 | UC07 does not mention other tabs | Use the signal. Otherwise private data stays visible in them on a shared computer |
| 4 | Back can reach an old sign-in or sign-up form that still has the typed email (never the password) | Accepted. The guide advises closing the window |
| 5 | S1.4 is not merged yet, and task 15 needs it | Changed by the owner: branch from `s1.4-sign-in` locally. No push and no merge now; S1.4 is merged first, later |
