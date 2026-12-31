# Loopline

**Agile project management for software teams — built around Scrum, with task ownership that
goes through the Scrum Master, and (on the roadmap) meetings that turn into task updates.**

> 🚧 Status: **early development.** The goal of Sprint 1 works: a new person can sign up, confirm
> their email and create a company, in Arabic or English.

**What works now**

- Sign up with an email and password, confirmed with a 6-digit code
- Sign in, with an emailed code on a new device, and sign out
- Reset a forgotten password with an emailed code, or change it while signed in
- Your profile: name and specialties
- Create a company and become its CEO. Its data is separate from every other company
- Every page in Arabic and English, from right to left and from left to right

**Not built yet:** signing in with Google or GitHub, inviting people to a company, and everything
inside it: teams, projects, backlog, sprints, task requests and reports.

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

## Try it on your computer

You do not need to know the project or install Node.js. Everything runs inside Docker, on Windows,
macOS and Linux.

**1. Install two programs**

- [Git](https://git-scm.com/downloads)
- [Docker Desktop](https://docs.docker.com/get-started/get-docker/). On Linux,
  [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin is enough

Start Docker Desktop and wait until it says that it is running.

**2. Start Loopline.** Open a terminal (on Windows: PowerShell) and run:

```sh
git clone https://github.com/bahusseinah-dev/loopline.git
cd loopline
docker compose --profile app up
```

The first time takes several minutes, because Docker downloads and builds everything. It is ready
when you see a line with `Local:   http://localhost:8080/`. Leave this terminal open.

**3. Open it**

| Address | What it is |
|---|---|
| <http://localhost:8080/sign-up> | Loopline. Create an account with any email address, also an invented one |
| <http://localhost:8080/api/docs/> | The documentation of the API, for building an app on it. Its "Start here" explains the first steps, and you can try every request |
| <http://localhost:8025> | Your emails. Loopline sends nothing to the internet: every email, with its 6-digit code, appears here |

**Later**

| You want to | Do this in the `loopline` folder |
|---|---|
| Stop | Press Ctrl+C in the terminal. Your accounts are kept, the emails are not |
| Start again | `docker compose --profile app up` |
| Get the newest version | `git pull`, then `docker compose --profile app up --build` |
| Delete all the data | `docker compose --profile app down -v`. **This also deletes the development data** of the next section, if you have any |

**If something does not work**

- *Cannot connect to the Docker daemon:* Docker is not running. Start Docker Desktop. On Linux you
  may need `sudo` before `docker`.
- *Port is already allocated*, or *address already in use:* another program uses that port. Create a
  file named `.env` in the `loopline` folder with another number, and start again: `APP_PORT=8081`
  for the app, `DB_PORT=5434` for the database, `MAILPIT_UI_PORT=8026` or `SMTP_PORT=1026` for the
  emails.
- *Too many attempts:* the limits count everybody on this computer together. Run
  `docker compose restart server` to start counting again.

**A mobile app** on the same computer uses the same address: `http://localhost:8080/api` in the iOS
simulator, and `http://10.0.2.2:8080/api` in the Android emulator. A real phone cannot connect,
because Loopline only answers this computer.

## Develop it

You need Node.js 26 and Docker with Compose.

```sh
npm install
cp .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Put the printed value after `VERIFICATION_CODE_SECRET=` in `.env`. `APP_URL` there is the address that
links in emails open: change it only if you use another port. Then:

```sh
docker compose up -d     # PostgreSQL and Mailpit
npm run db:migrate       # create the tables
npm run dev              # server and web
```

Open <http://localhost:5173/sign-up>, and read the emails at <http://localhost:8025>. The
documentation of the API is at <http://localhost:5173/api/docs/>. It does not exist in a real
deployment.

**Both ways at once.** The whole app in Docker has a database of its own, `loopline_app`, so it never
touches your development data. While `npm run dev` runs:

```sh
docker compose --profile app up -d --build    # -d: Ctrl+C would stop PostgreSQL and Mailpit too
docker compose stop server web                # stops only the app
docker compose exec db sh -c 'dropdb -U "$POSTGRES_USER" --force loopline_app'   # deletes only its data
```

Open it at <http://127.0.0.1:8080>, not `localhost`: a browser shares cookies between all ports of
one name, so signing in to one would sign you out of the other.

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
