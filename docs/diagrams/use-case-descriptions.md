# Use case descriptions — Loopline v1

> Status: approved · 2026-12-26 · Sprint 0 deliverable 4
> Audience: Claude Code. This file says **what the system must do**, precisely enough to implement and test.

## How to use this file

- One section per use case, `UC01`–`UC64`, with the same IDs as `use-case.md`.
- Table, column and status names are the real ones from `erd.md` and `state-machines.md`. Use them as written. Do not invent synonyms.
- `S7.1` points to a story in `../01-backlog.md` (acceptance criteria). `D74` points to decision 74 in `../decisions.md` (the reason).
- **If this file conflicts with a decision or a story, stop and ask.** Do not pick one silently.
- The fields of a use case:

| Field | Meaning |
|---|---|
| Actor | Who may do it. Anyone else gets `FORBIDDEN` |
| Pre | Must be true before anything changes. Each failed line is an error |
| Flow | The successful path, in order |
| Alt | Other valid paths |
| Errors | `CODE`: when it happens |
| Writes | Rows created or changed, all in one transaction |
| Logs | `change_log` field or `activity_log` action |
| Notifies | Notification type → recipient |
| Refs | Stories and decisions |

A field that does not apply is left out.

## Global rules

These apply to every use case and are not repeated below.

**G1. Check order.** Authenticated → active membership in the company → row belongs to that company → permission → preconditions → input validation. Stop at the first failure. The body is read before all of this, so one that cannot be read (malformed JSON, too large, or an unsupported charset or encoding) is `VALIDATION` even without a session. Only the check for another site comes earlier (D140). The page names the company in the `X-Company-Id` header of every request about a company, and the server checks the membership each time (D148). Signing out (UC07) needs no session.

**G2. Tenant isolation.** Every query on a company-owned table filters by the current `tenant_id`. A row from another company returns `NOT_FOUND`, never `FORBIDDEN`, so its existence is not revealed (S2.1, S2.8).

**G3. Atomic.** All writes of a use case, including its log rows and notifications, are one transaction. If logging fails, the action fails (D95). Emails are saved in `emails` as `pending` inside the transaction and sent after commit, in the same request, never while a transaction is open (D137).

**G4. Roles are per scope.** Company: `memberships.role`. Team: `team_members.role` where `left_at IS NULL`. Project lead: `projects.lead_id`. One person can hold several.

**G5. Vacant posts.** If the team linked to the project has no active `scrum_master`, any `ceo` acts as Scrum Master. If `projects.lead_id` is null, any `ceo` acts as lead (D45, D54). While the post is filled, a `ceo` has **no** Scrum Master or lead rights.

**G6. Scrum Master is a developer too.** Whatever a developer may do in a team, its Scrum Master may do.

**G7. Read is open, write is not.** Every active member of the company can read all its projects, backlogs, boards and reports (D52, D78).

**G8. Ended projects are read-only.** Any write inside a project with `status = 'ended'` returns `PROJECT_ENDED`, except UC27 reopen (D50).

**G9. No self-notification.** Never notify the person who did the action (D84).

**G10. Logs are append-only.** No code path updates or deletes `change_log` or `activity_log` (D93). Every change to an item or task writes `change_log` with actor, field, old value, new value, and reason if there is one (D91).

**G11. Reasons.** Where a reason is required, blank or whitespace-only is a `VALIDATION` error.

**G12. Two languages.** Errors are codes; the client translates them. Notifications store type and data, not text, and render in the reader's language. Emails use the recipient's `users.locale`. User-written content is never translated (D89, D90).

**G13. Concurrency.** Lock the row being decided on (`SELECT … FOR UPDATE`) and re-check preconditions inside the transaction. Two simultaneous approvals of one task must produce exactly one assignee.

**G14. Item readiness.** After any task changes status, is added or is cancelled, recompute its item, only while the item is in an active sprint:
- every non-deleted task is `done` or `cancelled`, and at least one is `done` → item becomes `ready_for_acceptance`, notify `item_ready` → lead
- otherwise → item is `in_sprint`

### Common errors

| Code | HTTP | When |
|---|---|---|
| `UNAUTHENTICATED` | 401 | No valid session |
| `FORBIDDEN` | 403 | Signed in, but not allowed. Also a request that changes data and comes from another site; this is checked before anything else (D140) |
| `NOT_FOUND` | 404 | Missing, deleted, or in another company |
| `VALIDATION` | 400 (413 for a body that is too large, 415 for a charset or an encoding that the server does not support) | Bad or missing input; names the field. A body that cannot be read has no field, so it names none |
| `PROJECT_ENDED` | 409 | Write inside an ended project |
| `USER_CHANGED` | 409 | The page was opened for another person, and somebody else signed in from another tab since. Nothing is saved. Checked right after `UNAUTHENTICATED`, for every request that names the person in the `X-User-Id` header (D147) |
| `NOT_A_MEMBER` | 403 | The signed-in user has no active membership in the company that the request names. The same answer for a company that does not exist, and for a missing or malformed `X-Company-Id`, so it does not reveal which companies exist (D148) |
| `STALE_STATE` | 409 | The row is no longer in the state this action needs |
| `TOO_MANY_ATTEMPTS` | 429 | A limit was reached; carries `retryAfterSeconds`. The answer never says which limit (D141) |
| `INTERNAL` | 500 | Unexpected server failure; details go to the log only, never to the client |

### Constants

| Name | Value | Source |
|---|---|---|
| Password length | 8 to 128 characters, not a common password | S1.3, D139 |
| Sign-up attempt validity | 1 hour | D139 |
| Sign-in attempt validity | 1 hour | D144 |
| Password reset attempt validity | 1 hour | D153 |
| Session validity | 30 days, fixed. 1 minute for a session that a password change replaced | D139, D154 |
| Sign-up emails per address | 5 per hour and 10 per day, in any letter case; failed emails do not count | D141 |
| Sign-ups per IP | 20 per hour; a form refused with `VALIDATION` for a wrong field counts too | D141 |
| New-device emails per account | 5 per hour and 10 per day, apart from sign-up emails; failed emails do not count | D144 |
| Password reset emails per address | 5 per hour and 10 per day, with and without an account, apart from the other two; failed emails do not count | D153 |
| Password reset requests per IP | 20 per hour; a form refused with `VALIDATION` for a wrong field counts too | D153 |
| Code resends per IP | 20 per hour, sign-up, sign-in and password reset together; refused ones count too, such as `RESEND_TOO_SOON` | D141, D144, D153 |
| Failed code checks per IP | 30 per hour, sign-up, sign-in and password reset together; correct codes do not count | D141, D144, D153 |
| Wrong passwords per IP | 20 per hour, signing in and changing the password together; correct ones do not count | D144, D154 |
| Wrong passwords per email, from unknown devices | 30 per 15 minutes, in any letter case, with or without an account | D144 |
| Wrong passwords per known device | 30 per 15 minutes, counted apart | D144 |
| Wrong current passwords per user, when changing the password | 10 per hour, counted apart from signing in | D154 |
| Known device | 1 year since the last sign-in on it, in the cookie and on the server | D140, D144 |
| People remembered in one browser | 5 | D144 |
| Name length | 1 to 100 characters | D140 |
| Verification code | 6 digits, valid 10 minutes, 5 wrong attempts, resend after 60 seconds | S1.3 |
| Invitation validity | 7 days | S2.2 |
| Invitation message | up to 1,000 characters, line breaks allowed | D166 |
| Invitations in 24 hours | 30 per person in all their companies, 100 per company, and 5 per invited address from all companies. Renewed and resent ones count too. For the address, failed emails do not count. Apart from every code email | D167 |
| Unknown invitation links per IP | 30 per hour; a link that is known does not count, whatever its state | D170 |
| Points | 1, 2, 3, 5, 8, 13 | S5.4 |
| Sprint length | 1–4 weeks, default 2 | D62 |
| Busy warning | 2 or more tasks `in_progress` | D71 |
| Notification polling | every 30 seconds and on navigation | D83 |
| Email attempts | 3 | D84 |

