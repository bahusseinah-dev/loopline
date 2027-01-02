import {
  changeMemberResponseSchema,
  companyResponseSchema,
  createCompanyRequestSchema,
  createCompanyResponseSchema,
} from '@loopline/shared';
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
} from '../../docs/errors.ts';
import { COMPANY, USER_WITH_COMPANY } from '../../docs/examples.ts';

export const companyDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/api/companies',
    tag: 'Companies',
    summary: 'Create a company',
    description:
      'Creates a company, and makes the signed-in person its `ceo`. Call it when `user.companyId` is `null`, or when the person wants another company. The new company becomes the one that opens first.\n\nSending the same name again within one minute creates nothing new and answers with the company that was just created. So after a lost connection it is safe to try once more.',
    access: 'signed-in',
    cookies: 'needs `loopline_session`.',
    body: createCompanyRequestSchema,
    answers: [
      {
        status: 201,
        title: 'the company was created',
        text: 'The company, and the person with it as `companyId`. Keep `company.id`: every request about the company needs it in `X-Company-Id`.',
        schema: createCompanyResponseSchema,
        examples: { created: { user: USER_WITH_COMPANY, company: COMPANY } },
      },
    ],
    errors: [
      wrongFields({ path: 'name', rule: 'too_small' }),
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      tooMany('This person created too many companies in the last 24 hours. Nothing was created.'),
      SERVER_FAILED,
    ],
    next: '`PUT /api/profile` when `profileCompleted` is `false`. Otherwise `GET /api/company` with the new id.',
  },
  {
    method: 'get',
    path: '/api/company',
    tag: 'Companies',
    summary: 'Read the current company',
    description:
      'Returns the company in the header `X-Company-Id`, and what the signed-in person is and may do in it. Call it when the app opens a company, and again after a `FORBIDDEN`: the permission can be taken away at any time.\n\nThe server checks on every request that the person is still in the company, so the app does not have to.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the company',
        text: 'Show the name, and use `role` and `canInvite` to decide what to offer. Without `canInvite`, every request under `/api/invitations` answers `FORBIDDEN`. The server checks the permission again in any case.',
        schema: companyResponseSchema,
        examples: { company: COMPANY },
      },
    ],
    errors: [...SIGNED_IN_ERRORS, NOT_IN_COMPANY, SERVER_FAILED],
    next: '`GET /api/invitations` when `canInvite` is `true`. Teams, projects and tasks will be added here when they are built.',
  },
  {
    method: 'post',
    path: '/api/company/leave',
    tag: 'Companies',
    summary: 'Leave the current company',
    description:
      'Ends the membership of the signed-in person in the company of `X-Company-Id`. Every member can do it. They keep their account, stay signed in, and keep their other companies. To come back they need a new invitation.\n\nIt does the same as `POST /api/members/:id/end`: the permission to invite ends, they leave their teams, and the invitations for the role `ceo` that they sent and that nobody answered are cancelled. Ask the person before you send it.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the person is not in the company any more',
        text: 'The answer is an empty object. Forget everything that you loaded for this company.',
        schema: changeMemberResponseSchema,
        examples: { left: {} },
      },
    ],
    errors: [
      NO_BODY,
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      NOT_IN_COMPANY,
      {
        code: 'LAST_CEO',
        why: 'The person is the only `ceo`. A company needs one.',
        todo: 'Say that somebody else has to become a `ceo` first, with `POST /api/members/:id/promote`.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/auth/me`. Open the company in `companyId`, or the page for somebody without a company when it is `null`.',
  },
];
