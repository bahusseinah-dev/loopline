# Tasks 16 and 17 plan: name and specialties (approved 2026-12-30)

UC06, S1.7. Branch `s1.7-profile`. Task 16 is the table and the server, task 17 is the page and the guide. The owner reviews task 16 before task 17 starts.

No new package. The Arabic learning note comes after the owner approves the feature, in its own commit. Pictures: `05-profile*` and `06-account-menu` in [`../wireframes/sprint-01.md`](../wireframes/sprint-01.md).

## 1. Table and migration (16)

`user_specialties`, as in the ERD:

| Column | Rule |
|---|---|
| `user_id` | uuid, required, points to `users`. No cascade delete (D136) |
| `specialty` | text, required. A check allows only `frontend`, `backend`, `database`, `mobile` |

- The primary key is both columns together, so the same specialty cannot be saved twice. It also makes finding one user's rows fast, so no extra index is needed.
- One new migration, number `0006`. `users.profile_completed_at` already exists.

## 2. Routes (16)

| Route | What it does |
|---|---|
| `GET /api/profile` | Returns `{ user, specialties }` |
| `PUT /api/profile` | Takes `{ name, specialties }`, replaces both, and returns the same shape as GET |

`user` has the same shape as in `/api/auth/me`, so the top bar can show the new name at once. Only the session decides whose profile it is.

| Error | When |
|---|---|
| `FORBIDDEN` | The save comes from another site (existing check) |
| `UNAUTHENTICATED` | No valid session. Checked before the input (G1) |
| `USER_CHANGED` | The page was opened for another person (section 3) |
| `VALIDATION` | Name is empty, longer than 100 characters or not one line; unknown specialty; `specialties` is missing |
| `INTERNAL` | Something failed. Nothing is saved |

**Two saves at the same time:** each save is one transaction. It updates the `users` row first, and that locks it. Then it deletes the old specialties and inserts the new ones. The second save waits for the first, so the last one wins completely and the two never mix.

## 3. Another person signs in from another tab

All tabs of a browser share one session cookie. If Sara's form is open and Omar signs in from another tab, saving Sara's form would write her data to Omar's account. This is solved once, for every form.

- **Client (17):** while somebody is signed in, `apiRequest` sends the header `X-User-Id` on every request that changes data. The value is the person the form was opened for, not one that is read again when sending.
- **Server (16):** `requireUser` compares the header with the session. For a different person it answers `USER_CHANGED` (409), before the route runs, so nothing is saved.
- The session alone decides who the user is. The header is a check against mistakes, never proof of identity. A request without it is accepted.
- Sign-out, sign-in and sign-up do not need it. They do not use `requireUser`.
- **Page (17):** after `USER_CHANGED` it loads the current user again and shows that person's own profile, with a short message. The first person's data is neither shown nor saved.

## 4. "I don't code" and `profile_completed_at`

"I don't code" is not stored as a specialty. The page sends an empty list, and no rows remain (D134). Reading it back:

| `profile_completed_at` | Rows | Meaning |
|---|---|---|
| empty | none | Not saved yet: nothing is ticked |
| set | none | "I don't code" is ticked |
| set | one or more | Those specialties are ticked |

- The page refuses to send when nothing is chosen. The server refuses a missing list, but accepts an empty one, because that means "I don't code".
- `profile_completed_at` is set by the first successful save, in the same transaction. Later saves never change it.

## 5. The page: `/profile` (17)

**Choices**

- "Full-stack" is calculated and never stored. It is ticked when Frontend and Backend are both ticked. When only one of them is ticked, it shows the "partly selected" state of a checkbox.
- Clicking it selects both, or clears both when both are ticked. If only one is ticked, clicking it adds the other.
- "I don't code" clears all specialties, and any specialty clears "I don't code".
- The badge follows the current choices, so it appears as soon as both are ticked, before saving. The name next to it is the saved name.
- The browser's normal checkboxes, so the keyboard and screen readers work.

**Reaching it now**

- A new "Profile" item in the account menu. After sign-in the home page still opens.
- The first save shows "Continue" and then opens the page that `firstPageFor` picks, which is the home page today. Later saves show "Save", stay on the page and say "Saved.", which disappears as soon as the user changes something again.