### Task limit

`teams.task_limit` is null by default, meaning no limit. When set, a developer's count is the number of tasks assigned to them in this team's project with status `todo` or `in_progress` (D74).

### Notification types

| Type | Recipient | Raised by |
|---|---|---|
| `invitation_received` | invited user with an account | UC13, UC14 |
| `request_created` | Scrum Master | UC47 |
| `request_approved` | requester | UC51 |
| `request_rejected` | requester | UC51, UC52 |
| `request_cancelled` | requester | UC21, UC26, UC27, UC36, UC41, UC42 |
| `task_assigned` | new assignee | UC52, UC53 |
| `task_unassigned` | previous assignee | UC53 |
| `task_returned` | assignee | UC33, UC45 |
| `tasks_orphaned` | Scrum Master | UC12, UC15, UC21, UC49 |
| `item_ready` | lead | UC36, UC40, UC41, UC45 |
| `rank_skipped` | lead | UC39 |
| `scope_changed` | lead | UC41 |

### Activity log actions

| Action | Raised by |
|---|---|
| `invitation_sent` | UC13 |
| `invitation_resent` | UC14 |
| `invitation_cancelled` | UC12, UC14, UC15, UC16 |
| `invitation_accepted`, `invitation_declined` | UC09 |
| `membership_ended` | UC15 |
| `membership_left` | UC12 |
| `member_promoted`, `member_demoted` | UC16 |
| `permission_granted`, `permission_revoked` | UC12, UC15, UC16, UC17, UC21, UC22 |
| `team_created` | UC18 |
| `team_archived` | UC20 |
| `scrum_master_changed` | UC12, UC15, UC19, UC21 |
| `team_member_added`, `team_member_removed` | UC09, UC12, UC15, UC21 |
| `project_created` | UC24 |
| `project_lead_changed` | UC12, UC15, UC25 |
| `project_team_changed` | UC26 |
| `project_ended`, `project_reopened` | UC27 |
| `sprint_scope_changed` | UC41 |
| `sprint_closed` | UC42 |
| `sprint_length_changed` | UC43 |
| `task_limit_changed` | UC54 |

---

## 1. Accounts and sign-in

### UC01 — Sign in with Google or GitHub · الدخول بـ Google أو GitHub
- **Actor:** visitor. External: Google, GitHub
- **Flow:**
  1. User chooses a provider and approves access there.
  2. Provider returns `provider_user_id`, name, avatar and emails. For GitHub, read the verified emails from the emails API, even if hidden on the public profile.
  3. If a `user_identities` row matches, sign that user in.
  4. Otherwise create a user with a verified email, plus the identity.
  5. Create a session. Then open the first page that applies: no active membership → company choice (UC08 or UC09); `users.profile_completed_at` is null → UC06; otherwise → the company's welcome page (D133, D135).
- **Alt:** an existing user has the same email, and it is verified on both sides → link the identity to that user, do not create another (D33).
- **Errors:** `PROVIDER_CANCELLED`: user cancelled at the provider, return to sign-in with a friendly message. `EMAIL_NOT_VERIFIED`: the email is unverified at the provider or on the existing account, ask the user to sign in the original way.
- **Writes:** `users`, `user_identities`, `sessions`
- **Refs:** S1.1, S1.2, D27, D33

### UC02 — Register with email and password · التسجيل بإيميل وكلمة مرور
- **Actor:** visitor
- **Flow:**
  1. User enters name, email and password.
  2. Save a `sign_up_attempts` row with a hashed password, valid for 1 hour. The browser gets a random token in a cookie; the row stores only its hash. No user exists yet (D139).
  3. Include UC05 with purpose `sign_up`. A code works only with the attempt it was sent for.
  4. On success create `users` from the attempt, with `email_verified_at` set, `sessions` and a `trusted_devices` row, in the transaction that marks the code as used. The browser gets the session and device cookies, and its sign-up cookie is removed (D140). The session that this browser had before, if any, gets `revoked_at` in the same transaction, whoever it belongs to (D144). Continue as in UC01 step 5.
- **Alt:**
  - The same email signs up again → a new attempt with its own code and password. The first correct code creates the account; any later correct code gives `CODE_EXPIRED`.
  - The email already has an account → every step and answer is the same, so the form does not reveal registered emails. Only the email differs: it goes to the account's owner, in their language, and says that an account already exists. The code is sent to nobody.
  - The person stops before the code → nothing to continue later; they sign up again.
- **Cleanup:** each sign-up also deletes attempts that expired more than a day ago, with their codes and emails.
- **Errors:** `VALIDATION`: empty name or one over 100 characters, weak or common password, bad email, a code that is not 6 digits (it does not count as a wrong attempt). `NOT_FOUND`: no open attempt for this browser, so sign up again. `TOO_MANY_ATTEMPTS`: too many sign-ups from this IP or emails to this address, the same for a new and a registered email; nothing is saved or sent.
- **Writes:** `sign_up_attempts`, `users`, `verification_codes`, `emails`, `sessions`, `trusted_devices`
- **Refs:** S1.3, D28, D29, D139, D140, D141, D144

### UC03 — Sign in with email and password · الدخول بإيميل وكلمة مرور
- **Actor:** visitor
- **Flow:**
  1. User enters email and password. The rules for a new password are not used here, only 1 to 128 characters.
  2. Take a place in the limits for wrong passwords, then check. A place is given back unless the password was wrong. The password check does the same work when there is no account or no password, so the time says nothing either.
  3. The browser's device cookie holds a token that matches a `trusted_devices` row **of this user, used within the last year** → create a session and set `last_used_at` to now. The device cookie starts a new year with the same token.
  4. The session that this browser had before, if any, gets `revoked_at` in the same transaction, whoever it belongs to. Other browsers keep theirs (D144). Continue as in UC01 step 5.
  5. Somebody who was sent to the sign-in page from another page returns to it, once they have a company and a saved profile. If a session ended there, only its user returns to it. After signing out nobody does (D151).
- **Alt:** unknown device → save a `sign_in_attempts` row, valid for 1 hour, and delete this user's expired ones. The browser gets a random token in a cookie; the row stores only its hash. There is no session yet, and an old one stays open. Then UC05 with purpose `new_device`. The correct code deletes the attempt, stores the device and creates the session, all in the transaction that marks the code as used.
- **Errors:** `INVALID_CREDENTIALS` (HTTP 401): the same answer whether the email is unknown, the password is wrong, or the account has no password. `VALIDATION`: bad email, or an empty or too long password; the account is not looked up. `TOO_MANY_ATTEMPTS`: too many wrong passwords from this IP, for this email or on this known device. The password is then not checked, so a correct one gets the same answer, and it is the same for every email. A known device keeps working while the email is blocked for unknown devices. Also, only after a correct password on an unknown device: too many new-device emails; nothing is saved or sent. `NOT_FOUND`: no open attempt for this browser, so sign in again.
- **Writes:** `sessions`, `trusted_devices`, `sign_in_attempts`, `verification_codes`, `emails`
- **Refs:** S1.4, D28, D138, D144, D151

