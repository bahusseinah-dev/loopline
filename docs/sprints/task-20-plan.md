# Task 20 plan: the pages of S2.1 (approved 2026-12-30)

UC08, S2.1, in the web app. Branch `s2.1-create-company`. The server side is done (tasks 18 and 19, [`task-18-19-plan.md`](task-18-19-plan.md), decisions 148 and 149). Pictures: `03-choice*`, `04-create-company*`, `05-profile*` and `06-*` in [`../wireframes/sprint-01.md`](../wireframes/sprint-01.md).

No new package, and no change on the server. The owner reviews commits 2–4 before commit 5 starts.

What the server already gives:

- Every answer with the user has `companyId`: the last company they used if they are still a member, otherwise their newest active one, otherwise `null`.
- `POST /api/companies` with `{ name }` returns 201 and `{ user, company }`. It needs no `X-Company-Id`.
- `GET /api/company` with `X-Company-Id` returns `{ id, name, role }`, or `NOT_A_MEMBER` (403).

## 1. Pages and addresses

| Address | Page | Frame | When it does not apply |
|---|---|---|---|
| `/` | None, only forwards | – | Always goes to `firstPageFor` |
| `/start` | Choice | Top bar | Has a company → `/` |
| `/companies/new` | Create a company | Top bar | Always applies |
| `/profile` | Name and specialties, first time | Top bar | Has a company and a saved profile → the company's profile page |
| `/companies/:companyId` | Welcome | Sidebar | Profile not saved → `/profile`. Not a member → section 3 |
| `/companies/:companyId/profile` | The same profile form | Sidebar | Same as above |

- A visitor goes to `/sign-in` from all of them.
- `/companies/new` stays open to people who have a company, because the server allows several. No link leads there until S2.8. It also lets the page show its message after `USER_CHANGED`, when the other person already has a company.
- After creating, the form's place in the history is replaced, so the Back button does not open it again.
- The old home page with "Server status" is deleted. `/health` stays on the server.

## 2. `firstPageFor`

The first rule that fits wins:

1. No company → `/start`
2. Profile not saved → `/profile`
3. A page to return to → that page (commit 5)
4. Otherwise → `/companies/<companyId>`

- **Opening `/` directly** uses the same function, so a 30-day session follows the same rules.
- **Returning after sign-in (commit 5):** `RequireUser` passes the address in the router's state, next to the email that the forms already pass (`form-state.ts`), so it also survives the code page and a refresh. It is never in the URL, so nobody can make a link that redirects elsewhere. Only addresses inside the app are accepted: they start with one `/`, and are not a sign-in or sign-up page.
- **Another person signs in (commit 5):** when a session ended, the id of its user is kept with the address, and the address is used only for that person. Omar does not land on Sara's page.
- **Signing out** still opens an empty sign-in page (D146).
- If a step is missing, the page to return to is dropped: a new user has nothing to return to.

## 3. The company of a page

- **Remembering it:** the company is in the address. A refresh, the Back button and two tabs with two companies all work without extra storage.
- **Sending it:** `apiRequest` gets a required `companyId` for every path except a short list: `/api/auth/*`, `/api/profile` and `/api/companies`. Forgetting it is a type error, also for future routes. If it still happens, the server refuses with `NOT_A_MEMBER`.
- **Loaded data** is stored under its company's id, and the page is rebuilt when the company in the address changes.
- **After `NOT_A_MEMBER`, from any request:** noticed in one place, like the end of a session. The app forgets that company's data and shows "You are not a member of this company", with a button to `/`. There, the server's `companyId` opens another company or the choice page. It must be asked again first, because the remembered one can be old.
- **No automatic jump:** otherwise someone could follow a link to one company and land in another without noticing. It also makes redirect loops impossible.
- **A lost connection** shows the error and "Try again", and removes nobody.

## 4. Why the address contains the company

This answers the open question of [`task-18-19-plan.md`](task-18-19-plan.md), section 6. The address contains the company's **id**.

