# Tasks 25 and 26: answering and managing invitations, on the server (S2.3 and S2.4, UC09 and UC14)

> Status: approved by the owner on 2027-01-01, with two changes: question 4 (invitations with the role `ceo`) and question 12 (the order of the tasks)

One commit for each task. No pages, no `notifications` table, and no migration.

## 1. Task 25: read and answer an invitation

`/api/invitations` is only for members of the company, and an invited person is not one yet. So these routes have their own address, outside `company-area.ts`:

| Route | Who | Does |
|---|---|---|
| `POST /api/received-invitations/open` with `{ token }` | anyone | Reads the invitation from the link |
| `GET /api/received-invitations` | signed in | The valid invitations for my email, for the choice page (D34) |
| `POST /api/received-invitations/:id/accept` | signed in | Accepts |
| `POST /api/received-invitations/:id/decline` | signed in | Declines |

- **Token:** a browser does not send the part after `#`. The page reads it and sends it in the body, which is never logged. That is the only reason why `open` is a `POST`: it changes nothing.
- **Accept by id:** the choice page has no token, because only its hash is stored. The proof is the session with the invited, verified email. An id for another email is `NOT_FOUND`.
- **`open` without a session** answers with the company name, the invited email, and whether it has an account (D164). Not the inviter, message, role or team.
- **`open` with the invited email** answers with the id, company, inviter's name, message, role, team and expiry.
- **Limit against guessing:** 30 `NOT_FOUND` answers of `open` per IP and hour. Links that are known do not count.
- **Email check:** `users.email_verified_at` is set, and the email is the invited one in any letter case. Checked again inside the transaction.

**One transaction, accept:** the locks and checks, `invitations` (`accepted`, `responded_at`), a new membership with the invited role, `team_members` as `developer` if there is an active team, `users.last_company_id`, and the log rows `invitation_accepted` and, with a team, `team_member_added`. The answer is the user and the company, as when creating a company.

**One transaction, decline:** `invitations` (`declined`, `responded_at`) and `invitation_declined`.

If a log row fails, nothing is saved. No email is sent.

## 2. The states of the link, in the order of the checks

| State | Answer |
|---|---|
| Unknown, broken, or replaced by a resend or renewal | `NOT_FOUND` 404 |
| The right email, and already an active member | `ALREADY_MEMBER` 409, with the company |
| Accepted or declined | `INVITATION_ALREADY_ANSWERED` 409 |
| Cancelled | `INVITATION_CANCELLED` 409 |
| Expired | `INVITATION_EXPIRED` 409 |
| Valid, signed in with another email | `INVITATION_EMAIL_MISMATCH` 403, with the invited email |
| Valid | The invitation |

A visitor gets the same errors, except the two that need a session. The shape of an error gets two optional fields: `invitedEmail` and `company`.

## 3. When something changed after the invitation was sent

| Change | Result |
|---|---|
| The team was archived | Joins without a team (UC09). The page shows no team, and the log says why |
| The inviter lost the permission, or is no longer Scrum Master of the team | Still valid (D159) |
| The inviter left | An invitation with the role `employee` stays valid. One with the role `ceo` is cancelled: question 4 |
| The inviter is no longer a `ceo` | The same |
| Already a member | `ALREADY_MEMBER`, nothing is saved |
| Was a member before | A new membership with the invited role. Old teams and permissions do not come back |

## 4. Task 26: the list, cancel and resend

| Route | Does |
|---|---|
| `GET /api/invitations` | The list |
| `POST /api/invitations/:id/cancel` | Cancels |
| `POST /api/invitations/:id/resend` | New token, 7 new days, new email |

**Who (D159):** a `ceo` for all invitations; a holder of `invite_members` only for their own; everybody else `FORBIDDEN`. An invitation of a colleague is `FORBIDDEN`, and one of another company is `NOT_FOUND`.

**List:** email, role, team, inviter, status, expiry and end date. The server calculates `expired`. Pending and expired come first, then past ones, newest first.

**Cancel:** for pending and expired invitations, otherwise `STALE_STATE`. Writes `invitation_cancelled`, and does not count in the limits.

**Resend:** for pending and expired invitations, otherwise `STALE_STATE`.

- Keeps the role, team, message and inviter (question 5).
- An employee cannot resend an invitation that they could not send today (question 6).
- Writes `invitation_resent` with the person who resent it. The limits of D167 count this action already: for that person, the company and the address.
- `TOO_MANY_ATTEMPTS`: nothing changes, and the old link still works.
- `EMAIL_FAILED`: the new token is saved, so the old link is dead. Resend again.