### UC04 — Reset password · إعادة تعيين كلمة المرور
- **Actor:** visitor
- **Flow:**
  1. User enters their email. Save a `password_reset_attempts` row, valid for 1 hour, for any valid email. The browser gets a random token in a cookie; the row stores only its hash.
  2. Include UC05 with purpose `password_reset`. A code works only with the attempt it was sent for.
  3. User enters the code and the new password together. The rules for the password are checked first, so a weak one does not count as a wrong attempt.
  4. In the transaction that marks the code as used, with the user's row locked first: save the new `password_hash` → set `revoked_at` on all sessions of this user → delete all their `trusted_devices` and `sign_in_attempts` → end this attempt, and make the codes of other open attempts for this email useless → create a session and a `trusted_devices` row for this browser. The session that this browser had before gets `revoked_at` too, whoever it belongs to (D144). Other people's known devices stay, also in this browser.
  5. After the commit, send the "password changed" email to the owner, in their language. If it fails, the reset still succeeds.
  6. Continue as in UC03 step 5.
- **Alt:**
  - The email has no account → every step, answer and limit is the same, and so is the slow work. Only the email differs: it says that there is no account, in the language of the page, and the code is sent to nobody. The answers show the email as it was typed, never as the account has it.
  - The account has no password (it signs in with Google or GitHub) → the same steps set its first one.
  - A sign-in with the old password runs at the same time → it either finishes first and is closed by step 4, or it gets the error of a wrong password or an ended attempt.
  - Another open attempt for this email → its wrong codes get the same answers as before, so its owner does not learn that there is an account. Its real code gives `CODE_INVALID`; a resend sends a new one that works.
- **Cleanup:** each request also deletes attempts that expired more than a day ago, with their codes and emails.
- **Errors:** `VALIDATION`: bad email, a code that is not 6 digits, weak or common password. `NOT_FOUND`: no open attempt for this browser, so ask again. `TOO_MANY_ATTEMPTS`: too many requests from this IP or emails to this address, the same with and without an account; nothing is saved or sent. The errors of UC05.
- **Writes:** `password_reset_attempts`, `verification_codes`, `emails`, `users.password_hash`, `sessions`, `trusted_devices`, `sign_in_attempts`
- **Refs:** S1.5, D144, D153

### UC05 — Verify an emailed code · التحقق برمز على الإيميل
- **Actor:** none directly. Included by UC02 and UC04; extends UC03 on a new device. External: email service
- **Flow:** lock the owner's row (the attempt for `sign_up` and `password_reset`, the user for `new_device`) → invalidate older unused codes with the same purpose by setting `expires_at` to now → create a code, store only its HMAC → save the email in `emails` as `pending` → commit → send it and wait for the result, up to 3 attempts and about 9 seconds (D137) → user enters the code → set `used_at`.
- **Alt:** resend, allowed 60 seconds after the last send. It replaces the previous code. After `EMAIL_FAILED`, or once the code was used, there is no wait. Signing in again within the 60 seconds sends nothing: the last code still counts, in any browser where this user passed the password step, and the screen shows the seconds that remain. Registering again, or asking for another password reset, is a new attempt with its own code (D139, D153). The API returns `resendInSeconds` after sending (D138). For a refreshed code page, `GET /sign-up`, `GET /sign-in` and `GET /password-reset` also return `emailFailed`: the newest code's email could not be sent (D142).
- **Errors:** `CODE_INVALID` (HTTP 400): wrong code, increment `failed_attempts`; the count stays saved. Only the newest code is checked, so a replaced code is a wrong code. `CODE_EXPIRED` (HTTP 400): past `expires_at`, already used, or 5 wrong attempts, starting with the 5th itself; a new code is needed. `RESEND_TOO_SOON` (HTTP 429): under 60 seconds; carries `retryAfterSeconds`. `EMAIL_FAILED` (HTTP 503): all 3 attempts failed. `TOO_MANY_ATTEMPTS` (HTTP 429): too many resends or failed checks from this IP, counted for sign-up, sign-in and password reset together, or too many emails to this address. Sign-up, `new_device` and password-reset emails are counted apart, so a stranger's sign-ups cannot use up the owner's codes.
- **Writes:** `verification_codes`, `emails`
- **Rule:** never write the code to `emails`, `error_logs` or any log.
- **Refs:** S1.3, S1.4, S1.5, S9.3, D84, D137, D138, D139, D141, D144, D153

### UC06 — Edit name and specialties · تعديل الاسم والتخصصات
- **Actor:** registered user
- **Flow:** edit the name; pick one or more of `frontend`, `backend`, `database`, `mobile` → save, and set `profile_completed_at` if it is null. A new user does this right after creating or joining a company, then sees the welcome page (D133).
- **Alt:** the "Full-stack" option in the UI selects `frontend` and `backend`. The badge shows whenever both are present. It is never stored. "I don't code" cannot be combined with a specialty: the client sends an empty `specialties` list and no `user_specialties` rows remain (D134).
- **Errors:** `VALIDATION`: empty name, an unknown specialty, or `specialties` missing from the request. If nothing is chosen, not even "I don't code", the client shows the error and does not send. A repeated specialty is no error and is saved once. `USER_CHANGED`: the form was opened for another person; the client loads the current user again and shows that person's own profile (D147).
- **Writes:** `users.name`, `users.profile_completed_at`, `user_specialties`
- **Refs:** S1.7, D35, D133, D134, D147

### UC07 — Sign out · تسجيل الخروج
- **Actor:** registered user
- **Flow:** set `revoked_at` on the session of this browser only → delete its cookie, and the cookies of an unfinished sign-up, sign-in or password reset → the client forgets all loaded data and opens the sign-in page. The device stays trusted, so the next sign-in here needs no code. Other open tabs of this browser are signed out too.
- **Alt:** no session, or one that is unknown, expired or already revoked → the same success. This is an exception to G1: there is no `UNAUTHENTICATED`, because the user is already out (D146).
- **Errors:** `INTERNAL`: nothing was saved, and the cookies stay, so that trying again works. The client must not say that the user is signed out, also when there is no connection.
- **Writes:** `sessions`
- **Refs:** S1.6, D146

### UC64 — Change password while signed in · تغيير كلمة المرور داخل الموقع
- **Actor:** registered user
- **Flow:**
  1. On the profile page, enter the current password and a new one, with no emailed code. The rules for the new password are checked first, and that it is not the same as the current one, so neither counts as a wrong password.
  2. Check the current password.
  3. In one transaction, with the user's row locked first: check that the stored password is still the one from step 2 → save the new `password_hash` → set `revoked_at` on this user's sessions in other browsers → delete all their `trusted_devices` and `sign_in_attempts` → make the codes of open password resets for their email useless → create a new session and a `trusted_devices` row for this browser. Its old session ends after 1 minute: other tabs may still be sending the old token.
  4. After the commit, send the "password changed" email of UC04. If it fails, the change still succeeds.
- **Alt:**
  - The account has no password (it signs in with Google or GitHub) → `INVALID_CREDENTIALS`. It gets its first one with UC04.
  - The password was changed or reset at the same moment → `INVALID_CREDENTIALS`, and nothing is saved.
  - This browser was signed out at the same moment → `UNAUTHENTICATED`, and nothing is saved.
  - The user forgot the current password → sign out, then UC04.
- **Errors:** `VALIDATION`: weak or common new password, or the same as the current one. `INVALID_CREDENTIALS`: the current password is wrong; the user stays signed in. `TOO_MANY_ATTEMPTS`: too many wrong passwords, for this account or from this IP; then the correct one is refused too. `USER_CHANGED`: the form was opened for another person (D147).
- **Writes:** `users.password_hash`, `sessions`, `trusted_devices`, `sign_in_attempts`, `verification_codes`, `emails`
- **Refs:** S1.8, D28, D144, D152, D154

---

## 2. Company and memberships

