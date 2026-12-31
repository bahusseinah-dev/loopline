import { healthResponseSchema } from '@loopline/shared';
import type { RouteDoc } from './docs/document.ts';

export const healthDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/health',
    tag: 'Health',
    summary: 'Check the server (not for the app)',
    description:
      'Says whether the server works and reaches its database. It is for the people and programs that watch the server. **The app does not need it:** when something is wrong, every other request answers with an error of its own.',
    access: 'anyone',
    cookies: 'none.',
    answers: [
      {
        status: 200,
        title: 'everything works',
        text: 'The server is ready.',
        schema: healthResponseSchema,
        examples: { ok: { status: 'ok', database: 'ok' } },
      },
      {
        status: 503,
        title: 'the database does not answer',
        text: 'The server runs, but most other requests fail now. This answer does **not** have the shape of an error: there is no `code`.',
        schema: healthResponseSchema,
        examples: { error: { status: 'error', database: 'error' } },
      },
    ],
    errors: [],
    next: 'Nothing.',
  },
];
