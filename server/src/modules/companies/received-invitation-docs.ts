import {
  acceptInvitationResponseSchema,
  declineInvitationResponseSchema,
  openInvitationRequestSchema,
  openInvitationResponseSchema,
  receivedInvitationsResponseSchema,
} from '@loopline/shared';
import { z } from 'zod';
import type { RouteDoc } from '../../docs/document.ts';
import {
  NO_BODY,
  OTHER_SITE,
  SERVER_FAILED,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  tooMany,
  wrongFields,
  type ErrorDoc,
} from '../../docs/errors.ts';
import { COMPANY, INVITATION, OMAR, RECEIVED_INVITATION } from '../../docs/examples.ts';
import { INVITATION_VALID_DAYS } from '../../email/invitation-email.ts';

const params = z.object({
  id: z.uuid().meta({
    description:
      'The id of the invitation, from `POST /api/received-invitations/open` or `GET /api/received-invitations`.',
    example: INVITATION.id,
  }),
});

/** Why an invitation cannot be answered any more. The same for reading and answering. */
const DEAD: ErrorDoc[] = [
  {
    code: 'ALREADY_MEMBER',
    why: 'The signed-in person is in this company already. `company` says which one. Also when they pressed "Accept" twice.',
    todo: 'Say so, and offer to open `company.id`.',
    company: { id: COMPANY.id, name: COMPANY.name },
  },
  {
    code: 'INVITATION_ALREADY_ANSWERED',
    why: 'It was accepted or declined before.',
    todo: 'Say that a new invitation is needed.',
  },
  {
    code: 'INVITATION_CANCELLED',
    why: 'The company cancelled it.',
    todo: 'Say that a new invitation is needed.',
  },
  {
    code: 'INVITATION_EXPIRED',
    why: `It is over ${String(INVITATION_VALID_DAYS)} days old.`,
    todo: 'Say that a new invitation is needed.',
  },
];

const NOT_MINE: ErrorDoc = {
  code: 'NOT_FOUND',
  why: 'There is no invitation with this id to the email of the signed-in person. An invitation to somebody else gets the same answer.',
  todo: 'Load `GET /api/received-invitations` again.',
};

export const receivedInvitationDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/api/received-invitations/open',
    tag: 'Invitations',
    summary: 'Read the invitation of a link',
    description:
      'Call it when the person opens the link of the email. It changes nothing, so call it again after signing in.\n\nSomebody who is not signed in learns only what the sign-up and sign-in screens need. The message, the role and the team come after signing in with the invited email.',
    access: 'anyone',
    cookies: 'reads `loopline_session`, and works without it.',
    body: openInvitationRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the link works',
        text: '`status` says which of the two answers it is.',
        schema: openInvitationResponseSchema,
        examples: {
          'Not signed in': {
            status: 'sign_in_first',
            companyName: COMPANY.name,
            email: INVITATION.email,
            hasAccount: false,
          },
          'Signed in with the invited email': { status: 'ready', invitation: RECEIVED_INVITATION },
        },
      },
    ],
    errors: [
      wrongFields({ path: 'token', rule: 'invalid_type' }),
      TOO_LARGE,
      OTHER_SITE,
      {
        code: 'NOT_FOUND',
        why: 'No invitation has this token. The link was cut, or the invitation was sent again since: only the link in the newest email works.',
        todo: 'Say that the person should open the link of the newest email.',
      },
      ...DEAD,
      {
        code: 'INVITATION_EMAIL_MISMATCH',
        why: 'The invitation works, but somebody is signed in with another email. `invitedEmail` is the invited one.',
        todo: 'Show both emails, and offer to sign out.',
        invitedEmail: INVITATION.email,
      },
      tooMany(
        'Too many links from this network that open nothing. Links that are known do not count.',
      ),
      SERVER_FAILED,
    ],
    next: '`POST /api/auth/sign-in` or `POST /api/auth/sign-up` when nobody is signed in, and then this request again. Otherwise accept or decline.',
  },
  {
    method: 'get',
    path: '/api/received-invitations',
    tag: 'Invitations',
    summary: 'List my invitations',
    description:
      'Every invitation to the email of the signed-in person that can be answered now. Call it when `user.companyId` is `null`, before offering to create a company: the person may have signed up without the link.',
    access: 'signed-in',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the invitations',
        text: 'Show one card for each.',
        schema: receivedInvitationsResponseSchema,
        examples: { one: { invitations: [RECEIVED_INVITATION] }, none: { invitations: [] } },
      },
    ],
    errors: [...SIGNED_IN_ERRORS, SERVER_FAILED],
    next: 'Accept or decline one, or `POST /api/companies`.',
  },
  {
    method: 'post',
    path: '/api/received-invitations/:id/accept',
    params,
    tag: 'Invitations',
    summary: 'Accept an invitation',
    description:
      'Makes the signed-in person a member of the company, with the role of the invitation, and a developer in its team if there is one. The company becomes the one that opens first.\n\nIf the team was archived since, the person joins without a team.',
    access: 'signed-in',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the person is in the company',
        text: 'The company, and the person with it as `companyId`. Keep `company.id`: every request about the company needs it in `X-Company-Id`.',
        schema: acceptInvitationResponseSchema,
        examples: {
          joined: { user: OMAR, company: { ...COMPANY, role: 'employee', canInvite: false } },
        },
      },
    ],
    errors: [NO_BODY, TOO_LARGE, ...SIGNED_IN_ERRORS, OTHER_SITE, NOT_MINE, ...DEAD, SERVER_FAILED],
    next: '`PUT /api/profile` when `profileCompleted` is `false`. Otherwise `GET /api/company` with the new id.',
  },
  {
    method: 'post',
    path: '/api/received-invitations/:id/decline',
    params,
    tag: 'Invitations',
    summary: 'Decline an invitation',
    description:
      'The person does not join, and the company sees that they declined. It cannot be undone: ask the person first.',
    access: 'signed-in',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the invitation was declined',
        text: 'The answer is an empty object.',
        schema: declineInvitationResponseSchema,
        examples: { declined: {} },
      },
    ],
    errors: [NO_BODY, TOO_LARGE, ...SIGNED_IN_ERRORS, OTHER_SITE, NOT_MINE, ...DEAD, SERVER_FAILED],
    next: '`GET /api/received-invitations` for the others.',
  },
];