**After S2.1 (task 20)**

- `firstPageFor` gets its real rules: no company → choice page; profile not saved → `/profile`; otherwise → welcome page.
- Task 20 must also check this when somebody opens `/` directly. `firstPageFor` runs only after sign-in, and a session lasts 30 days.
- The sidebar goes around the page. The form and its routes do not change.

## 6. Texts and guide (17)

| Where | English | Arabic |
|---|---|---|
| Menu item | Profile | الملف الشخصي |
| Title | Your profile | ملفك الشخصي |
| Intro | We use your specialties to show you tasks that fit. You can change them later. | نستخدم تخصصاتك لنعرض لك المهام المناسبة. يمكنك تعديلها لاحقًا. |
| Name | Name | الاسم |
| Group | Your specialties (one or more) | تخصصاتك (واحد أو أكثر) |
| Full-stack | Selects Frontend and Backend together | يحدد Frontend وBackend معًا |
| Frontend | What users see | ما يراه المستخدم |
| Backend | Server and business rules | الخادم وقواعد العمل |
| Database | Storing the data | تخزين البيانات |
| Mobile | Phone apps | تطبيقات الموبايل |
| I don't code / لا أبرمج | For example, a company manager or project lead | مثل مدير الشركة أو قائد المشروع |
| Nothing chosen | Choose at least one specialty, or "I don't code". | اختر تخصصًا واحدًا على الأقل، أو «لا أبرمج». |
| Buttons | Continue / Save | متابعة / حفظ |
| **New:** sending | Saving… | جارٍ الحفظ… |
| **New:** done | Saved. | تم الحفظ. |

The "New" rows are not in the pictures. The message after `USER_CHANGED` is also new, and its text is proposed with task 17. Name errors and the general error reuse existing texts.

**Guide:** a new `profile.md` in both languages: the steps, which specialty to choose, what Full-stack means, when to choose "I don't code", and how to change it later.

## 7. Tests

- **Database (16):** refuses an unknown specialty, a duplicate, an unknown user, and deleting a user who has specialties.
- **Server (16):** first and later saves, "I don't code", every error, another site, another user's data stays untouched, two saves at once, a failure in the middle saves nothing, and `X-User-Id` missing, right and wrong.
- **Page (17):** both languages, all checkbox rules with the partly selected state, the badge, nothing chosen, Continue and Save, "Saved." disappearing, double click, lost connection, the new name in the menu, and another person signing in from another tab.
- **Browser (17):** sign up, open Profile from the menu, choose Full-stack, save, reload, and it is still there.

## 8. Commits

1. `docs: add task 16 and 17 plan`
2. `feat: add the user specialties table` (16)
3. `feat: read and save the profile on the server` (16), with UC06 and decision 147
4. `feat: add the profile page` (17), with the texts, the menu item and `docs/learn/sign-out.md`, which says that the menu has one button
5. `test: add a browser test for the profile` (17), with the guide and the wireframes file

## 9. Unclear points

| # | Problem | Decision |
|---|---|---|
| 1 | The sprint file says a profile with no specialty and no "I don't code" is refused, but the server sees an empty list in both cases | UC06 and D134: the page checks this, and the server refuses only a missing list |
| 2 | The backlog shows this step after creating or joining a company, and companies do not exist yet | Menu only for now. That box stays open until task 20 |
| 3 | The backlog says the name comes from Google or GitHub, which are in the next sprint | Use the sign-up name. That box stays open until S1.1 and S1.2 |
| 4 | D145 says returning to the same page after sign-in waits for task 17 | Moved to task 20, because it must respect the company and profile steps (D147) |
| 5 | The error picture has no circle, name or badge row, but the others do | Always show the row |
| 6 | The docs do not say if the badge follows the current choices or the saved ones | Current choices, as in the sprint file |
| 7 | The docs do not say what happens if the same specialty is sent twice | Save it once, with no error |
| 8 | The docs do not say what happens after "Save" | Stay on the page and show "Saved." |