### UC08 — Create a company · إنشاء شركة
- **Actor:** registered user
- **Flow:** enter a name → create the company → create the creator's membership with role `ceo` → open UC06 if `profile_completed_at` is null, then the welcome page of the new company (D133, D135).
- **Alt:** a user with no company and no pending invitation sees the choice "Create a company" or "I have an invitation". A pending invitation for their email is shown first (D34).
- **Alt (double click):** the same person sends the same name again within one minute → the company that was just created, with the same answer, and nothing new is added. Only a company that this person created and is still an active member of (D149).
- **Errors:** `VALIDATION`: the name is empty, over 100 characters, or not one line. `USER_CHANGED`: the form was opened for another person (D147). `TOO_MANY_ATTEMPTS` (HTTP 429): 10 new companies by this person in the last 24 hours; carries `retryAfterSeconds` (D149).
- **Writes:** `companies`, `memberships`, `users.last_company_id`
- **Refs:** S2.1, D34, D133, D135, D149

### UC09 — Respond to an invitation · الرد على دعوة: قبول أو رفض
- **Actor:** registered user whose email is the invited email
- **Pre:** `invitations.status = 'pending'` and `expires_at` is in the future; the user's verified email equals `invitations.email`, ignoring case (D38)
- **Flow (accept):** open the link → sign in or register, keeping the invitation token → review → accept → create the membership with the invited role → if `team_id` is set, add to the team as `developer` → open UC06 if `profile_completed_at` is null (D133).
- **Alt:** decline → status `declined`, the inviter sees it in the invitations list. The team was archived meanwhile → join the company without a team.
- **Before signing in:** the link shows the sign-in page if the invited email has an account, and the sign-up page if not, with the company name above the form and the invited email filled in (D164). The answer for a visitor has nothing else.
- **Without the link:** a signed-in person without a company sees every valid invitation to their email on the choice page, and answers it there (D34, D169, D176). Somebody with a company uses the link in the email, and later the notification of S9.2.
- **Keeping the link:** the client takes the token out of the address at once, and keeps it only in this tab until the invitation is answered, turns out to be dead, or the person signs out (D175).
- **After declining:** the person goes on to their own company, or to the choice page if they have none.
- **Order of the checks:** unknown token → already a member → answered, cancelled or expired → another email (D171).
- **Errors:** `INVITATION_EMAIL_MISMATCH` (HTTP 403): signed in with another email; carries `invitedEmail` (D164). `NOT_FOUND`: an unknown token, which includes the old link after a resend; or, when answering, an invitation that is not to the verified email of this person. `INVITATION_EXPIRED`, `INVITATION_CANCELLED`, `INVITATION_ALREADY_ANSWERED` (HTTP 409): a clear message for each. `ALREADY_MEMBER`: an active membership exists; carries `company`. `TOO_MANY_ATTEMPTS`: too many unknown links from this IP (D170).
- **Writes:** `invitations.status`, `responded_at`; on accept `memberships`, `team_members`, `users.last_company_id`
- **Logs:** `invitation_accepted`, with `teamArchived: true` in the details when the person joined without the team; or `invitation_declined`, without an actor and with the email in the details (D172). `team_member_added` if the person joined a team
- **Refs:** S2.3, S9.2, D34, D38, D102, D164, D169–D176

### UC10 — Switch company · التنقل بين شركاتي
- **Actor:** registered user
- **Pre:** an active membership in the target company
- **Flow:** list companies with an active membership → pick one → the app reloads in that company. The next sign-in opens `last_company_id`.
- **Alt:** `last_company_id` no longer has an active membership → open another active company, or the choice screen from UC08.
- **Writes:** `users.last_company_id`
- **Refs:** S2.8

### UC11 — View company members · عرض أعضاء الشركة
- **Actor:** company member
- **Flow:** show active members with email, role, specialties and whether they hold `invite_members`; former members in a separate section with email, last role and `ended_at` (D160).
- **Alt:** somebody left and came back → only among the active members. Left twice → one entry, the latest (D186).
- **Refs:** S2.5, D160, D186–D188

### UC12 — Leave the company · مغادرة الشركة
- **Actor:** company member, for themself
- **Pre:** not the last active `ceo` (D37)
- **Flow:** confirm → the same writes, logs and notifications as UC15, with action `membership_left` instead of `membership_ended`. So the pending `ceo` invitations that a leaving `ceo` sent are cancelled too (D173). Their other company opens, or the choice page (UC08), and says once that they left (D196).
- **Errors:** `LAST_CEO`: promote someone else first.
- **Refs:** S2.7, D37, D173, D191, D193, D196

### UC13 — Invite a person · دعوة شخص إلى الشركة
- **Actor:** `ceo`, or a member holding `invite_members`. External: email service
- **Flow:** enter email, optional message, optional team, and role → create the invitation, valid 7 days → queue the email. If the email has an account, also notify it.
- **Alt:** no account → the email has the inviter's message, a fixed introduction to Loopline and a registration link carrying the token, in the inviter's language with one line in the other language (D90).
- **Team:** a `ceo` may choose any active team. Another inviter may choose only a team where they are the Scrum Master (D158).
- **Errors:** `FORBIDDEN`: a non-`ceo` inviting with role `ceo` (D40), or to a team where they are not the Scrum Master (D158). `ALREADY_MEMBER`. `INVITATION_PENDING`: one is already pending for this email; if it is expired, renew it instead: the same row with a new token and 7 new days, and the role, team, message and inviter of this request (D166). `NOT_FOUND`: the team is not in this company. `VALIDATION`: bad email, a message that is too long, or an archived team. `TOO_MANY_ATTEMPTS`: a limit was reached (D167). `EMAIL_FAILED`: all 3 attempts failed; the invitation stays saved, and a resend (UC14) tries again.
- **Writes:** `invitations`, `emails`, `notifications`
- **Email rule:** From is "{inviter name} via Loopline", Reply-To is the inviter's email (D39).
- **Link:** `APP_URL` + `/invitations#` + the token. Only its hash is stored (D168).
- **Logs:** `invitation_sent`, with `renewed: true` in the details when an expired one was renewed (D166)
- **Notifies:** `invitation_received` → invited user, if they have an account
- **Refs:** S2.2, S9.2, S9.3, D39, D40, D41, D158, D166–D168

### UC14 — Cancel or resend an invitation · إلغاء دعوة أو إعادة إرسالها
- **Actor:** any `ceo`; the inviter, for their own invitations, while they hold `invite_members` (D159)
- **Pre:** `status = 'pending'` (expired ones included)
- **Flow (resend):** new token, `expires_at` = now + 7 days, queue the email. The old link stops working. The role, team and message stay. The inviter stays too, and the email names them; if they left the company, the `ceo` who resends becomes the inviter (D178).
- **Alt:** cancel → status `cancelled`, the link stops working at once.
- **Errors:** `NOT_FOUND`: not in this company. `FORBIDDEN`: no permission to invite, or somebody else's invitation; and on resend also one that this person could not send today, because of its role or team (D179). `STALE_STATE`: already accepted, declined or cancelled. After a decline or a cancel, send a new invitation (UC13). On resend `TOO_MANY_ATTEMPTS`: a limit was reached (D167), nothing changes and the old link still works. On resend `EMAIL_FAILED`: the new token is saved, so the old link is dead; resend again.
- **Writes:** `invitations`, `emails`
- **Logs:** `invitation_resent` or `invitation_cancelled`
- **Notifies:** on resend, `invitation_received` → invited user, if they have an account
- **View:** a `ceo` sees all invitations of the company, another inviter only their own (D159). The list shows status; show "expired" when `status = 'pending'` and `expires_at` has passed.
- **Refs:** S2.4, D159, D167, D177–D179