| Product | Address |
|---|---|
| Slack | [`app.slack.com/client/<workspace id>/<channel id>`](https://slack.com/help/articles/221769328) |
| Linear | [`linear.app/<workspace name>`](https://linear.app/docs/conceptual-model) |
| Asana | Old links had no workspace. It [added the workspace id later](https://forum.asana.com/t/upcoming-new-v1-asana-url-format-in-the-browser/1011489), and that [broke GitLab's integration](https://gitlab.com/gitlab-org/gitlab/-/issues/523692) |

- Asana shows the cost of adding it later: emails that were sent keep the old links forever.
- **Id, not name:** names can repeat and change, and a short name would need a new column and rules. It can be added later, and links with ids can keep working.
- The address only says which company is meant. The server still checks the membership each time, so decision 148 stays: the page sends the id in `X-Company-Id`.
- **We lose:** long addresses.

## 5. Sidebar

- 240px wide and navy: light logo, company name, "Home" and "Profile". The current page is blue and has `aria-current`.
- **Both directions:** it is first in the row, so it sits on the right in Arabic by itself. Only logical classes.
- **Logo:** opens the current company, not `/`, which could open another one.
- **Phone, under 768px (no picture exists):** a menu button in the top bar opens the same sidebar over the page. It closes with Escape, a click outside, or choosing a link. It uses Radix Dialog, which is already installed (`radix-ui`).
- A long company name wraps and never widens the sidebar.

## 6. "I have an invitation"

A button that opens the explanation in place, as in the picture, with the account's email. It sends nothing. The real invitation comes with S2.2 and S2.3.

## 7. Welcome text

The role comes from `GET /api/company`:

- `ceo`: "Your company is ready, and you are its CEO."
- `employee`: "You are a member of this company."

## 8. Texts, guide and tests

Texts in the pictures are copied as they are. These are new:

| Where | English | Arabic |
|---|---|---|
| Sending | Creating company… | جارٍ إنشاء الشركة… |
| Name too long | Use 100 characters or fewer. | استخدم 100 حرف على الأكثر. |
| Employee | You are a member of this company. | أنت عضو في هذه الشركة. |
| Not a member, title | You are not a member of this company | لست عضوًا في هذه الشركة |
| Not a member, text | Your membership may have ended, or the link is not correct. | ربما انتهت عضويتك، أو أن الرابط غير صحيح. |
| Not a member, button | Go to my home page | الانتقال إلى صفحتي الرئيسية |
| Another person signed in | Another person signed in on this browser, so the company was not created. You are now signed in as Omar. | دخل شخص آخر من هذا المتصفح، فلم تُنشأ الشركة. الحساب المفتوح الآن هو حساب عمر. |
| Phone button | Open menu / Close menu | فتح القائمة / إغلاق القائمة |

- **Guide:** a new `company.md` in both languages, and `profile.md` mentions the sidebar.
- **Page tests:**
  - every rule in sections 1 and 2, and returning after sign-in, also as another person
  - the header, `NOT_A_MEMBER` and a lost connection
  - double click, each form error, both roles, the phone menu, both languages
  - two companies in two tabs: never data of the wrong one
- **Browser test of the sprint goal, in Arabic and English:** sign up → code → choice → create company → profile → welcome → reload → sign out → sign in → welcome again.
- **Existing browser tests:** new addresses, in the commit that changes them. `e2e/sign-in.spec.ts` failed once under load: it clears the cookie while a `GET /api/auth/me` still runs, so the event after it sends no new request. It must wait for that answer first.

## 9. Commits

1. `docs: add task 20 plan`
2. `feat: name the company in every request about one` (`apiRequest`, decision 150)
3. `feat: add the choice and create company pages`
4. `feat: add the sidebar and the welcome page`, with the real `firstPageFor`, so no commit sends people to a missing page
5. `feat: return to the same page after sign-in`
6. `test: add a browser test for the sprint goal`, with the guide, wireframe notes and backlog

The fix of the old browser test is its own small commit. Each commit also updates the learning notes in `docs/learn/` that show changed code. The new Arabic note comes after the owner approves the feature, in its own commit. `npm run check` runs before every commit, and `npm run test:e2e` before the last one.

**Reused:** `RequireUser`, `TopBar`, `AccountMenu`, `FormField`, `SubmitButton`, `ErrorBox`, the whole profile form, the `USER_CHANGED` handling and the shared company schemas.

## 10. Unclear points

| # | Unclear | Decision |
|---|---|---|
| 1 | Company in the address | Yes, by id (section 4) |
| 2 | One profile form with two addresses | Yes. The pictures show two frames, and with only `/profile` a second tab could show the wrong company in the sidebar |
| 3 | A new user opens "Profile" from the menu before choosing a company | Allowed. "Continue" then leads to the choice page |
| 4 | No picture for phone width | The menu button in section 5 |
| 5 | UC10 opens another company when a membership has ended | The message first, then one click |
| 6 | Opening a company by a link: does it become the last one used? | Not yet. That is S2.8 |
| 7 | The Arabic invitation text says it comes from the company's manager, but decision 40 lets some employees invite too | Keep the approved text now, and correct it with S2.2 |