## 5. Locks and requests at the same time

The order of task 24: **person, company, membership, grant, team, address, invitation**. Each action takes only what it needs, in that order:

| Action | Locks |
|---|---|
| Accept | person, company, team, invitation |
| Decline | person, company, invitation |
| Cancel | company, membership, grant, invitation |
| Resend | all of them |

Accept and decline first read the invitation without a lock to learn its company, then check everything again after locking. Every change to an invitation takes the lock of its company, so they run one after another:

| First | Then |
|---|---|
| Accept | Cancel and resend: `STALE_STATE`, no email |
| Cancel | Accept: `INVITATION_CANCELLED`. Resend: `STALE_STATE`, no email |
| Resend | Accept from an open page works. Cancel works, and the new link says "cancelled" |
| Accept | Second accept: `ALREADY_MEMBER`. One membership |
| Decline | Accept: `INVITATION_ALREADY_ANSWERED` |

## 6. API documentation and tests

**Documentation:** all 7 routes, 4 new error codes and the 2 new error fields. These are the first routes with an id in the address, so `document.ts` learns path parameters. An id that is not a UUID is `NOT_FOUND`.

**Tests, task 25**

- Every row of sections 2 and 3, on `open` and on accept or decline where it applies.
- The answer for a visitor has nothing extra, and the token is in no log line.
- An email in another letter case, and an unverified email.
- What is saved for accept with and without a team, and for decline. A failed log saves nothing.
- The limit: unknown tokens count, valid ones do not.
- Isolation: an invitation of another person cannot be seen or answered, and accepting in one company gives nothing in another.

**Tests, task 26**

- `expectIsolated` for all three routes.
- `ceo`; own and other invitations; permission missing or revoked; a former inviter who came back.
- Each status in the list, and its order.
- The old link is dead after a resend, and a cancelled link at once.
- Each limit with resends, `EMAIL_FAILED`, and the log rows.

**Same time:** every row of section 5, plus accept, cancel and resend all together.

**Broken on purpose at the end, a test has to fail each time.** Task 25: the email check, the verified email, the company that comes from the invitation, the locks, what a visitor sees. Task 26: the company filter, the filter of own invitations, the role check of resend, the new token, and the lock of the company.

## 7. Commits and branches

| Order | Branch | Commits | Pull request |
|---|---|---|---|
| 1 | `s2.3-answer-invitation` | Task 25, then task 28 | S2.3 |
| 2 | `s2.4-manage-invitations` | Task 26, then task 27 | S2.4, which also finishes S2.2 |

## 8. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Accept by token or by id? | By id, with the verified email as proof. A page that is already open can still accept after a resend |
| 2 | The limit for unknown links | 30 per IP and hour |
| 3 | The order of the answers (G1 puts permission first) | A dead link first, then the wrong email: otherwise somebody changes their account only to read "expired". For a member, `ALREADY_MEMBER` comes first |
| 4 | Is an invitation valid after its inviter left or was demoted? | **Changed by the owner.** With the role `employee`: yes. With the role `ceo`: no. When a `ceo` is demoted, leaves, or their membership ends, the pending `ceo` invitations that they sent are cancelled in the same transaction, each with its log row. Otherwise a `ceo` could invite a second email of their own, be removed, and come back as `ceo`. Built in tasks 31 and 32 |
| 5 | Who is the inviter after a `ceo` resends an invitation of somebody else? | The original one, also in the email. If they left the company, the `ceo` who resends becomes the inviter |
| 6 | Does a resend check the role and team again? | Yes, `FORBIDDEN` (D40, D158). An archived team does not stop it. Cancel is always allowed |
| 7 | Who is the actor in the log when somebody declines? | Nobody: `actor_id` is empty, and the email is in the details |
| 8 | Where is the date of a cancel? | In `responded_at`, which means "answered or cancelled" |
| 9 | `tenantId` comes only from `currentMembership(req)`, but an invited person has no membership | One written exception: it comes from the invitation, after the email check. These queries are in `across-companies.ts` |
| 10 | A minimum wait between resends | No. 5 emails per address in 24 hours is enough |
| 11 | Pages in the list | No, everything is returned for now |
| 12 | The order of the tasks | **Changed by the owner:** one story is finished before the next. 25, 28, pull request of S2.3; then 26, 27, pull request of S2.4 |