### UC15 — End a membership · إنهاء عضوية موظف
- **Actor:** `ceo`
- **Pre:** the target is active; the target is not the last active `ceo`
- **Flow:**
  1. Set `memberships.ended_at`. The user account is not touched.
  2. Tasks assigned to them that are not `done` or `cancelled`: set `assignee_id` to null, keep the status (D42).
  3. Their pending requests → `cancelled`.
  4. Their active grants → set `revoked_at`.
  5. Their active team memberships → set `left_at`. If they were a Scrum Master the post is now vacant (G5).
  6. Projects they lead → `lead_id` null (G5).
  7. Pending invitations with role `ceo` that they sent, expired ones too → `cancelled` (D173). Those with role `employee` stay valid.
- **Alt:** a `ceo` who ends their own membership leaves (UC12), and the action is `membership_left` (D193).
- **Errors:** `NOT_FOUND`: not in this company. `LAST_CEO`: the only `ceo` ends their own membership. `STALE_STATE`: already ended.
- **Writes:** `memberships`, `tasks`, `task_requests`, `permission_grants`, `team_members`, `projects`, `invitations`
- **Logs:** `membership_ended`; plus `team_member_removed` for each team (D194), `permission_revoked`, `scrum_master_changed`, `project_lead_changed` when they apply, and `invitation_cancelled` for each cancelled invitation; `change_log` field `assignee` per task and `request` per request
- **Notifies:** `tasks_orphaned` → Scrum Master of each affected team, one notification listing the tasks
- **Rule:** done tasks and comments keep their name, shown with a "former member" tag. Coming back later creates a new membership.
- **Refs:** S2.6, D42, D54, D173, D191–D195

### UC16 — Promote or demote a CEO · ترقية مدير تنفيذي أو تنزيله
- **Actor:** `ceo`
- **Flow:** set the target's `memberships.role` to `ceo` or `employee`. On a promotion, also revoke their active `invite_members` grant (D162). On a demotion, also cancel the pending invitations with role `ceo` that they sent, expired ones too (D173).
- **Alt:** transferring ownership = promote another person, then demote yourself.
- **Errors:** `NOT_FOUND`: not in this company. `LAST_CEO`: demoting the only active `ceo`. `STALE_STATE`: the target has this role already, or is no longer a member.
- **Writes:** `memberships.role`, `permission_grants`, `invitations`
- **Logs:** `member_promoted` or `member_demoted`; `permission_revoked` when a grant was revoked; `invitation_cancelled` for each cancelled invitation
- **Refs:** S2.9, D37, D162, D173, D191, D195

### UC17 — Grant or revoke the invite permission · منح صلاحية الدعوة أو سحبها
- **Actor:** `ceo`
- **Pre:** the target is an active `employee`. A `ceo` can invite already (D162).
- **Flow:** grant → insert `permission_grants` with `permission = 'invite_members'` and `team_id` null. Revoke → set `revoked_by` and `revoked_at`, effective on the next request.
- **Errors:** `ALREADY_GRANTED`. `STALE_STATE`: already revoked, or the target is a `ceo` or no longer a member.
- **Writes:** `permission_grants`
- **Logs:** `permission_granted` or `permission_revoked`
- **Refs:** S2.10, D40, D41, D162, D189, D190

---

## 3. Teams

### UC18 — Create a team · إنشاء فريق
- **Actor:** `ceo`
- **Flow:** enter a name → create the team. It starts with no members and no Scrum Master.
- **Errors:** `VALIDATION`: the name is empty, over 100 characters, or not one line. `TEAM_NAME_TAKEN`: an active team of the company has this name, in any letter case (D161).
- **Writes:** `teams`
- **Logs:** `team_created`
- **Rule:** a team has no specialty; people do (D21).
- **Refs:** S3.1, D161

### UC19 — Assign or change the Scrum Master · تعيين السكرام ماستر أو تغييره
- **Actor:** `ceo`
- **Pre:** the target is an active member of this team
- **Flow:** set the current holder's `team_members.role` to `developer`, then the target's to `scrum_master`, in this order because of the unique index.
- **Errors:** `NOT_TEAM_MEMBER`.
- **Writes:** `team_members.role`
- **Logs:** `scrum_master_changed`
- **Refs:** S3.3, D45

### UC20 — Archive a team · أرشفة فريق
- **Actor:** `ceo`
- **Pre:** no active `project_teams` link
- **Flow:** set `archived_at`. Nothing is deleted. The team leaves active lists and cannot get members or projects.
- **Errors:** `TEAM_HAS_PROJECT`.
- **Writes:** `teams.archived_at`
- **Logs:** `team_archived`
- **Refs:** S3.6

### UC21 — Add or remove team members · إضافة أعضاء الفريق أو إزالتهم
- **Actor:** `ceo` for any team; Scrum Master for their own team
- **Flow (add):** pick an active company member → insert `team_members` as `developer`. A person can be in several teams (D43).
- **Alt (remove):** set `left_at` → unassign their unfinished tasks in this team's project, keeping the status → cancel their pending requests there → revoke their `split_items` grant in this team → if they were Scrum Master, the post is vacant.
- **Errors:** `ALREADY_IN_TEAM`. `TEAM_ARCHIVED`. `NOT_COMPANY_MEMBER`: invite them first (UC13).
- **Writes:** `team_members`, `tasks`, `task_requests`, `permission_grants`
- **Logs:** `team_member_added` or `team_member_removed`; `permission_revoked` and `scrum_master_changed` when they apply; `change_log` `assignee` and `request`
- **Notifies:** on remove, `tasks_orphaned` → Scrum Master, and `request_cancelled` → removed member
- **Refs:** S3.2, D42, D43, D46

### UC22 — Grant or revoke the split permission · منح صلاحية التقسيم أو سحبها
- **Actor:** Scrum Master for members of their team; `ceo` for any member of any team
- **Pre:** the target is an active member of the team
- **Flow:** as UC17, with `permission = 'split_items'` and `team_id` set.
- **Errors:** `ALREADY_GRANTED`. `NOT_TEAM_MEMBER`. `STALE_STATE`: already revoked.
- **Writes:** `permission_grants`
- **Logs:** `permission_granted` or `permission_revoked`
- **Refs:** S3.4, D24, D25, D41

### UC23 — View the team page · عرض صفحة الفريق
- **Actor:** team member, `ceo`
- **Flow:** show members with specialties, the Scrum Master, who holds `split_items`, the current project, and for each member the number of tasks `in_progress` across **all** their teams.
- **Alt:** no Scrum Master → show a notice that the CEO is acting (D45).
- **Refs:** S3.5, D43

---

## 4. Projects

### UC24 — Create a project · إنشاء مشروع
- **Actor:** `ceo`
- **Flow:** enter name and key, optional description, lead (default: the creator), optional team → create the project with `received_by` = the creator and `is_confidential` = false → link the team if given, with the rules of UC26.
- **Errors:** `VALIDATION`: missing name, key or lead. `KEY_TAKEN`: the key is used in this company. `TEAM_HAS_PROJECT`, `TEAM_ARCHIVED`: as UC26.
- **Writes:** `projects`, `project_teams`
- **Logs:** `project_created`
- **Rule:** no UI for `is_confidential` in v1 (D53).
- **Refs:** S4.1, D47, D49, D53, D54, D113

### UC25 — Change the project lead · تغيير قائد المشروع
- **Actor:** `ceo`
- **Pre:** the new lead is an active company member
- **Flow:** set `lead_id`.
- **Alt:** the lead is also the team's Scrum Master → allowed; the project page shows a notice (D48).
- **Writes:** `projects.lead_id`
- **Logs:** `project_lead_changed`
- **Refs:** S4.2, D47, D48, D54

