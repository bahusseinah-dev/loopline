# Task 28: opening and answering an invitation, the pages (S2.3, UC09)

> Status: approved by the owner on 2027-01-01, with all recommendations of section 9 and the four additions of section 8

One commit on `s2.3-answer-invitation`. No server change, no migration, no new package.

## 1. Routes and components

| Address | Who | Page |
|---|---|---|
| `/invitations` (`#token` in the email) | anyone | Reads the link and shows its state |
| `/invitations/:id` | signed in | The same invitation, opened from the choice page |

**New, in `web/src/features/companies/`:** the two pages, one shared invitation card with Accept and Decline, the decline dialog, one component for all the message pages, and the hooks for the four requests.

**Reused:** the sign-up, sign-in, code and password-reset pages, `AppLayout`, `ErrorBox`, `LoadStatus`, `firstPageFor`, and "Go to my home page" of the "not a member" page. The dialog comes from `radix-ui`.

**Changed:** `api.ts` (the new addresses, `invitedEmail` and `company` of an error), `form-state.ts`, the start page and the welcome page.

## 2. How the invitation survives

1. The page reads the token after `#`, keeps it in `sessionStorage`, and at once replaces the address with `/invitations`. No request is sent before that.
2. The token is sent only in the body of `POST /api/received-invitations/open`.
3. A visitor goes to sign-in or sign-up. The router's state gets the email and a mark, `invited`, but not the token.
4. Every step passes the mark on: sign-up, its code, sign-in, the new-device code, password reset, and the links between them. All of them survive a reload.
5. After signing in, a kept invitation comes before every other first page.

If the tab is closed, the link in the email still works, and `/start` shows the invitation without it.

**When the token is removed** (addition 1):

| Moment | Token |
|---|---|
| Sign-up, sign-in, codes, password reset, reload, an ended session | Stays |
| "Sign out" on the page about another email | Stays |
| Accepted or declined | Removed |
| Expired, cancelled, answered, unknown, already a member | Removed. The message stays on the page after a reload, without a request |
| "My home page" on the page about another email | Removed |
| "Sign out" in the account menu | Removed |

**Why `sessionStorage` and not the router's state:** sign-up stays in the history behind the code page, with its own copy of the state. No code can change an older entry of the history, so Back would use the token again. In one place, removing it once is enough. It belongs to one tab and ends with it.

What stays: the browser's own history remembers the address that was clicked. The token alone cannot accept anything.

## 3. States of the link

| Answer | Page | Button |
|---|---|---|
| Visitor, the email has an account | Sign-in with the blue box | |
| Visitor, the email has no account | Sign-up with the blue box | |
| Ready | The invitation | Accept, Decline |
| `NOT_FOUND`, or no token | "This invitation link does not work" | Go to my home page |
| `INVITATION_EXPIRED`, `INVITATION_CANCELLED`, `INVITATION_ALREADY_ANSWERED` | One page each | Go to my home page |
| `ALREADY_MEMBER` | "You are already a member of …" | Open the company |
| `INVITATION_EMAIL_MISMATCH` | Both emails | Sign out, My home page |
| Too many attempts, no connection | The existing error | Try again |

A visitor with a dead link sees "Sign in" instead of "Go to my home page".

- **Another email:** after "Sign out", the link is read again as a visitor, so the right form opens with the invited email filled in.
- **Changed while the page was open:** Accept and Decline show the same message pages.
- **The session ended:** sign-in opens, and the invitation is kept.
- **Another person signed in from another tab:** nothing is saved. The page is built again for them, with a message.
- **The answer was lost:** pressing Accept again shows "already a member".

## 4. After the answer

**Accept:** the profile step if it is missing, then the welcome page of the new company.

**Decline** (addition 2): the page "Invitation declined" opens. "Go to my home page" then leads to:

| The person | Lands on |
|---|---|
| Without a company | `/start`. Other waiting invitations are shown there first |
| With another company | The welcome page of that company |
| With another company, and without a saved profile | The profile step, then that company |

## 5. Choice and welcome

- **Choice page:** one card for each waiting invitation, then "Or start something new" and "Create a company". With none, the page stays as it is, with the new text "Someone in the company sends you the invitation". If the list cannot load, "Create a company" still works.
- **Welcome:** a `ceo` reads "You are a CEO of this company." An employee reads "You are a member of this company." No cards yet, because their sections do not exist.

## 6. Texts, guide, accessibility, phone

- Texts are copied from the drawings in both languages. New ones: "You have invitations", "Less than a day", "Another person signed in…", "Accepting…" and "Declining…".
- A new guide page `invitation.md` in both languages. `company.md` no longer says that invitations are not available.
- The focus moves to the title of a message page. The dialog starts on "Go back", and Escape closes it. Names and emails keep their own direction. The message is plain text with its line breaks.
- One column at 390px. Long names and emails wrap.

## 7. Tests

**Page tests:** every row of sections 2, 3 and 4, both languages, a reload at each step, the token never in the address or in another request, a double click, the choice page with 0, 1 and 2 invitations, and a list that fails.

**Browser tests**, with the link read from Mailpit:

1. In Arabic and English: a new person opens the link, signs up, reloads on the way, enters the code, accepts, saves the profile and sees the welcome page.
2. Somebody with an account, on a new device, invited as `ceo`.
3. Signed in with another email: signs out, and continues with the right one.
4. Declines from the choice page without the link. The link then says "already answered".
5. The invitation page at 390px, without sideways scrolling.

The invitation is sent through the API, because its page comes in task 27. An invitation with a team is proven by page and server tests, because teams cannot be created before task 34.

**Broken on purpose at the end:** the token leaving the address, the token kept through each step, the wrong person signed in, the double click. A test has to fail each time.

## 8. The additions of the owner

1. The token is removed when it is not needed any more: section 2.
2. Where somebody lands after declining: section 4.
3. The notification inside the app about an invitation is **S9.2** ("notification events"). S9.3 is about emails. UC09 names S9.2.
4. **No collision with task 27.** Its pages are inside a company, so they are under `/companies/<id>/…` (D150), and the list is a tab of "Members". `/invitations` and `/invitations/:id` are at the top, only for the person who was invited. On the server the two are apart too: `/api/invitations` and `/api/received-invitations`.

## 9. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Who sees invitations without the link? | Only somebody without a company, as in the drawings. Others use the email, and later the notification of S9.2 |
| 2 | The team on the welcome page | Not now. It comes with the team card in task 34 |
| 3 | "Teams and projects will appear here…" | Stays until task 34 |
| 4 | The button of a dead link for a visitor | "Sign in" |
| 5 | Can the invited email be edited in the forms? | Yes. A wrong one leads to the page about another email |
| 6 | An invitation opened from the choice page is not valid any more after a reload | Back to `/start` |
| 7 | The guide | Its own page (D85) |
