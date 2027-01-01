# Tasks 29 and 30: the members of a company, and the permission to invite (S2.5, S2.10)

Status: approved by the owner on 2027-01-01, with all eight recommendations and two changes: each branch starts from the one before it, without waiting for merges, and there is one learning note for the whole members feature after task 32.

## Task 29: the list of members (S2.5)

**Route:** `GET /api/members`, for every active member, in `company-area.ts`.

- `active`: membership id, name, email, role, specialties, whether the profile is saved, `canInvite` (the permission only, so false for a CEO), and `isYou`.
- `former`: membership id, name, email, last role, `endedAt`.

**Page:** `/companies/<id>/members`, for every member.

- The menu link "Invitations" becomes "Members", and every member sees it. It stays blue on the invitations and invite pages.
- "Members | Invitations" are two links with `aria-current`, shown only to people who may invite. So is "Invite a person".
- `/members/invitations` and `/members/invite` keep their addresses and their guard. The heading on both tabs is "Members".
- An employee without the permission sees the list and "Everyone who works at Nasaq."
- A table from 1024px, cards below, as for invitations (D185). Names and emails keep their own text direction.

## Task 30: the permission to invite (S2.10)

**Routes:** `POST /api/members/:id/allow-inviting` and `POST /api/members/:id/stop-inviting`, where `:id` is the membership. CEO only.

**Button:** in the "…" menu of an employee, without a confirmation. A green message says what happened, and a screen reader reads it. Focus returns to the "…" button, whose label includes the person's name.

| Case | Answer |
|---|---|
| An employee gives it to anyone, also themselves | `FORBIDDEN` |
| The target is a CEO, also yourself | `STALE_STATE` |
| A former member | `STALE_STATE` |
| A member of another company | `NOT_FOUND` |
| Two CEOs give it at once | One succeeds, the other gets `ALREADY_GRANTED` |
| Two CEOs take it away at once | One succeeds, the other gets `STALE_STATE` |

After `ALREADY_GRANTED` or `STALE_STATE`, the page loads the list again and says that it changed.

- **Saved:** giving adds a `permission_grants` row. Taking away fills `revoked_by` and `revoked_at`, and never deletes.
- **Log:** `permission_granted` or `permission_revoked`, with who did it, the target membership and `{ permission: 'invite_members' }`, in the same transaction.
- **Their invitations:** they stay valid, and a CEO manages them (D159). If the person gets the permission back in the same membership, they see them again (D178).
- **How fast:** from the next request. An open page changes at its next refused request, or when its window gets focus again.
- **Locks:** company → the CEO's membership → the target's membership → grant. The CEO's role is checked again after the locks.

**Migration:** none for either task.

## New texts of task 30

| English | Arabic |
|---|---|
| Allow inviting people | السماح بدعوة أشخاص |
| Stop allowing invitations | إيقاف السماح بالدعوة |
| Omar can no longer invite people. Invitations already sent stay valid. | لم يعد بإمكان عمر دعوة أشخاص. الدعوات المرسلة تبقى صالحة. |
| Omar can already invite people. | يستطيع عمر دعوة أشخاص من قبل. |
| This member has changed. The list is now up to date. | تغيّرت بيانات هذا العضو، والقائمة الآن محدّثة. |

**Guide, in both languages:** a new "Members" page. `invite.md` and `company.md` change because the menu link changes.

## Tests

- **Server:** who sees what, former members, every row of the table above, isolation, a failed log saving nothing, and giving or taking away at the same moment as an invitation.
- **Pages:** both languages, tabs with and without the permission, the menu by keyboard, every error, and a different person signed in.
- **Browser, task 29:** the list in both directions and at 390px, without sideways scrolling.
- **Browser, task 30:** a CEO gives Omar the permission, and Omar invites Lina. The CEO takes it away while Omar's page is open, and Omar's next click is refused. Lina's link still works.

## Decisions of the owner

| # | Question | Answer |
|---|---|---|
| 1 | The phone drawing has no last role for former members, but UC11 requires it | Show it |
| 2 | "…" is drawn on every row, but in task 30 a CEO's row has no action | Only where there is an action |
| 3 | No order is written | Active: the oldest membership first. Former: the latest to leave first |
| 4 | Somebody left and came back | Only under active. If they left twice, one former row, the latest |
| 5 | A member has not saved a profile yet | "Profile not completed" / «لم يكمل الملف الشخصي», not "Does not code" |
| 6 | The drawing shows "Full-stack", but the list has separate specialties | "Full-stack" in place of frontend and backend, and any others beside it |
| 7 | Taking the permission away has no drawn text | The texts above |
| 8 | The drawn menu also has the company switcher and Teams | They come with tasks 33 and 34 |

## Branches

`s2.5-member-list` from `s2.4-manage-invitations`, then `s2.10-invite-permission` from `s2.5-member-list`. One commit per task, and one pull request per story. Nothing of these two is pushed before the owner says so.