### UC26 — Link or change the project's team · ربط فريق بالمشروع أو تغييره
- **Actor:** `ceo`
- **Pre:** no active sprint; the new team is not archived and has no active project
- **Flow:** set `unlinked_at` on the old link → insert the new one → cancel pending requests → unassign tasks that are not `done` or `cancelled` → set `team_id` of the planned sprint, if any, to the new team.
- **Errors:** `SPRINT_ACTIVE`. `TEAM_HAS_PROJECT`. `TEAM_ARCHIVED`.
- **Writes:** `project_teams`, `task_requests`, `tasks`, `sprints`
- **Logs:** `project_team_changed`; `change_log` `assignee` and `request`
- **Notifies:** `request_cancelled` → requesters
- **Refs:** S4.3, D22, D49, D51

### UC27 — End or reopen a project · إنهاء مشروع أو إعادته
- **Actor:** `ceo`
- **Pre (end):** no active sprint
- **Flow (end):** delete the planned sprint, if any, as in UC39 → cancel pending requests → unlink the team → `status = 'ended'`, set `ended_at`.
- **Alt (reopen):** `status = 'active'`, clear `ended_at`. It has no team until UC26.
- **Errors:** `SPRINT_ACTIVE`. `STALE_STATE`: already in that status.
- **Writes:** `projects`, `project_teams`, `task_requests`, `sprints`, `sprint_items`, `backlog_items`
- **Logs:** `project_ended` or `project_reopened`
- **Notifies:** `request_cancelled` → requesters
- **Refs:** S4.5, D50, D109

### UC28 — Edit project name and description · تعديل اسم المشروع ووصفه
- **Actor:** `ceo` or the project lead
- **Flow:** edit the name and description. The key does not change.
- **Errors:** `VALIDATION`: empty name.
- **Writes:** `projects`
- **Refs:** S4.6, D54

### UC29 — View projects · عرض المشاريع وتفاصيلها
- **Actor:** company member
- **Flow:** list active projects with name, status, lead and team, ended ones in a separate section → open one → description, lead, team, Scrum Master and notices.
- **Notices:** lead is also Scrum Master; no team; no lead; no Scrum Master.
- **Refs:** S4.4, D52

---

## 5. Product backlog

"Item" means a row in `backlog_items`, a story or a bug. "Lead" means the project lead (G5 applies).

### UC30 — Write a story · كتابة Story
- **Actor:** lead
- **Flow:** enter a title, a description pre-filled with "As a … I want … so that …", and acceptance criteria → create with `type = 'story'`, `status = 'unestimated'`, the next number, and a rank at the end.
- **Errors:** `VALIDATION`: empty title.
- **Writes:** `backlog_items`, `acceptance_criteria`, `projects.last_number`
- **Logs:** `change_log` `created`
- **Refs:** S5.1, D24, D60

### UC31 — Edit or delete an item · تعديل عنصر أو حذفه
- **Actor:** lead
- **Pre:** not `accepted`. For delete: no `sprint_items` row exists for it
- **Flow:** edit title, description, bug fields or criteria.
- **Alt:** delete → set `deleted_at` on the item and its tasks.
- **Errors:** `ITEM_WAS_IN_SPRINT`: delete refused, it keeps report history. `STALE_STATE`: accepted.
- **Writes:** `backlog_items`, `acceptance_criteria`, `tasks`
- **Logs:** `change_log` per field: `title`, `description`, `acceptance_criteria`, `deleted`
- **Refs:** S5.7, D60

### UC32 — Order the backlog · ترتيب الـ Backlog
- **Actor:** lead
- **Flow:** drag an item between two others → compute a new `rank` between their ranks → update only that row.
- **Alt:** someone else moved the neighbours → recompute from the current order. A rank collision retries once.
- **Writes:** `backlog_items.rank`
- **Refs:** S5.3, D24

### UC33 — Accept or return a finished item · قبول عنصر منجز أو إرجاعه
- **Actor:** lead
- **Pre:** `status = 'ready_for_acceptance'`, in an active sprint
- **Flow (accept):** `status = 'accepted'`. Its points now count in burndown and velocity.
- **Alt (return):** write a note, and pick one or more `done` tasks to reopen or add a new task. Reopened tasks go to `in_progress` with the same assignee. The item goes back to `in_sprint`.
- **Errors:** `STALE_STATE`. `VALIDATION`: return without a note, or with no task reopened or added.
- **Writes:** `backlog_items.status`, `tasks`
- **Logs:** `change_log` `status`, the note as reason
- **Notifies:** on return, `task_returned` → assignee of each reopened task
- **Refs:** S5.6, D59, D106

### UC34 — Report a bug · تسجيل Bug
- **Actor:** lead, or any member of the linked team
- **Flow:** enter title, steps to reproduce, expected and actual result → create with `type = 'bug'`, otherwise as UC30. From here a bug behaves like a story.
- **Errors:** `VALIDATION`: empty title.
- **Writes:** `backlog_items`, `projects.last_number`
- **Logs:** `change_log` `created`
- **Refs:** S5.2, D56, D57

### UC35 — Enter the estimate · إدخال نقاط التقدير
- **Actor:** Scrum Master or lead. The team discusses outside the app
- **Pre:** the item is not `accepted`
- **Flow:** pick one of the allowed points → `unestimated` becomes `estimated`.
- **Alt:** changing an existing value keeps the status. It does not change `sprint_items.points_snapshot`.
- **Errors:** `VALIDATION`: not an allowed value. Points cannot be cleared once set.
- **Writes:** `backlog_items.points`, `status`
- **Logs:** `change_log` `points`
- **Refs:** S5.4, D55, D58

### UC36 — Split an item into tasks · تقسيم عنصر إلى مهام
- **Actor:** Scrum Master, or a developer holding `split_items` in the linked team. Cancelling a task: Scrum Master only
- **Pre:** the project has a team; the item is estimated (D55) and not `accepted`
- **Flow (add):** enter a title, optional description and one specialty → create with `status = 'todo'`, no assignee and the next number.
- **Alt (edit or delete):** only while `started_at` is null. Delete sets `deleted_at`.
- **Alt (cancel):** a started, unfinished task that is no longer needed → short reason → `status = 'cancelled'`, `assignee_id` null. Apply G14.
- **Errors:** `ITEM_NOT_ESTIMATED`. `TASK_STARTED`: edit or delete refused, cancel instead. `STALE_STATE`: cancelling a `done` task.
- **Writes:** `tasks`, `projects.last_number`, `task_requests` (pending ones → `cancelled` on delete or cancel), `backlog_items.status` through G14
- **Logs:** `change_log` `created`, `title`, `description`, `specialty`, `deleted` or `status`
- **Notifies:** `request_cancelled` → requesters; `item_ready` → lead if G14 fires
- **Refs:** S5.5, D24, D25, D26, D36, D55, D60, D105, D108, D111

### UC37 — View and filter the backlog · عرض الـ Backlog وفلترته
- **Actor:** company member
- **Flow:** items in rank order with type, title, points or "unestimated", status and tasks → filter by type, status and specialty.
- **Alt:** a developer's default view highlights tasks matching their specialties, plus `general` ones.
- **Refs:** S5.8, D52, D60

---

## 6. Sprints and board

### UC38 — Write the sprint goal · كتابة هدف السبرنت
- **Actor:** lead; the Scrum Master if the lead has not written one
- **Pre:** the sprint is `planned`
- **Writes:** `sprints.goal`
- **Refs:** S6.1, D61

