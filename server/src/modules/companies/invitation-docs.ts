import {
  cancelInvitationResponseSchema,
  createInvitationRequestSchema,
  invitationResponseSchema,
  sentInvitationsResponseSchema,
} from '@loopline/shared';
import { z } from 'zod';
import type { RouteDoc } from '../../docs/document.ts';
import {
  NO_BODY,
  NOT_IN_COMPANY,
  OTHER_SITE,
  SERVER_FAILED,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  tooMany,
  wrongFields,
  type ErrorDoc,
} from '../../docs/errors.ts';
import { INVITATION, SENT_INVITATION } from '../../docs/examples.ts';
import { INVITATION_VALID_DAYS } from '../../email/invitation-email.ts';

const DAYS = String(INVITATION_VALID_DAYS);

const params = z.object({
  id: z.uuid().meta({
    description: 'The id of the invitation, from `GET /api/invitations`.',
    example: INVITATION.id,
  }),
});

const NOT_HERE: ErrorDoc = {
  code: 'NOT_FOUND',
  why: 'There is no invitation with this id in the company.',
  todo: 'Load `GET /api/invitations` again.',
};

const OVER: ErrorDoc = {
  code: 'STALE_STATE',
  why: 'It was accepted, declined or cancelled already. Nothing was changed.',
  todo: 'Load `GET /api/invitations` again, and show its new status.',
};

export const invitationDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/api/invitations',
    tag: 'Invitations',
    summary: 'Invite a person',
    description: `Invites somebody to the company in the header \`X-Company-Id\`, and sends them an email with a link that works for ${DAYS} days. The permission is checked before the fields.\n\n| Who | Role | Team |\n|---|---|---|\n| A \`ceo\` | \`employee\` or \`ceo\` | Every active team |\n| An employee with the permission to invite | \`employee\` only | Only a team where they are the Scrum Master |\n\nAn invitation that is over ${DAYS} days old is replaced: the new role, team and message count, and the old link stops working.`,
    access: 'company',
    cookies: 'needs `loopline_session`.',
    body: createInvitationRequestSchema,
    answers: [
      {
        status: 201,
        title: 'the invitation was sent',
        text: 'The invitation. It does not say whether the email has an account.',
        schema: invitationResponseSchema,
        examples: { sent: INVITATION },
      },
    ],
    errors: [
      wrongFields(
        { path: 'teamId', rule: 'archived' },
        'The rule `archived` means that the team is archived.',
      ),
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      NOT_IN_COMPANY,
      {
        code: 'FORBIDDEN',
        why: 'The person may not invite, may not give the role `ceo`, or is not the Scrum Master of this team. Also when the request came from another website.',
        todo: 'Show "Invite a person" only to people who may use it, and only the roles and teams in the table above. A native app should not send the headers `Origin` or `Sec-Fetch-Site`.',
      },
      {
        code: 'NOT_FOUND',
        why: 'There is no team with this `teamId` in the company.',
        todo: 'Load the teams again.',
      },
      {
        code: 'ALREADY_MEMBER',
        why: 'Somebody with this email is in the company already.',
        todo: 'Say it next to the email.',
      },
      {
        code: 'INVITATION_PENDING',
        why: 'This email has an invitation from this company that still works.',
        todo: 'Say it next to the email.',
      },
      tooMany(
        'Too many invitations in the last 24 hours, from this person, from this company or to this email. Nothing was sent.',
      ),
      {
        code: 'EMAIL_FAILED',
        why: 'The invitation is saved, but its email could not be sent.',
        todo: 'Say so, and offer `POST /api/invitations/:id/resend`. Do not send the form again: the answer would be `INVITATION_PENDING`.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/invitations` for the list. The invited person continues with `POST /api/received-invitations/open`.',
  },
  {
    method: 'get',
    path: '/api/invitations',
    tag: 'Invitations',
    summary: 'List the sent invitations',
    description:
      'Everything that was sent from this company, in one answer without pages.\n\n| Who | Sees |\n|---|---|\n| A `ceo` | All invitations of the company |\n| An employee with the permission to invite | Only those that they sent |',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the invitations',
        text: 'Show `pending` and `expired` together, and the others as past invitations.',
        schema: sentInvitationsResponseSchema,
        examples: {
          'One waiting, one over': {
            invitations: [
              SENT_INVITATION,
              {
                ...SENT_INVITATION,
                id: '0197a3d1-2e4f-7a6b-8c1d-9e0f1a2b3c4d',
                email: 'lina@example.com',
                status: 'declined',
                expiresAt: '2027-01-04T09:30:00.000Z',
                endedAt: '2026-12-29T14:05:00.000Z',
              },
            ],
          },
          none: { invitations: [] },
        },
      },
    ],
    errors: [
      ...SIGNED_IN_ERRORS,
      NOT_IN_COMPANY,
      {
        code: 'FORBIDDEN',
        why: 'The person may not invite. Also right after the permission was taken away.',
        todo: 'Hide the list. Show it only to people who may invite.',
      },
      SERVER_FAILED,
    ],
    next: '`POST /api/invitations/:id/resend` or `POST /api/invitations/:id/cancel`.',
  },
  {
    method: 'post',
    path: '/api/invitations/:id/cancel',
    params,
    tag: 'Invitations',
    summary: 'Cancel an invitation',
    description:
      'The link in the email stops working at once. For `pending` and `expired` invitations. It cannot be undone, but a new invitation can be sent to the same email.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the invitation was cancelled',
        text: 'The answer is an empty object.',
        schema: cancelInvitationResponseSchema,
        examples: { cancelled: {} },
      },
    ],
    errors: [
      NO_BODY,
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      NOT_IN_COMPANY,
      NOT_HERE,
      {
        code: 'FORBIDDEN',
        why: 'The person may not invite, or somebody else sent this invitation. A `ceo` can cancel every one.',
        todo: 'Load `GET /api/invitations` again.',
      },
      OVER,
      SERVER_FAILED,
    ],
    next: '`GET /api/invitations`, or `POST /api/invitations` for a new one.',
  },
  {
    method: 'post',
    path: '/api/invitations/:id/resend',
    params,
    tag: 'Invitations',
    summary: 'Send an invitation again',
    description: `Sends a new link that works for ${DAYS} days, and the old link stops working. For \`pending\` and \`expired\` invitations. The role, the team and the message stay the same.\n\nThe email still names the person who invited first. If they left the company, it names the \`ceo\` who sends it now.`,
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'a new link was sent',
        text: 'The invitation, with its new `expiresAt`.',
        schema: invitationResponseSchema,
        examples: { sent: INVITATION },
      },
    ],
    errors: [
      NO_BODY,
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      NOT_IN_COMPANY,
      NOT_HERE,
      {
        code: 'FORBIDDEN',
        why: 'The person may not invite, somebody else sent this invitation, or they could not send it today: it has the role `ceo`, or a team where they are not the Scrum Master any more. A `ceo` can send every one again.',
        todo: 'Load `GET /api/invitations` again. A `ceo` can still send it.',
      },
      OVER,
      tooMany(
        'Too many invitations in the last 24 hours, from this person, from this company or to this email. Sending again counts too. Nothing was sent, and the old link still works.',
      ),
      {
        code: 'EMAIL_FAILED',
        why: 'The email could not be sent. The old link does not work any more.',
        todo: 'Say so, and offer to send it again.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/invitations`.',
  },
];
