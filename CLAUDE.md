# Loopline

Scrum project management for small software teams. Core feature: a developer requests a task, the Scrum Master approves. Graduation project; the owner is learning the stack, so understanding matters as much as working code.

Stack: TypeScript, Node.js 26, Express 5, PostgreSQL 18, Drizzle, React 19, Vite. Reasons and the full library list: `docs/architecture.md`.

## Where the truth lives

`docs/` is the source of truth. Read only what the task needs:

| You need | Read |
|---|---|
| What to build this sprint | `docs/sprints/` (latest file) |
| Exact behaviour of a feature | its `UCxx` section in `docs/diagrams/use-case-descriptions.md`, plus **Global rules** G1–G14 in that file |
| Acceptance criteria | the story in `docs/01-backlog.md` |
| Tables and columns | `docs/diagrams/erd.md` |
| Statuses and transitions | `docs/diagrams/state-machines.md` |
| Why something is the way it is | `docs/decisions.md` (D-numbers) |
| The right word for a concept | `docs/glossary.md` |

If two documents conflict, or a case is not covered: **stop and ask**. Do not guess, and do not work around a decision.

## How we work

1. **One task at a time.** Say your plan in a few lines first: files, approach, anything unclear. Wait for approval if it touches the schema, auth or permissions.
2. Implement that task only. No extra features, no unrelated refactoring.
3. Run the checks below. Show failures as they are.
4. **Explain, then stop.** In English, short and clear: what changed, why this way, and each new concept in simple words with where it appears in the code. Do not start the next task until the owner says so.
5. One branch per story (`s1.3-register-email`), one commit per task. A setup task without a story gets its own branch too (`run-with-docker`). **Never push, open a PR or merge until the owner says so.** The owner merges.
6. **Learning notes.** Every finished feature gets one Arabic explanation in `docs/learn/`, in the same style as `docs/learn/email.md`, without comparisons to other tools. It goes in its own commit, after the owner approves the feature. When code shown in one of these files changes, update that file in the same commit.

Talk to the owner in English, short and clear: plans, explanations and questions (D129). Code, comments, commits and PRs are in English. The docs in `docs/` stay in Arabic.

## Definition of Done

- Every acceptance criterion of the story is met.
- Tests cover the main flow, each error code in the use case, a user without permission, and a user from another company (wherever company data exists, from S2.1 on).
- UI text exists in both Arabic and English, and the screen works in both directions.
- The guide page for the feature is updated in both languages (D85).
- If the design changed, its file in `docs/` changed in the same commit.
- All checks pass.

## Code rules

- **Layers:** route (HTTP and input shape) → service (one function per use case: permission, preconditions, writes) → repository (queries). No SQL in routes, no HTTP in services.
- **Tenant isolation:** every repository function on a company-owned table takes `{ tenantId, ... }` as one object and filters by it: lint then refuses a `tenantId` that is not used. The value comes only from `currentMembership(req)`; the one exception is answering an invitation, where it comes from the invitation after the email check (D174). Routes of a company are added in `company-area.ts`, and each one gets an `expectIsolated` test. A row of another company is `NOT_FOUND`.
- **Transactions:** a use case's writes, log rows and notifications go in one transaction. Lock with `FOR UPDATE` before deciding on a row.
- **Logs:** never update or delete `change_log` or `activity_log`.
- **Names:** use the names in the ERD and glossary. Database `snake_case`, TypeScript `camelCase`. A new domain term goes in the glossary first.
- **Validation:** Zod schemas live in `shared/` and are used by both sides.
- **API documentation:** a new route is documented in the same commit, in the `*-docs.ts` file of its area, and so is a new error or field. Compare every error with the code and the use case. A field's description and example are in `shared/`, in `.meta()`, always last. `docs.test.ts` fails for a route without documentation, but cannot see an error that only a service throws (D156).
- **Errors:** services throw typed errors with the codes from the use case file. The client translates codes; the server never sends display text.
- **Text:** no hard-coded UI strings. Use i18n keys. Use logical CSS classes (`ms-`, `pe-`, `text-start`), never left or right.
- **Schema changes:** through a new Drizzle migration only. Never edit a migration that has been merged.
- **Dependencies:** ask before adding one that is not in `docs/architecture.md`.
- **Secrets:** in `.env`, never committed or logged. Keep `.env.example` current.
- **No secrets in text:** never put passwords, codes, tokens or `.env` values in error messages or log text. The logger hides fields by name; free text is not hidden. Always log errors under the key `err` (`logger.error({ err }, '...')`): only that key is cleaned of database values.
- **Library docs:** before using a library API, check its current documentation for the exact installed version: Context7 first if it is connected, then the official docs site. Do not rely on memory. Do not upgrade a pinned version without asking. Never put secrets in a documentation query. If the docs differ from `docs/architecture.md`, stop and ask.
- Strict TypeScript, no `any`. Comments explain why, not what.

## Structure

```
server/   Express API: src/modules/<area>/ with routes, service, repository, tests
web/      React app: src/features/<area>/, src/locales/{ar,en}/
shared/   Zod schemas, types, constants
e2e/      browser tests: the built app with a server and database of their own (D143)
docs/     planning and design
```

Areas follow the use case file: accounts, companies, teams, projects, backlog, sprints, requests, reports.

## Commands

Each command is added by the task that needs it (task 1 adds `check`). Update this section if a name changes.

```sh
docker compose up -d     # PostgreSQL and Mailpit
docker compose --profile app up -d --build  # the whole app in Docker, on http://127.0.0.1:8080, with a database of its own (D155). Stop: docker compose stop server web
npm run dev              # server and web. API documentation: http://localhost:5173/api/docs/
npm run db:generate      # write a migration from the changes in server/src/db/schema.ts
npm run db:migrate       # apply migrations
npm run check            # lint, types and tests; run before every commit. Needs PostgreSQL and Mailpit up
npm run email:test -- ar  # send a test email to Mailpit (ar or en)
npm run test:e2e         # browser tests (Playwright), not part of check. Needs PostgreSQL and Mailpit up. First time: npx playwright install --only-shell chromium
```