### UC39 — Plan a sprint · تخطيط السبرنت
- **Actor:** Scrum Master
- **Pre:** the project has a team; no other `planned` sprint. One may be planned while another is active
- **Flow:** create a sprint with `status = 'planned'` → pick `estimated` items → each becomes `in_sprint` with a `sprint_items` row. Show the total of selected points and the average velocity of the last 3 closed sprints.
- **Alt (skip order):** picking an item while a higher-ranked `estimated` one is left out needs `skip_reason`.
- **Alt (unpick):** delete the `sprint_items` row; the item goes back to `estimated`.
- **Alt (delete the sprint):** delete the planned sprint and its `sprint_items`; the items go back to `estimated` and keep their rank. For both, apply the task rule of UC41.
- **Errors:** `PROJECT_HAS_NO_TEAM`. `PLANNED_SPRINT_EXISTS`. `ITEM_NOT_ESTIMATED`. `VALIDATION`: missing skip reason.
- **Writes:** `sprints`, `sprint_items`, `backlog_items.status`
- **Logs:** `change_log` `sprint` per item
- **Notifies:** `rank_skipped` → lead, with the reason
- **Refs:** S6.1, D49, D58, D61, D67, D109

### UC40 — Start the sprint · بدء السبرنت
- **Actor:** Scrum Master
- **Pre:** `planned`; has a goal; at least one item; no active sprint; a team is linked
- **Flow:** `status = 'active'`, `started_at` = now, `starts_on` = today, `weeks` = `projects.sprint_weeks`, `ends_on` = `starts_on` + `weeks` × 7 − 1 days → copy each item's points to `points_snapshot` → apply G14 to every item, since a carried-over item may already be finished.
- **Errors:** `SPRINT_ACTIVE`. `GOAL_MISSING`. `SPRINT_EMPTY`. `PROJECT_HAS_NO_TEAM`.
- **Writes:** `sprints`, `sprint_items.points_snapshot`
- **Logs:** `change_log` `sprint` per item
- **Notifies:** `item_ready` → lead if G14 fires
- **Refs:** S6.2, D11, D61, D62

### UC41 — Change the running sprint's scope · تغيير نطاق السبرنت الجاري
- **Actor:** Scrum Master
- **Pre:** the sprint is `active`
- **Flow (add):** pick an `estimated` item and give a reason → `sprint_items` row with `added_after_start = true`, `add_reason` and `points_snapshot` = current points → item `in_sprint`, then apply G14.
- **Alt (remove):** the item is not `accepted` → set `removed_at` → item back to `estimated`, same rank → **task rule:** its tasks that are not `done` or `cancelled` go to `todo` with no assignee, and pending requests on them → `cancelled` (D107, D108).
- **Errors:** `ITEM_NOT_ESTIMATED`. `VALIDATION`: missing reason on add. `STALE_STATE`: the item is accepted.
- **Writes:** `sprint_items`, `backlog_items.status`, `tasks`, `task_requests`
- **Logs:** `sprint_scope_changed`; `change_log` `sprint`, `status`, `assignee`, `request`
- **Notifies:** `scope_changed` → lead, with the reason if given; `request_cancelled` → requesters; `item_ready` → lead if G14 fires
- **Refs:** S6.5, D66, D84, D107, D108

### UC42 — Close the sprint · إغلاق السبرنت
- **Actor:** Scrum Master
- **Pre:** `active`. Closing early is allowed. Nothing closes automatically at `ends_on`
- **Flow:**
  1. Show every item that is not `accepted`. For each, choose "next sprint" or "backlog".
  2. Accepted items: `outcome = 'accepted'`.
  3. Next sprint: `outcome = 'moved_to_next'`, plus a new `sprint_items` row in the planned sprint, creating that sprint if there is none. Item and tasks keep their status and assignee.
  4. Backlog: `outcome = 'returned_to_backlog'`, item `estimated`, then the task rule of UC41.
  5. All remaining pending requests in this sprint → `cancelled`.
  6. `status = 'closed'`, `closed_at` = now. A closed sprint is read-only and never reopens.
- **Errors:** `OUTCOME_MISSING`: an item has no choice. `STALE_STATE`: not active.
- **Writes:** `sprints`, `sprint_items`, `backlog_items`, `tasks`, `task_requests`
- **Logs:** `sprint_closed`; `change_log` for every item, task and request changed
- **Notifies:** `request_cancelled` → requesters
- **Rule:** velocity = sum of `points_snapshot` where `outcome = 'accepted'`.
- **Refs:** S6.6, D65, D67, D107, D108, D112

### UC43 — Set the sprint length · تحديد مدة السبرنت
- **Actor:** Scrum Master
- **Pre:** no active sprint
- **Flow:** choose 1 to 4 weeks. It applies to the next sprint started.
- **Errors:** `SPRINT_ACTIVE`. `VALIDATION`: out of range.
- **Writes:** `projects.sprint_weeks`
- **Logs:** `sprint_length_changed`
- **Refs:** S6.7, D62, D67

### UC44 — Move my task · نقل مهمتي على اللوحة
- **Actor:** the task's assignee
- **Pre:** the item is in an active sprint
- **Flow:** `todo` → `in_progress` (set `started_at` the first time) → `in_review`.
- **Errors:** `INVALID_TRANSITION`: any other move, including the assignee moving to `done`. `SPRINT_NOT_ACTIVE`.
- **Writes:** `tasks.status`, `started_at`
- **Logs:** `change_log` `status`
- **Refs:** S6.4, D64

### UC45 — Review a colleague's task · مراجعة مهمة زميل
- **Actor:** any member of the linked team **except the assignee**. The Scrum Master too, unless they are the assignee
- **Pre:** `in_review`, in an active sprint
- **Flow (approve):** `in_review` → `done`. Apply G14.
- **Alt (return):** a required note → `in_progress`, same assignee.
- **Errors:** `CANNOT_REVIEW_OWN_TASK`. `STALE_STATE`. `VALIDATION`: return without a note.
- **Writes:** `tasks.status`, `backlog_items.status` through G14
- **Logs:** `change_log` `status`, the note as reason
- **Notifies:** on return `task_returned` → assignee; `item_ready` → lead if G14 fires
- **Refs:** S6.4, D59, D64

### UC46 — View the board · عرض لوحة Kanban
- **Actor:** company member
- **Flow:** columns from `task_statuses` where `on_board`, by `position`. Each card shows title, specialty, assignee and item. The header shows the sprint goal and days left. Filter by specialty and "my tasks".
- **Alt:** no active sprint → an empty state that says so. A task the Scrum Master took for themself is marked (D44).
- **Refs:** S6.3, D44, D52, D63

---

## 7. Task requests — the core feature

### UC47 — Request a task · طلب مهمة
- **Actor:** member of the linked team
- **Pre:** the task is `todo`, has no assignee, and its item is in the **active** sprint
- **Flow:** press request → create `task_requests` with `status = 'pending'`.
- **Alt:** a task outside the developer's specialties is allowed; the Scrum Master will see a warning (D69).
- **Errors:** `TASK_NOT_AVAILABLE`: assigned, started, or not in the active sprint. `ALREADY_REQUESTED`: a pending request by this person exists. `TASK_LIMIT_REACHED`: a limit is set and reached; the message gives the limit and the current count.
- **Writes:** `task_requests`
- **Logs:** `change_log` `request`
- **Notifies:** `request_created` → Scrum Master
- **Refs:** S7.1, D68, D69, D71, D74

### UC48 — Withdraw a request · سحب طلب معلّق
- **Actor:** the requester
- **Pre:** the request is `pending`
- **Flow:** `status = 'withdrawn'`. It leaves the Scrum Master's list.
- **Errors:** `STALE_STATE`: already decided.
- **Writes:** `task_requests`
- **Logs:** `change_log` `request`
- **Refs:** S7.3, D72

### UC49 — Drop a task · ترك مهمة
- **Actor:** the assignee
- **Pre:** the task is `todo`, `in_progress` or `in_review`
- **Flow:** give a short reason → `status = 'todo'`, `assignee_id` null. History and comments stay. It can be requested again.
- **Errors:** `VALIDATION`: no reason. `STALE_STATE`: `done` or `cancelled`.
- **Writes:** `tasks`
- **Logs:** `change_log` `status` and `assignee`, with the reason
- **Notifies:** `tasks_orphaned` → Scrum Master
- **Refs:** S7.5, D73

