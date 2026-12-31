# Tasks 23 and 24: inviting a person, on the server (S2.2, UC13)

> Status: approved by the owner on 2026-12-31, with two additions (sections 4 and 5)

One commit for each task. No pages, and no `notifications` table.

## 1. Task 23: the tables

`teams`, `team_members`, `permission_grants`, `invitations` and `activity_log`, with every column, check and index of the ERD.

Two migrations:

1. Generated from `schema.ts`.
2. Written by hand (`drizzle-kit generate --custom`), for what Drizzle cannot express: the partial `NULLS NOT DISTINCT` index of `permission_grants`, and the trigger that refuses `UPDATE` and `DELETE` on `activity_log`.

**Left out:** `activity_log.project_id`, until `projects` exists.

**Checked before the commit:** the SQL against the ERD; all migrations on an empty database, and on a copy of the current schema with rows in it.

## 2. Task 24: the invitation

`POST /api/invitations`, in `company-area.ts`, with `{ email, role, teamId?, message? }`. The answer is 201 with the invitation. It has no token, and does not say whether the email has an account.

**Order of the checks (G1):** session → membership → may this person invite at all → the shape of the body → inside the transaction, with locks: the permission again, then the table below.

| Case | Answer |
|---|---|
| Not a `ceo` and without an active `invite_members` grant | `FORBIDDEN`, before the body is validated |
| Not a `ceo`, and invites a `ceo` | `FORBIDDEN` |
| The team does not exist or belongs to another company | `NOT_FOUND` |
| Not a `ceo`, and not the Scrum Master of the team | `FORBIDDEN` |
| Archived team | `VALIDATION` on `teamId` |
| The email is already an active member | `ALREADY_MEMBER` (409) |
| A valid invitation is waiting | `INVITATION_PENDING` (409) |
| A limit was reached | `TOO_MANY_ATTEMPTS` (429) |

**Token:** 32 random bytes from `createToken()`. Only its hash is stored. The token itself is only in the email.

**One transaction:** the locks, the checks, `invitations`, `activity_log` and `emails` (`pending`). The email is sent after the commit (D137).

**When the email fails:** the invitation stays, and the answer is `EMAIL_FAILED` (503). The way to try again is "Resend" (task 26).

## 3. The emails

| | Has an account | No account |
|---|---|---|
| Language | The recipient's | The inviter's, plus the line in the other language |
| Introduction to Loopline | No | Yes |
| Button | View the invitation | Create an account and view the invitation |

- `EmailSender` gets two optional fields, `fromName` and `replyTo`. The address stays the one of `EMAIL_FROM`.
- One `escapeHtml` for names, company and message. Line breaks of the message become `<br>` after escaping. The layout escapes the subject in `<title>` too.
- Names and message are isolated, so an Arabic name does not disturb an English sentence.
- Sender name and subject: control characters, Unicode line separators and characters that change the direction are removed. Name and address go to Nodemailer apart.

## 4. The limits (addition 1)

In 24 hours: 30 invitations per person in all their companies, 100 per company, and 5 per invited address from all companies. Renewed and resent ones count too.

- Invitations never use up the limit of sign-up, new-device or password-reset codes, and those never use up the limit of invitations. Otherwise a stranger could block somebody's sign-in by inviting them many times. Tested in both directions.
- Two requests at the same time cannot pass a limit.

## 5. `APP_URL` (addition 2)

The address of the web app, for the links in emails. Required, and checked at the start: an `http` or `https` origin without a path. The `Host` header of a request is not safe for this, because it can be faked.

In Docker it follows `APP_PORT`, and `docker compose --profile app up` works on a fresh clone without `.env`.

## 6. Decisions (all recommendations approved)

| # | Question | Decision |
|---|---|---|
| 1 | What does renewing an expired invitation keep? | Nothing: role, team, message and inviter are the new ones. Otherwise an employee could renew an old `ceo` invitation and give out that role |
| 2 | The log action of a renewal | `invitation_sent`, with `renewed: true` in the details |
| 3 | The longest message | 1,000 characters, line breaks allowed |
| 4 | Limits | Section 4 |
| 5 | The address of the site | Section 5 |
| 6 | The address of the link | `/invitations#<token>`: a browser does not send the part after `#`, so it is in no server log. The page comes in task 28 |

## 7. Tests

- **Permission:** `ceo`; employee with a grant, without one, with a revoked one; Scrum Master with a grant (own team, another team) and without one.
- **Isolation:** `expectIsolated`, a team and a grant of another company, the same email in two companies.
- **Errors:** every row of the table in section 2, and emails in another letter case.
- **Data:** only the hash, 7 days, a failed log saves nothing, two requests at once make one invitation, a renewal.
- **Emails:** both kinds in both languages, with and without a message, HTML in every text of a user, line breaks in names, and a real one in Mailpit.
- **Broken on purpose at the end:** the role check, the team check, the company filter, the token hash, the escaping and the lock. A test has to fail each time.
