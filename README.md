# Loopline

**Agile project management for software teams — built around Scrum, with task ownership that
goes through the Scrum Master, and (on the roadmap) meetings that turn into task updates.**

> 🚧 Status: **planning and design done, Sprint 1 starting.** No application code yet.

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

## Repository structure

    CLAUDE.md    Working rules for Claude Code
    docs/        Planning, design and sprint records
    server/      Backend API (Node.js)       — from Sprint 1
    web/         Frontend (React)            — from Sprint 1
    shared/      Validation and shared types — from Sprint 1

## License

To be decided.