### UC50 — View my tasks and requests · عرض مهامي وطلباتي
- **Actor:** developer
- **Flow:** one page for all their teams in the current company: tasks assigned to them with status; their requests grouped into pending, approved, rejected (with the reason), withdrawn and cancelled.
- **Refs:** S7.8, D74

### UC51 — Approve or reject a request · الموافقة على طلب أو رفضه
- **Actor:** Scrum Master
- **Pre:** the request is `pending`; for approval, the task is still `todo` with no assignee
- **View:** requests grouped by task. For each requester: specialties, an "outside specialty" warning, open tasks across **all** their teams, and a busy warning at 2 or more tasks `in_progress`.
- **Flow (approve):** request → `approved`, set `decided_by` and `decided_at` → `tasks.assignee_id` = the requester; the status stays `todo` → every other pending request on this task → `rejected` with reason `assigned_to_colleague` and `decided_by` null.
- **Alt (reject):** a required reason → `rejected`. The other requests stay pending.
- **Alt (over the limit):** approval would exceed `task_limit` → show a warning, do not block.
- **Errors:** `STALE_STATE`: withdrawn, decided or already assigned. `VALIDATION`: reject without a reason.
- **Writes:** `task_requests`, `tasks.assignee_id`
- **Logs:** `change_log` `request` and `assignee`
- **Notifies:** `request_approved` → requester; `request_rejected` → each rejected requester, with the reason
- **Refs:** S7.2, D43, D45, D69, D70, D71, D72, D110

### UC52 — Assign a task directly · إسناد مهمة مباشرة
- **Actor:** Scrum Master
- **Pre:** the task has no assignee and is not `done` or `cancelled`; the target is a member of the linked team
- **Flow:** pick a member, or themself → set `assignee_id`, keep the status → pending requests on it → `rejected` as in UC51.
- **Alt:** the target is over `task_limit` → warn, do not block (D74).
- **Errors:** `NOT_TEAM_MEMBER`. `STALE_STATE`: already assigned, use UC53.
- **Writes:** `tasks.assignee_id`, `task_requests`
- **Logs:** `change_log` `assignee` and `request`
- **Notifies:** `task_assigned` → assignee; `request_rejected` → requesters
- **Refs:** S7.4, D26, D44, D74

### UC53 — Change or remove the assignee · تغيير مسؤول المهمة أو إزالته
- **Actor:** Scrum Master
- **Pre:** the task has an assignee and is not `done` or `cancelled`
- **Flow (change):** a required reason → new `assignee_id`, same status.
- **Alt (remove):** a required reason → `assignee_id` null, `status = 'todo'`.
- **Errors:** `NOT_TEAM_MEMBER`. `VALIDATION`: no reason.
- **Writes:** `tasks`
- **Logs:** `change_log` `assignee`, and `status` if it changed, with the reason
- **Notifies:** `task_unassigned` → previous assignee; `task_assigned` → new one
- **Refs:** S7.6, D73

### UC54 — Set the task limit · ضبط حد المهام لكل مطوّر
- **Actor:** Scrum Master
- **Flow:** set a number of 1 or more, or clear it. It affects new requests only; existing assignments stay.
- **Errors:** `VALIDATION`: below 1.
- **Writes:** `teams.task_limit`
- **Logs:** `task_limit_changed`
- **Refs:** S7.7, D71, D74

### UC55 — Comment on an item or task · التعليق على مهمة أو عنصر
- **Actor:** company member. Edit and delete: the author only
- **Flow:** write a comment on exactly one item or task. Comments show oldest first, with author and time.
- **Alt:** edit → set `edited_at`, shown as "edited". Delete → remove the row.
- **Errors:** `VALIDATION`: empty body.
- **Writes:** `comments`
- **Refs:** S5.9, D101

---

## 8. Reports and follow-up

### UC56 — View sprint reports · عرض تقارير السبرنت
- **Actor:** company member
- **Burndown:** remaining points per day = sum of `points_snapshot` of items in scope that day, minus those accepted by then (from `change_log`). The ideal line runs from the starting points to 0 on `ends_on`. Scope changes are marked with their reason. A toggle shows remaining tasks instead.
- **Velocity:** per closed sprint, planned points (items not `added_after_start`) beside accepted points; an option to separate bugs; a mark where `weeks` changed; the average of the last 3.
- **Sprint report:** goal; completion = accepted ÷ (planned + added − removed); accepted items; the rest with their `outcome`; scope changes and skipped order with reasons.
- **Alt:** no closed sprint yet → an empty state, not zeros.
- **Rule:** build from `sprint_items` and `change_log`, never from current state alone (D11). No per-developer performance report anywhere (D77).
- **Refs:** S8.1, S8.2, S8.3, D75, D76, D77, D78, D79

### UC57 — View project progress · عرض تقدم المشروع
- **Actor:** company member
- **Flow:** accepted points ÷ all estimated points in the backlog; the count of unestimated items beside it, with a note that the figure is approximate; accepted and remaining points, split into stories and bugs.
- **Alt:** nothing estimated yet → show "not estimated", not 0%.
- **Refs:** S8.4, D76

### UC58 — View an item's or task's history · عرض سجل تغييرات المهمة
- **Actor:** company member
- **Flow:** a "History" tab, newest first: who, when, field, old value, new value, reason. Null actor shows as "System".
- **Refs:** S11.1, D91

### UC59 — View the activity log · عرض سجل النشاط
- **Actor:** `ceo` (whole company), Scrum Master (rows with their `team_id`), lead (rows with their `project_id`)
- **Flow:** newest first; filter by person, action and date. The action name is translated; details appear as written.
- **Refs:** S11.3, D92, D95

### UC60 — Follow my notifications · متابعة إشعاراتي
- **Actor:** registered user
- **Flow:** a bell with the unread count → list, newest first → opening one marks it read and goes to its target. "Mark all as read" is available.
- **Scope:** the current company only, plus `invitation_received` from any company (D84).
- **Alt:** the target is gone → mark it read and say the content is no longer available.
- **Writes:** `notifications.read_at`
- **Refs:** S9.1, S9.2, D80, D82, D83, D84

### UC61 — Read the guide · قراءة الدليل وشرح الشاشة
- **Actor:** registered user
- **Flow:** open from the menu → starts at the section for the user's role, plus a short "First day" for everyone. Or press "?" on a main screen → that screen's section opens without leaving it.
- **Screens with "?":** backlog, board, task page, task requests, reports, team, project.
- **Content:** Markdown files in the repo, one per feature and language.
- **Writes:** `guide_views`, with `source_screen` null when opened from the guide itself
- **Refs:** S10.1, S10.2, D31, D85, D86, D87

### UC62 — View guide usage · عرض استخدام الدليل
- **Actor:** system admin (`users.is_system_admin`)
- **Flow:** opens per section and per screen, and the number of distinct users.
- **Refs:** S10.3, D88, D90

### UC63 — View the error log · عرض سجل الأخطاء
- **Actor:** system admin
- **Flow:** server errors grouped by `fingerprint` with a count, latest first → open one for time, path, user and stack.
- **Rule:** remove passwords, codes and tokens before saving to `error_logs`.
- **Refs:** S12.4, D99

---

## Stories without a use case

System rules and preparation work, covered elsewhere (D103):

| Story | Where it is covered |
|---|---|
| S10.4 Arabic and English | G12, on every screen |
| S11.2 Recording sensitive actions | G3 and the activity log table |
| S11.4 Protecting the logs | G10, enforced by the database |
| S12.1, S12.2, S12.3, S12.5, S12.6 | Deployment, demo data and testing; not app behaviour |
