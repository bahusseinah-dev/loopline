import { createInvitationRequestSchema, invitationResponseSchema } from '@loopline/shared';
import type { RouteDoc } from '../../docs/document.ts';
import {
  NOT_IN_COMPANY,
  SERVER_FAILED,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  tooMany,
  wrongFields,
} from '../../docs/errors.ts';
import { INVITATION } from '../../docs/examples.ts';
import { INVITATION_VALID_DAYS } from '../../email/invitation-email.ts';

const DAYS = String(INVITATION_VALID_DAYS);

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
        todo: 'Say so. Do not send the form again: the answer would be `INVITATION_PENDING`.',
      },
      SERVER_FAILED,
    ],
    next: 'Nothing for the person who invites. The list, cancelling and sending again will be added here when they are built. The invited person continues with `POST /api/received-invitations/open`.',
  },
];
