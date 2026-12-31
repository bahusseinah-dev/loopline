# Task 27: the pages to invite people and to follow invitations (S2.2, S2.4)

Status: approved by the owner on 2027-01-01, with all nine recommendations and one change (question 7).

## Pages and files

| Address | Page |
|---|---|
| `/companies/<id>/members/invitations` | The list of invitations |
| `/companies/<id>/members/invite` | The form |

- New: the two pages, the hooks for their requests, a text area field, a green success box, a status badge and one helper that counts calendar days.
- Reused: `RequireCompany`, `FormField`, `SubmitButton`, `ErrorBox`, `LoadStatus`, `useUserChanged`. The layout of the "Decline" dialog moves from `invitation-card.tsx` to a shared component.
- `canInvite` is added to `GET /api/company`, so it is also in the answers to creating a company and accepting an invitation. It is true for a CEO, and for a member with an active `invite_members` permission. No migration.
- The sidebar and the phone menu show "Invitations" only with `canInvite`. The link stays blue on both pages.
- The permission is taken away while a page is open: the next request answers `FORBIDDEN`, the page loads the company again, the link disappears and "You cannot invite people to this company" opens. Opening an address without the permission shows the same page.

## The form

- A CEO sees email, role (two cards, Employee chosen) and message. An employee sees email and message, with "They will join as an employee."
- The message has at most 1,000 characters. A longer one gets an error under the field; nothing is cut silently.
- After sending, the list opens with a green message. Back does not open the form again, and the message is gone after a reload.
- A double click sends once. "Cancel" returns to the list.

| Answer | What the page does |
|---|---|
| `ALREADY_MEMBER`, `INVITATION_PENDING` | Error under the email. The typed text stays |
| `TOO_MANY_ATTEMPTS` | Error box with the waiting time |
| `EMAIL_FAILED` | The list opens with a red message, and "Resend" is there |
| `FORBIDDEN`, permission lost | The "cannot invite" page |
| `FORBIDDEN`, a CEO became an employee who may invite | The form without the role. Email and message stay |
| No connection | "Something went wrong". The typed text stays |
| Another person signed in | Nothing is sent, and the existing message appears |

## The list

- Two sections: "Waiting for an answer" (pending and expired) and "Past invitations" (accepted, declined, cancelled). An empty section is hidden. No invitations at all: the drawn empty box.
- A CEO sees all, with "Invited by". An employee sees only their own, without that column.
- "Cancel" asks first: focus starts on "Go back", and Escape closes. "Resend" does not ask, shows "Sending…", then a green message.
- `STALE_STATE` and `NOT_FOUND`: the list loads again and says that the invitation changed.
- `FORBIDDEN` on "Resend" while still allowed to invite: "You can no longer send this invitation. A CEO can."
- On a phone: cards instead of a table, and no sideways scrolling.
- Accessibility: a real table with headers, each button names its email, the focus moves to the message after an action, and the status is always a word.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | How does the page know who may invite? | `canInvite` in `GET /api/company` |
| 2 | The team field | Built in task 34 with its route. The team criterion of S2.2 stays open until then |
| 3 | The name before the "Members" page exists | "Invitations", in the menu and as the title. Task 29 makes it a tab of "Members"; the address stays |
| 4 | `INVITATION_PENDING` for an employee, who may not see that invitation | "If you did not send it, ask a CEO." A CEO keeps the drawn text |
| 5 | A failed resend | Its own text: the old link no longer works either |
| 6 | Cancelling an expired invitation | Its own text in the dialog |
| 7 | Counting the days | **Changed by the owner.** The inviter and the invited person see the same number. One shared helper counts calendar days in the reader's time zone, in the list, on the invitation page and on the choice card. A new invitation shows 7 days in all three, and the last day shows "today" |
| 8 | A failed email after a reload | Not shown. Accepted for now: it would need a migration |
| 9 | The card "Invite a person" on the welcome page of a CEO | Added now. The other cards wait for their pages |

## New texts

| English | Arabic |
|---|---|
| Use 1,000 characters or fewer. | استخدم 1000 محرف أو أقل. |
| You cannot invite people to this company. A CEO can give you the permission. | لا يمكنك دعوة أشخاص إلى هذه الشركة. يستطيع المدير التنفيذي منحك الصلاحية. |
| An invitation to this email is already waiting for an answer. If you did not send it, ask a CEO. | توجد دعوة بانتظار الرد لهذا الإيميل. إذا لم ترسلها أنت، فاسأل المدير التنفيذي. |
| We could not send the email to …, and the old link no longer works. Choose "Resend" in a moment. | تعذّر إرسال الإيميل إلى …، والرابط القديم لم يعد يعمل. اضغط «إعادة الإرسال» بعد قليل. |
| The link sent to … has already expired. The invitation moves to past invitations. | انتهت صلاحية الرابط الذي وصل إلى …. ستنتقل الدعوة إلى الدعوات السابقة. |
| This invitation has changed. The list is up to date now. | تغيّرت هذه الدعوة، والقائمة الآن محدّثة. |
| You can no longer send this invitation. A CEO can. | لم يعد بإمكانك إرسال هذه الدعوة. يستطيع المدير التنفيذي إرسالها. |
| Invitation to … cancelled. | أُلغيت الدعوة المرسلة إلى … |
| Sending… | جارٍ الإرسال… |
| Expires today, Expired today, Expired yesterday | تنتهي اليوم، انتهت اليوم، انتهت أمس |

## Guide

A new page `invite.md` in both languages. `company.md` gets the new link and the card, and `invitation.md` anything about days that no longer fits.

## Tests

- Server: `canInvite` for a CEO, with the permission, without it, after it was taken away, and with a permission in another company only.
- Pages: every row and state, both languages, double clicks, a reload after the message, and the permission lost while each page is open.
- Browser, both languages: invite on the page, open the email, sign up, accept, and the CEO sees "Accepted". Also: resend (the old link is dead, the new one works), cancel (the link says so), and Arabic at phone width with a very long email.
- Not in the browser tests: an employee who may invite, because the app cannot give the permission before task 30, and a failed email. Both are in the page tests.
