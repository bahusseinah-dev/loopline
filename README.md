# Loopline

**Agile project management for software teams — built around Scrum, with task ownership that
goes through the Scrum Master, and (on the roadmap) meetings that turn into task updates.**

> 🚧 Status: **early development.** The goal of Sprint 1 works: a new person can sign up, confirm
> their email and create a company, in Arabic or English.

**What works now**

- Sign up with an email and password, confirmed with a 6-digit code
- Sign in, with an emailed code on a new device, and sign out
- Reset a forgotten password with an emailed code
- Your profile: name and specialties
- Create a company and become its CEO. Its data is separate from every other company
- Every page in Arabic and English, from right to left and from left to right

**Not built yet:** changing the password while signed in, signing in with Google or GitHub,
inviting people to a company, and everything inside it: teams, projects, backlog, sprints, task
requests and reports.

## The idea

Most project-management tools are generic boards. Loopline is built around how Scrum teams
actually work:

- **Claim-and-approve task flow** — developers request the tasks that match their specialty
  (frontend, backend, …); the Scrum Master approves, so work is distributed deliberately.
- **Project-level roles** — the same person can lead one project and develop on another.
- **Reports from real history** — burndown and velocity built from a full change log,
  not snapshots.

## Roadmap

| Version | Focus |
|---|---|
| v1 — MVP | Companies, projects, backlog, sprints, Kanban, task requests, reports |
| v2 | AI meeting summaries that propose task updates (human-approved) |
| v3 | Client portal |
| v4 | GitHub integration |
| v5 | Public company & developer pages |

## Tech stack

TypeScript · Node.js · Express · PostgreSQL · Drizzle · React · Tailwind CSS

Reasons for each choice: [`docs/architecture.md`](docs/architecture.md).

## How this project is built

Developed in one-week Scrum sprints, with [Claude Code](https://claude.com/claude-code) as the
development team and me as Product Owner / Scrum Master. Every task is reviewed and explained
before the next one starts. All planning lives in [`docs/`](docs/) — vision, backlog,
diagrams, decisions and a record of every sprint.

## Run it locally

You need Node.js 26 and Docker with Compose.

```sh
npm install
cp .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Put the printed value after `VERIFICATION_CODE_SECRET=` in `.env`. Then:

```sh
docker compose up -d     # PostgreSQL and Mailpit
npm run db:migrate       # create the tables
npm run dev              # server and web
```

Open <http://localhost:5173/sign-up>. Emails are not really sent: read them in Mailpit at
<http://localhost:8025>.

**Tests**, with Docker running:

```sh
npm run check                                 # lint, format, types and tests
npx playwright install --only-shell chromium  # once, before the first browser tests
npm run test:e2e                              # the main journeys in a real browser
```

## Repository structure

    CLAUDE.md    Working rules for Claude Code
    docs/        Planning, design and sprint records
    server/      Backend API (Node.js)
    web/         Frontend (React)
    shared/      Validation and shared types
    e2e/         Browser tests (Playwright)

## License

To be decided.
