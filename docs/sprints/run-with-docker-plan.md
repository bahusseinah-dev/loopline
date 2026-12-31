# Plan: run Loopline with one command (approved 2026-12-31)

Setup task, no story. Branch `run-with-docker`, made from `s1.8-change-password`. Anybody can run Loopline with only Docker and Git installed:

```sh
git clone https://github.com/bahusseinah-dev/loopline.git
cd loopline
docker compose --profile app up
```

## 1. Requirements

- Works on a fresh clone with no `.env`, on Windows, macOS and Linux.
- Starts PostgreSQL, Mailpit, the server and the web app. The migrations are applied before the server accepts requests.
- `VERIFICATION_CODE_SECRET` is generated on the first run and kept. It is never committed or printed.
- The owner's workflow does not change: `docker compose up -d` still starts only PostgreSQL and Mailpit. `npm run dev`, `npm run check` and `npm run test:e2e` work as before, and so does an existing `.env`.
- The two ways of running do not damage each other's data.
- Published ports stay on `127.0.0.1`.
- The API also works for a native mobile app over plain http on the same machine: no `Secure` cookies here, and the origin check stays as it is.
- After `git pull`, one command runs the new version.
- The README explains it to somebody who has never seen the project.

## 2. Approach

Two new services in `compose.yaml`, `server` and `web`, with `profiles: [app]`. Services without a profile always start, so nothing changes for `docker compose up -d`.

1. **`server`** waits for a healthy database. A start script creates the secret and the database if they are missing, applies the migrations, and then starts the API.
2. **`web`** waits for a healthy server. It serves the built app with `vite preview`, as the browser tests do, and passes `/api` on.
3. **One address:** `http://localhost:8080`, for the site and the API. The API has no port of its own.

- **Secret:** a random file in its own Docker volume, readable only by the server's user. Never in the image.
- **No `.env`:** the three required `POSTGRES_*` values get the defaults of `.env.example`. An existing `.env` still wins.
- **Cookies:** `NODE_ENV=development` keeps `Secure` off, with no code change.
- **Origin check:** unchanged. A native app sends no `Origin`, and such a request is accepted.
- **Limitation:** emulators on the same machine can connect, a real phone cannot.
- **New image:** `node:26.15.1-alpine`, for Intel and ARM. **New npm packages:** none.

## 3. Data

Both ways share the PostgreSQL container, but not a database: development uses `loopline`, the Docker app uses `loopline_app`. A migration of one can never touch the other.

Both can run at once, because the ports differ. What to know:

- **Cookies ignore ports.** With `localhost:5173` and `localhost:8080` in one browser, signing in to one signs you out of the other. Open the Docker app at `http://127.0.0.1:8080` to avoid it.
- **Ctrl+C stops PostgreSQL and Mailpit too**, also when they were already running. With a running `npm run dev`, use `-d`, and stop with `docker compose stop server web`.
- **The Mailpit inbox is shared.**
- **`down -v` deletes the development data too**, as before. The README warns about it, and gives a command that deletes only `loopline_app`.

## 4. Files

| File | Change |
|---|---|
| `compose.yaml` | Two services, defaults, one volume |
| `Dockerfile` | New: one image for both services, not run as root |
| `.dockerignore` | New: keeps `.env`, `.git` and `node_modules` out of the image |
| `.gitattributes` | New: LF line endings everywhere. Git on Windows can change them, and the list of common passwords would then silently stop matching |
| `server/src/docker-start.ts` | New: the start script, with tests |
| `web/vite.config.ts` | The API host becomes a setting; the default does not change |
| `.env.example` | `APP_PORT`, if 8080 is taken |
| `.github/workflows/ci.yml` | New job |
| `README.md`, `CLAUDE.md`, `docs/architecture.md`, `docs/decisions.md` | How to use it, and decision 155 |

## 5. Commands

| Need | Command |
|---|---|
| Start | `docker compose --profile app up` |
| New version | `git pull`, then `docker compose --profile app up --build` |
| Stop | Ctrl+C |
| Delete everything | `docker compose --profile app down -v` |

Without `--build`, Docker keeps running the old version.

## 6. Testing

- **On the owner's machine:** a fresh clone without `.env`, with another project name, other ports **and other volume names**. The volume name is fixed in `compose.yaml`, so a plain second clone would open the real data.
- **Checks:** sign-up through the page and with `curl`; the same secret and data after a restart; no secret in logs, image or output; a new migration after `--build`; a failed migration stops the server with a clear message; the limits per IP behind the web container; the three npm commands.
- **CI:** a job of its own runs the real command on a clean Linux machine, signs up, restarts and checks again.
- **Not covered:** Windows and macOS. Somebody should try each once.

## 7. Decided

| Question | Decision |
|---|---|
| Share the development database? | No, `loopline_app` |
| Web server | `vite preview`, for local use only. S12.1 chooses the real one |
| Port | 8080 |
| Branch | `run-with-docker`, from `s1.8-change-password`. `CLAUDE.md` is corrected |
