# Tasks 18 and 19 plan: companies, memberships and tenant isolation (approved 2026-12-30)

UC08, S2.1, on the server. Branch `s2.1-create-company`. Task 18 is the tables and the company of each request. Task 19 is creating a company. The owner reviews task 18 before task 19 starts. The pages are task 20.

No new package.

## 1. Tables and migration (18)

One new migration, `0007`, as in the ERD:

| Table | Columns and rules |
|---|---|
| `companies` | `id`, `name` (required), `created_at` |
| `memberships` | `id`, `tenant_id` → `companies`, `user_id` → `users`, `role` (check: `ceo` or `employee`), `started_at`, `ended_at` |
| `users` | new `last_company_id` → `companies`, may be empty |

- **One active membership:** a unique index on `(tenant_id, user_id)` where `ended_at` is empty. Someone who returns gets a new row (D116).
- An index on `user_id`, to find a person's companies.
- No cascade delete, as in D136.
- `last_company_id` is only a hint. The database checks that the company exists, not that the user is still a member. The server checks that every time.

The owner runs `npm run db:migrate` on the development database.

## 2. The current company of a request (18)

The page names the company in a header, `X-Company-Id`. The server checks it on every request.

- **Why not read `last_company_id`?** All tabs share it. Switching company in one tab would make a form in another tab save to the wrong company, the same problem as Sara and Omar (D147).
- **The check:** `requireMembership` runs after `requireUser`. It looks for this user's active membership in that company, and passes on the company id, membership id and role. A role change or an ended membership counts from the next request.
- **One place for all company routes:** both checks sit once around all of them, so a later feature cannot forget them.
- **Refusal:** a new code, `NOT_A_MEMBER` (403). The answer is the same for another company, an unknown company, an ended membership, and a missing or malformed header, so it does not reveal which companies exist.
- **First real route:** `GET /api/company` returns `{ id, name, role }` of the current company. The sidebar and the welcome page need it.

## 3. Making the tenant filter hard to forget (18)

No RLS (D122). Four simple layers:

| Layer | What it catches | When |
|---|---|---|
| A special type, `TenantId`, created only by the membership check and by creating a company | Passing a user id or text from the request as the company | Type check |
| Repository functions take `{ tenantId, ... }` as one object | Taking `tenantId` but not using it in the query | Lint |
| A test that reads all tables: each has a required `tenant_id`, or is on a short list of exceptions | A new table without the column | Tests |
| The isolation tests in section 5 | Anything the others miss | Tests |

Lint catches an unused `tenantId` only in the object form, so that form is a rule in `CLAUDE.md`.

**What remains:** a function that never asks for `tenantId` passes the first three layers. Only review and the isolation tests catch it. The few queries that must cross companies, such as "which companies am I in?", go in one separate file.

## 4. Creating a company (19)

`POST /api/companies` with `{ name }` returns 201 and `{ user, company }`. It needs a signed-in user but no current company.

One transaction:

1. Lock the user's row.
2. Check for a double click, then the limit.
3. Add the company.
4. Add the membership as `ceo`.
5. Set `last_company_id`.

If any step fails, nothing remains.

| Error | When |
|---|---|
| `FORBIDDEN` | The request comes from another site |
| `UNAUTHENTICATED` | No session |
| `USER_CHANGED` | The form was opened for another person |
| `VALIDATION` | The name is empty, over 100 characters, or not one line (same rule as a person's name) |
| `TOO_MANY_ATTEMPTS` | The limit below |
| `INTERNAL` | Something failed, and nothing is saved |

- **Double click:** the page sends once, as in the other forms. On the server, the same person sending the same name within one minute gets the company that was just created. This also covers an answer lost on the way.
- **Limit:** 10 new companies per person in 24 hours, counted under the same lock. Several companies per person stay allowed.
- **No activity log row:** UC08 has no "Logs" field, and S11.2 does not list this action.

## 5. Isolation tests (18 and 19)

A shared test world has two companies:

- **Nasaq:** Sara is CEO, Omar is an employee, and one person's membership has ended.
- **The other company:** Lina is CEO.

One helper, `expectIsolated`, takes a request and checks:

| Who | Expected |
|---|---|
| Visitor | `UNAUTHENTICATED` |
| Lina, naming Nasaq | `NOT_A_MEMBER` |
| The former member of Nasaq | `NOT_A_MEMBER` |
| Lina, in her own company, with the id of a Nasaq row | `NOT_FOUND` |

- After each refused request, it checks that no Nasaq row changed. It finds every table with `tenant_id` by itself, so future tables are included automatically.
- No real route takes a row id yet, so a small test-only route proves the last case.
- Other tests: every constraint, every error, a failure in the middle, two creations at once, the limit, and an ended membership.

## 6. What task 20 needs from the server (19)

- **`companyId` in the user's data:** every answer that returns the user also says which company to open, or `null`. It is `last_company_id` if that membership is active, otherwise the newest active one, otherwise `null`.
- **First page after sign-in:** `firstPageFor` can then decide without another request: no company → choice page; profile not saved → `/profile`; otherwise → welcome page.
- **Opening `/` directly:** `/api/auth/me` returns the same data, so task 20 puts the same function around the company pages.
- **Choice page:** `null` is enough. "I have an invitation" only shows an explanation in this sprint.
- **Welcome page and sidebar:** `GET /api/company`.
- **Left for task 20:** sending `X-Company-Id`, reacting to `NOT_A_MEMBER`, and returning to the same page after sign-in (D147).

**Open question for task 20 (answered in [`task-20-plan.md`](task-20-plan.md), section 4):** later, emails will link to pages, and a person can be in two companies. How will a link say which company it belongs to? The header `X-Company-Id` is sent by a page that is already open, and a link cannot carry it.

## 7. Commits

1. `docs: add task 18 and 19 plan`
2. `feat: add the companies and memberships tables` (18), with the table test
3. `feat: check the company of each request` (18), with `GET /api/company`, the test world, a new decision, the glossary and the global rules
4. `feat: create a company` (19), with UC08
5. `feat: tell the page which company to open` (19), with small changes to the web test data

Reused: `requireUser`, the name rule, `parseBody`, the error handler, the test clock, `meetAtLock` and `withCommits`.

## 8. Unclear points

| # | Unclear or contradictory | Decision |
|---|---|---|
| 1 | The docs do not say how a request names its company | The `X-Company-Id` header |
| 2 | G1 requires an active membership but names no error. `FORBIDDEN` and `NOT_FOUND` both partly fit | `NOT_A_MEMBER`: the page must react differently than to a missing task |
| 3 | UC08 has no maximum name length | 100 characters, one line |
| 4 | Nothing about a double click | Same name within one minute returns the same company |
| 5 | Nothing about a limit | 10 per person in 24 hours |
| 6 | S2.1 says all company data is isolated, but most tables do not exist yet | Tick it for the tables that exist. Each later story uses the helper |
| 7 | UC08 shows a pending invitation first, but invitations come in a later sprint | That part stays open until S2.2 and S2.3 |
| 8 | A person can create a second company, but cannot switch until S2.8 | Allowed. The newest one opens, and the page has no button for a second one yet |
| 9 | The ERD does not list S2.1 as a source of `memberships` | Added in commit 2 |
