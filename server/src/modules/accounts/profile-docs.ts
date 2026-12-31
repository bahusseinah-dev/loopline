import { profileResponseSchema, saveProfileRequestSchema } from '@loopline/shared';
import type { RouteDoc } from '../../docs/document.ts';
import {
  OTHER_SITE,
  SERVER_FAILED,
  SIGNED_IN_ERRORS,
  TOO_LARGE,
  wrongFields,
} from '../../docs/errors.ts';
import { READY_USER, USER_WITH_COMPANY } from '../../docs/examples.ts';

const COOKIES = 'needs `loopline_session`.';

export const profileDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/api/profile',
    tag: 'Profile',
    summary: 'Read my profile',
    description:
      'Returns the signed-in person with their specialties. Call it when the profile screen opens. `GET /api/auth/me` returns the same person without the specialties.',
    access: 'signed-in',
    cookies: COOKIES,
    answers: [
      {
        status: 200,
        title: 'the profile',
        text: 'Fill the form with it. When `profileCompleted` is `false`, choose nothing for the person: they were not asked yet.',
        schema: profileResponseSchema,
        examples: {
          'A saved profile': { user: READY_USER, specialties: ['frontend', 'mobile'] },
          'Not asked yet': { user: USER_WITH_COMPANY, specialties: [] },
        },
      },
    ],
    errors: [...SIGNED_IN_ERRORS, SERVER_FAILED],
    next: '`PUT /api/profile` when the person saves the form.',
  },
  {
    method: 'put',
    path: '/api/profile',
    tag: 'Profile',
    summary: 'Save my profile',
    description:
      'Saves the name and all specialties of the signed-in person. Call it when they save the profile form. A new person does this right after creating their first company.\n\nIt **replaces** the specialties: one that is not in the list is removed. To change only the name, send the current specialties too. The email cannot be changed here.',
    access: 'signed-in',
    cookies: COOKIES,
    body: saveProfileRequestSchema,
    answers: [
      {
        status: 200,
        title: 'the profile was saved',
        text: 'The profile as it is now. `profileCompleted` is `true` from the first time on.',
        schema: profileResponseSchema,
        examples: { saved: { user: READY_USER, specialties: ['frontend', 'mobile'] } },
      },
    ],
    errors: [
      wrongFields(
        { path: 'specialties', rule: 'invalid_type' },
        'For one wrong specialty, `path` has its place in the list: `specialties.0`.',
      ),
      TOO_LARGE,
      ...SIGNED_IN_ERRORS,
      OTHER_SITE,
      SERVER_FAILED,
    ],
    next: 'For a new person, open their company with `GET /api/company`. Otherwise nothing.',
  },
];
