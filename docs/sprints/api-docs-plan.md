# Plan: a page that documents the API (approved 2026-12-31)

Setup task, no story. Branch `api-docs`, made from `run-with-docker`. The page explains the whole API to developers who are new to the project and will build a native Flutter app on it.

## 1. Requirements

- Built from the Zod schemas in `shared/`. Fields are never written a second time.
- No route, service or schema changes its behaviour. Only descriptions and examples are added.
- The documentation of the routes lives in its own files, one per area.
- It covers every existing route, with the cookies and the headers `X-User-Id` and `X-Company-Id`.
- On in development and in the local Docker setup, off in a real deployment.
- "Try it out" works, also for routes that need a signed-in user, without weakening the origin check.
- Simple English. Each route says: what it does and when to call it; each field with its rules and an example; the successful answer with an example; every error, why it happens and what the app should do; and what to call next.
- A "Start here" section explains once: sessions and cookies for a Flutter app, the order of requests from sign-up to creating a company, the shape of an error, and the two headers.
- The behaviour comes from the code and the use cases, never from a guess.
- A test fails when a route has no documentation, description, example or explained errors. `CLAUDE.md` gets the rule: a new route is documented in the same commit.

## 2. Packages

`@asteasolutions/zod-to-openapi` 9.3.0, `swagger-ui-express` 5.0.1 and `@types/swagger-ui-express`. They accept our Zod 4.6.7 and Express 5.3.0. Two known problems:

1. **Install statistics:** `swagger-ui-dist` brings in `@scarf/scarf`, which reports install statistics to an outside company. `"scarfSettings": { "enabled": false }` in the root `package.json` turns it off, before the first install.
2. **Lost rules:** the generated page loses the email rules and writes the name pattern incorrectly. One helper corrects both, from our own schemas.

## 3. Files

```
shared/src/*.ts                       only .meta({ description, example }) on fields
server/src/docs/start-here.ts         the "Start here" text
server/src/docs/errors.ts             common errors: why, and what the app should do
server/src/docs/document.ts           builds the OpenAPI document
server/src/docs/docs-router.ts        /api/docs and /api/docs/openapi.json
server/src/docs/find-routes.ts        test helper
server/src/docs/docs.test.ts
server/src/modules/accounts/auth-docs.ts, profile-docs.ts
server/src/modules/companies/company-docs.ts
server/src/health-docs.ts
```

Also: `index.ts`, `app.ts`, `api.ts`, `CLAUDE.md`, `README.md`, `architecture.md` and `decisions.md`.

## 4. On or off

`index.ts` loads the page only when `NODE_ENV` is `development`, which is also the value in local Docker. In production it is never loaded, and the address answers `NOT_FOUND`. A test checks both.

## 5. "Try it out"

The page has the same address as the API, so the browser sends the cookies itself. `helmet` and the origin check stay as they are.

## 6. The test

It builds the real app, notes where each router is mounted, and reads the routes from Express. This uses Express internals, so it also fails when it finds no routes. It checks:

- Every route has a summary, a description, examples that pass their Zod schema, and explained errors.
- No documented route is missing from the code.
- Errors from shared checks are listed, such as `UNAUTHENTICATED` when a request without cookies gets it.

It cannot prove that every error inside a service is listed. Those are compared by hand with the code and the use cases.

## 7. Decisions on the open questions

- Field descriptions live in `shared/`, written once. The web app grows slightly.
- The app is a native Flutter app. The page documents native apps only, and "Start here" says what does not work.
- `/health` is included and marked "not for the app", because its 503 answer does not have our error shape.

## 8. Sample of the style: `POST /api/auth/sign-up`

> **Start a new account**
>
> Call this when a person sends the sign-up form. It emails them a 6-digit code. The account does not exist until the code is confirmed.
>
> | Field | Rules | Example |
> |---|---|---|
> | `name` | Required. 1 to 100 characters on one line. Spaces at both ends are removed. | `Sara Ali` |
> | `email` | Required. A valid address, up to 254 characters. | `sara@example.com` |
> | `password` | Required. 8 to 128 characters of any kind. Common passwords are refused. | `camel under the moon` |
> | `locale` | Required. `ar` or `en`: the language of the emails. | `en` |
>
> **200: the code was sent**
>
> ```json
> { "resendInSeconds": 60 }
> ```
>
> Show a countdown: a new code can be requested after this many seconds. The answer also sets the cookie `loopline_sign_up`, valid for 1 hour. Keep it, because the next requests need it.
>
> The answer is the same when the email already has an account. The email then tells its owner so, and contains no code. Do not tell the person that the email is free or taken.
>
> | Error | Why | What the app should do |
> |---|---|---|
> | `VALIDATION` 400 | A field broke a rule. `fields` names it, for example `{ "path": "password", "rule": "too_common" }`. Broken JSON has no `fields`. | Show a message next to each field. |
> | `VALIDATION` 413 | The body is over 100 KB. | Send only these four fields. |
> | `FORBIDDEN` 403 | The request came from another website. | A native app should not send an `Origin` header. |
> | `TOO_MANY_ATTEMPTS` 429 | Too many sign-ups from this network, or emails to this address. Nothing was sent. | Wait `retryAfterSeconds`, then allow another try. Do not retry automatically. |
> | `EMAIL_FAILED` 503 | The email could not be sent. The sign-up is saved and the cookie is set. | Open the code screen and offer "Send again". There is no wait. |
> | `INTERNAL` 500 | Something failed on the server. | Offer to try again. Show `requestId` for support. |
>
> **Next:** `POST /api/auth/sign-up/verify` with the code. If no email arrives, `POST /api/auth/sign-up/resend`.
