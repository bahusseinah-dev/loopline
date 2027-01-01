import { membersResponseSchema } from '@loopline/shared';
import type { RouteDoc } from '../../docs/document.ts';
import { NOT_IN_COMPANY, SERVER_FAILED, SIGNED_IN_ERRORS } from '../../docs/errors.ts';
import { FORMER_MEMBER, MEMBERS } from '../../docs/examples.ts';

export const memberDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/api/members',
    tag: 'Members',
    summary: 'List the members of the company',
    description:
      'Everybody who is or was in the company in the header `X-Company-Id`, in one answer without pages. Every member may read it, and sees the same.\n\nSomebody who left and came back is only in `active`.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the members',
        text: 'Show `former` in a part of its own. Without a saved profile, say so and not "does not code".',
        schema: membersResponseSchema,
        examples: {
          'Two members, one who left': { active: MEMBERS, former: [FORMER_MEMBER] },
          'only you': { active: [MEMBERS[0]], former: [] },
        },
      },
    ],
    errors: [...SIGNED_IN_ERRORS, NOT_IN_COMPANY, SERVER_FAILED],
    next: '`GET /api/invitations` for the people who were invited, when `canInvite` of `GET /api/company` is `true`.',
  },
];
