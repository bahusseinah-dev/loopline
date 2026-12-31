import { COMPANY_ID_HEADER, USER_ID_HEADER } from '@loopline/shared';
import { CODE_MINUTES, CODE_TRIES, RESEND_SECONDS, SESSION_DAYS } from './errors.ts';

/** The first text of the page. Everything that is true for all routes is said here, once. */
export const START_HERE = `
Loopline is a tool for small software teams. This page explains every request of its API, for the developer of a native Flutter app. You do not need to know the project.

# Start here

## The address

Use the address of this page, and send and read JSON. Every request with a body needs the header \`Content-Type: application/json\`.

| Where the app runs | \`npm run dev\` | Docker |
|---|---|---|
| iOS simulator, or a desktop app | \`http://localhost:5173\` | \`http://localhost:8080\` |
| Android emulator | \`http://10.0.2.2:5173\` | \`http://10.0.2.2:8080\` |

On your computer no real email is sent. Every email, with its 6-digit code, appears at <http://localhost:8025>.

## From sign-up to the first company

Send these requests in this order. Each one is explained below.

| # | Request | What happens |
|---|---|---|
| 1 | \`POST /api/auth/sign-up\` | The app sends the name, email and password. A 6-digit code goes to the email. The answer sets the cookie \`loopline_sign_up\`. |
| 2 | \`POST /api/auth/sign-up/verify\` | The app sends the code. The account is created, and the person is signed in: the answer sets \`loopline_session\` and \`loopline_device\`. |
| 3 | \`POST /api/companies\` | \`user.companyId\` is \`null\`, so the person creates a company. The answer has its id. Somebody who was invited joins one instead: see "With an invitation" below. |
| 4 | \`PUT /api/profile\` | \`user.profileCompleted\` is \`false\`, so the person confirms their name and chooses their specialties. |
| 5 | \`GET /api/company\` | With the id of the company in \`${COMPANY_ID_HEADER}\`. This is the first request about a company. |

If no email arrives in step 2, call \`POST /api/auth/sign-up/resend\`.

**Each time the app opens**, call \`GET /api/auth/me\` and choose the screen from its answer, in this order:

| Answer | Screen |
|---|---|
| \`UNAUTHENTICATED\` | Sign in |
| \`companyId\` is \`null\` | The invitations of \`GET /api/received-invitations\`, and "Create a company" |
| \`profileCompleted\` is \`false\` | Profile |
| Anything else | The company of \`companyId\` |

## With an invitation

The email of an invitation has a link such as \`https://<address of the web app>/invitations#<token>\`. The part after \`#\` is secret: never log it, and send it only in a body.

| # | Request | What happens |
|---|---|---|
| 1 | \`POST /api/received-invitations/open\` | The app sends the token. Without a session the answer says which email was invited, and whether it has an account. |
| 2 | Sign up or sign in | With exactly this email. The app keeps the token until then. |
| 3 | \`POST /api/received-invitations/open\` | The same request again. Now the answer is the whole invitation, with its id. |
| 4 | \`POST /api/received-invitations/:id/accept\` | The person is in the company, and \`user.companyId\` is its id. |

Somebody who lost the link signs in and calls \`GET /api/received-invitations\` instead of 1 and 3.

## Sessions and cookies

There is no token in the JSON. The server knows a person by **cookies**: short texts that it sends in the header \`Set-Cookie\` of an answer. The app must **save them and send them back** with every request. A browser does this alone. **A Flutter app does not:** without the code below, step 2 already answers \`NOT_FOUND\`.

| Cookie | What it is for | How long |
|---|---|---|
| \`loopline_session\` | The person is signed in | ${SESSION_DAYS} days after signing in. Using the app does not make it longer |
| \`loopline_device\` | This device is known, so signing in needs no code by email | 1 year after the last sign-in |
| \`loopline_sign_up\` | A sign-up that waits for its code | 1 hour |
| \`loopline_sign_in\` | A sign-in that waits for its code | 1 hour |
| \`loopline_password_reset\` | A password reset that waits for its code | 1 hour |

With the packages \`dio\`, \`dio_cookie_manager\`, \`cookie_jar\` and \`path_provider\`, the app does it once, for all requests:

\`\`\`dart
final folder = await getApplicationSupportDirectory();
final cookies = PersistCookieJar(storage: FileStorage('\${folder.path}/cookies/'));

final dio = Dio(BaseOptions(baseUrl: 'http://10.0.2.2:8080'));
dio.interceptors.add(CookieManager(cookies));
\`\`\`

- **Use one \`Dio\` for the whole app.** Another one without the \`CookieManager\` is not signed in.
- **Save them in a file**, as \`PersistCookieJar\` does. A plain \`CookieJar\` forgets them when the app closes.
- **Never read, change or log a cookie.** Whoever has \`loopline_session\` is signed in as that person.
- **Do not delete them when signing out.** Call \`POST /api/auth/sign-out\`: it removes the right ones and keeps \`loopline_device\`.
- In a real deployment the cookies are \`Secure\`: they are sent over \`https\` only.

## The two headers

| Header | When | Value |
|---|---|---|
| \`${COMPANY_ID_HEADER}\` | Required for every request about a company, such as \`GET /api/company\` | \`user.companyId\`, or \`company.id\` after creating one. Example: \`0197a3c9-e210-7d8b-8a4f-6b1c2d3e4f50\` |
| \`${USER_ID_HEADER}\` | Optional, for a signed-in person. Send it with every request that changes data | The \`user.id\` that the screen was opened for. Example: \`0197a3c2-5b7e-7c41-9d02-3f6a8e1b4c55\` |

\`${USER_ID_HEADER}\` protects against one mistake: a form is open, somebody else signs in, and the form is saved on the wrong account. The server then answers \`USER_CHANGED\` and saves nothing. The header does not sign anybody in.

## Errors

Every error has the same shape:

\`\`\`json
{
  "error": {
    "code": "VALIDATION",
    "requestId": "7b0c3f0e-4a55-4f3f-9a59-0c1c7c1f2a11",
    "fields": [{ "path": "password", "rule": "too_small" }]
  }
}
\`\`\`

- **Decide by \`code\`, not by the status.** Different errors can have the same status.
- **The server never sends text for the person.** The app writes the message for each code, in its own language.
- \`fields\` comes only with \`VALIDATION\`, \`retryAfterSeconds\` only with \`RESEND_TOO_SOON\` and \`TOO_MANY_ATTEMPTS\`, and \`invitedEmail\` and \`company\` only with two errors of an invitation.
- An address that does not exist answers \`NOT_FOUND\`.
- An answer without this shape, or no answer, means that something between the app and the server failed. Handle it like \`INTERNAL\`.

The \`rule\` of a field is one of these:

| Rule | Meaning |
|---|---|
| \`invalid_type\` | The field is missing or has the wrong type |
| \`too_small\` | Too short or empty |
| \`too_big\` | Too long |
| \`invalid_format\` | Not an email, not a 6-digit code, or a name with a line break |
| \`invalid_value\` | Not one of the allowed values |
| \`too_common\` | A password that many people use |
| \`same_as_current\` | The new password is the current one |
| \`archived\` | A team that is archived |

Every field is \`invalid_type\` when the header \`Content-Type: application/json\` is missing. A body that is not in UTF-8, or is compressed in a way that the server does not know, is \`VALIDATION\` with the status 415. \`dio\` sends both correctly.

The server checks a request in this order and answers with the first problem: another website, broken JSON, signed in, the company, the limits, the fields. A request that explains another order says so.

## The emailed code

- It has 6 digits, works for ${CODE_MINUTES} minutes, and is dead after ${CODE_TRIES} wrong tries.
- A new one can be requested after ${RESEND_SECONDS} seconds. Then the old one does not work any more.
- It works only together with the cookie of the request that sent it. Another device cannot use it.

## What does not work

- **Flutter for the web, and an app that shows web pages (a WebView).** A browser marks the requests of another website, and the server refuses each one that changes data with \`FORBIDDEN\`. This stops other websites from acting for a signed-in person.
- **A real phone** with the app on your computer. Loopline answers only this computer. Use an emulator or a simulator.
- **A token in the header \`Authorization\`.** The server does not read it.

## Try it out

Open a request below and press **Execute**. The browser saves and sends the cookies itself, so do the steps in order: sign up with any email, read the code at <http://localhost:8025>, and send it with \`verify\`. This page and the web app at the same address share the cookies, so you are signed in, or out, in both.
`.trim();
