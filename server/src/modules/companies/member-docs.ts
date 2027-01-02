import { changeMemberResponseSchema, membersResponseSchema } from '@loopline/shared';
import { z } from 'zod';
import type { RouteDoc } from '../../docs/document.ts';
import {
  NO_BODY,
  NOT_IN_COMPANY,
  OTHER_SITE,
  SERVER_FAILED,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  type ErrorDoc,
} from '../../docs/errors.ts';
import { FORMER_MEMBER, MEMBERS } from '../../docs/examples.ts';

const params = z.object({
  id: z.uuid().meta({
    description: 'The id of the membership, from `GET /api/members`. Not the id of the person.',
    example: '0197a3da-3c4d-7e5f-8a6b-7c8d9e0f1a2b',
  }),
});

/** What every change of a member can answer before it looks at the member. */
const CHANGE_ERRORS: ErrorDoc[] = [
  NO_BODY,
  TOO_LARGE,
  ...SIGNED_IN_ERRORS,
  OTHER_SITE,
  NOT_IN_COMPANY,
  {
    code: 'NOT_FOUND',
    why: 'Nobody in the company has or had a membership with this id.',
    todo: 'Load `GET /api/members` again.',
  },
  {
    code: 'FORBIDDEN',
    why: 'Only a `ceo` may do this.',
    todo: 'Load `GET /api/company` again, and show the button only to a `ceo`.',
  },
];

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
  {
    method: 'post',
    path: '/api/members/:id/allow-inviting',
    params,
    tag: 'Members',
    summary: 'Let an employee invite people',
    description:
      'From their next request on, this employee can invite others with the role `employee`, and manage the invitations that they sent. Only a `ceo` can give this.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the employee can invite people now',
        text: 'The answer is an empty object.',
        schema: changeMemberResponseSchema,
        examples: { allowed: {} },
      },
    ],
    errors: [
      ...CHANGE_ERRORS,
      {
        code: 'ALREADY_GRANTED',
        why: 'The employee has the permission already. Maybe another `ceo` was faster.',
        todo: 'Load `GET /api/members` again.',
      },
      {
        code: 'STALE_STATE',
        why: 'The person is a `ceo`, who can always invite, or is not in the company any more.',
        todo: 'Load `GET /api/members` again.',
      },
      SERVER_FAILED,
    ],
    next: '`POST /api/members/:id/stop-inviting` takes it back.',
  },
  {
    method: 'post',
    path: '/api/members/:id/stop-inviting',
    params,
    tag: 'Members',
    summary: 'Take the permission to invite away',
    description:
      'From their next request on, this employee can no longer invite, or see and change invitations. The invitations that they sent stay valid, and a `ceo` can cancel them.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the employee cannot invite people any more',
        text: 'The answer is an empty object.',
        schema: changeMemberResponseSchema,
        examples: { stopped: {} },
      },
    ],
    errors: [
      ...CHANGE_ERRORS,
      {
        code: 'STALE_STATE',
        why: 'The person does not have the permission, is a `ceo`, or is not in the company any more.',
        todo: 'Load `GET /api/members` again.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/invitations` shows a `ceo` what this person sent.',
  },
  {
    method: 'post',
    path: '/api/members/:id/promote',
    params,
    tag: 'Members',
    summary: 'Make an employee a CEO',
    description:
      'From their next request on, this person can do everything that a `ceo` can, also change or remove you. A company can have more than one `ceo`.\n\nIt ends the permission to invite, because a `ceo` can always invite. A later `demote` does not bring that permission back.\n\nTo hand the company over: promote somebody, and then demote yourself. Ask the person first.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the employee is a CEO now',
        text: 'The answer is an empty object.',
        schema: changeMemberResponseSchema,
        examples: { promoted: {} },
      },
    ],
    errors: [
      ...CHANGE_ERRORS,
      {
        code: 'STALE_STATE',
        why: 'The person is a `ceo` already, or is not in the company any more.',
        todo: 'Load `GET /api/members` again.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/members` shows the new role.',
  },
  {
    method: 'post',
    path: '/api/members/:id/demote',
    params,
    tag: 'Members',
    summary: 'Make a CEO an employee',
    description:
      'The person stays in the company and in their teams. From their next request on, they are an `employee`, without the permission to invite. A `ceo` can also do this to themselves.\n\nIt cancels the invitations for the role `ceo` that this person sent and that nobody answered. Their invitations for the role `employee` stay valid. Ask the person first.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the CEO is an employee now',
        text: 'The answer is an empty object. After demoting yourself, load `GET /api/company` again.',
        schema: changeMemberResponseSchema,
        examples: { demoted: {} },
      },
    ],
    errors: [
      ...CHANGE_ERRORS,
      {
        code: 'LAST_CEO',
        why: 'You are the only `ceo`, and a company needs one.',
        todo: 'Say that somebody else has to become a `ceo` first.',
      },
      {
        code: 'STALE_STATE',
        why: 'The person is an `employee` already, or is not in the company any more.',
        todo: 'Load `GET /api/members` again.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/members` shows the new role.',
  },
  {
    method: 'post',
    path: '/api/members/:id/end',
    params,
    tag: 'Members',
    summary: 'End the membership of a person',
    description:
      'The person cannot open the company any more, from their next request on. They keep their account and their other companies, and are in `former` of `GET /api/members` from now on. To come back they need a new invitation, and get a new membership without their old permission and teams.\n\nIt also takes away their permission to invite, takes them out of their teams, and cancels the invitations for the role `ceo` that they sent and that nobody answered. Their invitations for the role `employee` stay valid, and a `ceo` can cancel them. Ask the person who presses the button first.',
    access: 'company',
    cookies: 'needs `loopline_session`.',
    answers: [
      {
        status: 200,
        title: 'the person is not in the company any more',
        text: 'The answer is an empty object.',
        schema: changeMemberResponseSchema,
        examples: { ended: {} },
      },
    ],
    errors: [
      ...CHANGE_ERRORS,
      {
        code: 'LAST_CEO',
        why: 'It is your own membership, and you are the only `ceo`. A company needs one.',
        todo: 'Say that somebody else has to become a `ceo` first.',
      },
      {
        code: 'STALE_STATE',
        why: 'The person is not in the company any more. Maybe another `ceo` was faster.',
        todo: 'Load `GET /api/members` again.',
      },
      SERVER_FAILED,
    ],
    next: '`GET /api/members` shows the person in `former`.',
  },
];
