# Tasks 31 and 32: promote and demote, end a membership, and leave (S2.9, S2.6, S2.7)

Status: approved by the owner on 2027-01-02, with all ten recommendations and two changes: one more sentence when a CEO ends a membership, and another Arabic message after a promotion. Both are in this file. Decisions 191–197.

## Routes

| Route | Who | Does |
|---|---|---|
| `POST /api/members/:id/promote` | CEO | employee → CEO |
| `POST /api/members/:id/demote` | CEO, also on themselves | CEO → employee |
| `POST /api/members/:id/end` | CEO | ends the membership |
| `POST /api/company/leave` | every member | ends their own membership |

All answer `{}`. `:id` is the membership. All are in `company-area.ts`.

| Case | Answer |
|---|---|
| Not in this company, or not any more | `NOT_A_MEMBER` |
| Target unknown or in another company | `NOT_FOUND` |
| An employee promotes, demotes or ends | `FORBIDDEN`, before any lock |
| Target already has the new role, or is a former member | `STALE_STATE` |
| The only CEO demotes themselves or leaves | `LAST_CEO` (409) |

## The last CEO

Every change of a role or a membership locks the company first. Then it reads the role of the actor again and counts the active CEOs, so the count cannot change before the save.

| Two CEOs at the same moment | First | Second |
|---|---|---|
| Demote each other | works | `FORBIDDEN` |
| Remove each other | works | `NOT_A_MEMBER` |
| Both demote themselves, or both leave | works | `LAST_CEO` |
| One leaves, the other demotes themselves | works | `LAST_CEO` |

## What one transaction changes

| | Promote | Demote | End or leave |
|---|---|---|---|
| Membership | `role` | `role` | `ended_at`; the role stays as "last role" |
| Invite permission | revoked | none to change | all active permissions revoked |
| Pending `ceo` invitations they sent, also expired | – | cancelled | cancelled |
| Their `employee` invitations | stay | stay | stay |
| Teams | stay | stay, also as Scrum Master | `left_at` set; the post of the Scrum Master becomes empty |
| Log | `member_promoted`, `permission_revoked` | `member_demoted`, `invitation_cancelled` for each | `membership_ended` or `membership_left`, plus `permission_revoked`, `invitation_cancelled`, `team_member_removed`, `scrum_master_changed` |

If one log row fails, nothing is saved. The part about teams is built now and tested with rows that the test adds, because no page creates teams yet. Tasks, requests, project leads, `change_log` and `tasks_orphaned` wait for their tables.

A promotion ends the permission to invite, and a later demotion does not bring it back: a CEO gives it again (D162).

**Locks:** person → company → membership of the actor → membership of the target → permission → team → email address → invitation, as before. The new actions skip person, team and address. They lock the `team_members` rows after the permission, and the invitations last, in the order of their ids. Tasks 34–36 also lock the company first when they change the members of a team.

## How fast the access ends

- The next request is refused. A change that already runs checks again after the lock. A read that already passed the check can finish once.
- An open page and other tabs change at their next request, or when their window gets the focus.

## Where the person lands

- **Leaves:** their other company opens, or "How do you want to start?". The page never shows "You are not a member" on the way. "You left Nasaq Software." is shown once on the page that opens, until a refresh.
- **Is removed:** the page "You are not a member of this company", and its button leads to the same two places.
- The account, the profile, the session, `last_company_id` and the other companies do not change.

The person is then the first of the former members, with their last role. With a new invitation they get a new membership and are only under active. Nothing old returns.

## Pages

- **"…" of an employee:** the permission, Make CEO, End membership. **Of another CEO:** Change to employee, End membership. **Of yourself:** Change to employee, Leave the company.
- **Leave** is also the last part of the profile inside a company.
- Every action has a confirmation with the drawn texts. Promote is blue, the others are red. The focus starts on Cancel and goes back to "…", or to the message when "…" is gone.
- `LAST_CEO` has its own window. "Go to members" is in it only on the profile page.

### Texts that are not drawn

| English | Arabic |
|---|---|
| Lina is now a CEO. | أصبح دور لينا الآن: مدير تنفيذي. |
| Reem is now an employee. | أصبح دور ريم الآن: موظف. |
| You are now an employee. | دورك الآن: موظف. |
| Omar's membership has ended. | انتهت عضوية عمر. |
| You left Nasaq Software. | غادرت نسق للبرمجيات. |
| Pending invitations they sent for the CEO role are cancelled. | تُلغى الدعوات المعلّقة التي أرسلها هذا الشخص بدور مدير تنفيذي. |
| Pending invitations you sent for the CEO role are cancelled. | تُلغى الدعوات المعلّقة التي أرسلتها بدور مدير تنفيذي. |
| Employee invitations they sent stay valid. You can cancel them from Invitations. | تبقى الدعوات التي أرسلها هذا الشخص بدور موظف صالحة، ويمكنك إلغاؤها من صفحة الدعوات. |

The sentences about `ceo` invitations are shown when the person is a CEO. The last one is shown when a CEO ends the membership of a CEO or of somebody with the permission to invite.

## Answers of the owner

| # | Question | Answer |
|---|---|---|
| 1 | The sprint file said that nobody returns with an invitation they sent to themselves, and D173 keeps `employee` invitations | D173 stays, the sprint file is corrected, and the confirmation says it |
| 2 | A CEO calls `/end` on themselves | It is leaving, and is logged as `membership_left` |
| 3 | UC12 and UC15 did not log `team_member_removed` | Logged for each team |
| 4 | UC16 had only `LAST_CEO` | `STALE_STATE` and `NOT_FOUND` too |
| 5 | `end-member` shows the names of teams, and the API does not send them | The line comes with task 35, the sentence about the Scrum Master with task 36 |
| 6 | The Arabic of `end-member` assumed a man | «هذا الشخص» |
| 7 | No drawing says that `ceo` invitations are cancelled | The sentences above |
| 8 | "Go to members" in `last-ceo` | Only on the profile page |
| 9 | No drawing of a message after leaving | "You left …" once |
| 10 | One branch per story, but S2.6 and S2.7 share their code | One branch and one pull request, two commits |

## Branches

`fix-table-test-timeout` from `main`, then `s2.9-change-role`, then `s2.6-end-membership`, each from the one before it. No migration. `docs/learn/members.md` comes after the owner approves the feature.
