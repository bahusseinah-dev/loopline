import {
  COMPANY_ID_HEADER,
  errorResponseSchema,
  SUPPORTED_LOCALES,
  USER_ID_HEADER,
  type ErrorCode,
} from '@loopline/shared';
import { Router, type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import type { Db } from '../db/client.ts';
import { createAuthRouter } from '../modules/accounts/auth-routes.ts';
import { createProfileRouter } from '../modules/accounts/profile-routes.ts';
import type { SessionService } from '../modules/accounts/session-service.ts';
import { createCompanyArea } from '../modules/companies/company-area.ts';
import { createCompaniesRouter } from '../modules/companies/company-routes.ts';
import { createCompanyService } from '../modules/companies/company-service.ts';
import { createReceivedInvitationRouter } from '../modules/companies/received-invitation-routes.ts';
import { createMemoryLogger } from '../test-utils.ts';
import { createDocsRouter, ROUTE_DOCS } from './docs-router.ts';
import { bodyExample, buildDocument, errorExample, fieldsOf, statusOf } from './document.ts';
import { NEW_USER } from './examples.ts';
import { findRoutes } from './find-routes.ts';

/** The real routes. The services behind them do nothing: only the checks before them matter. */
function buildApp(options: { extraRouter?: Router; docsRouter?: Router } = {}): Express {
  const missing = {} as never;
  const sessions = {
    requireSessionUser: () => Promise.resolve({ ...NEW_USER, profileCompletedAt: null }),
  } as unknown as SessionService;
  // Real, because it is what answers NOT_A_MEMBER. It looks at the header before the database.
  const companies = createCompanyService({ db: missing as Db });
  return createApp({
    logger: createMemoryLogger().logger,
    checkDatabase: () => Promise.resolve(),
    authRouter: createAuthRouter({
      signUp: missing,
      signIn: missing,
      passwordReset: missing,
      passwordChange: missing,
      sessions,
      secureCookies: false,
    }),
    profileRouter: createProfileRouter({ profiles: missing, sessions }),
    companiesRouter: createCompaniesRouter({ companies, sessions }),
    receivedInvitationsRouter: createReceivedInvitationRouter({
      receivedInvitations: missing,
      sessions,
    }),
    companyArea: createCompanyArea({
      companies,
      invitations: missing,
      members: missing,
      sessions,
    }),
    ...options,
  });
}

const nameOf = ({ method, path }: { method: string; path: string }) =>
  `${method.toUpperCase()} ${path}`;

const HOW = 'Describe it in the *-docs.ts file of its area (see docs/document.ts), or remove it.';

function undocumented(routes: { method: string; path: string }[]): string[] {
  const documented = new Set(ROUTE_DOCS.map(nameOf));
  return routes.map(nameOf).filter((name) => !documented.has(name));
}

describe('the routes of the app and of the documentation', () => {
  const { app, routes } = findRoutes(buildApp);

  // If Express changes inside, the search may find nothing, and every other check would pass.
  it('finds routes at every depth', () => {
    expect(routes.map(nameOf)).toEqual(
      expect.arrayContaining(['GET /health', 'POST /api/auth/sign-up/verify', 'GET /api/company']),
    );
  });

  it('has documentation for every route', () => {
    expect(undocumented(routes), `These routes have no documentation. ${HOW}`).toEqual([]);
  });

  it('notices a route without documentation', () => {
    const extraRouter = Router();
    extraRouter.get('/api/forgotten', (_req, res) => {
      res.json({});
    });

    const found = findRoutes(() => buildApp({ extraRouter }));

    expect(undocumented(found.routes)).toContain('GET /api/forgotten');
  });

  it('documents no route twice, and none that does not exist', () => {
    const names = routes.map(nameOf);
    const documented = ROUTE_DOCS.map(nameOf);

    expect(documented.filter((name) => !names.includes(name)), 'Not in the code').toEqual([]);
    expect(documented).toHaveLength(new Set(documented).size);
  });

  /** Sends bad requests to a route, and returns the errors that the shared checks answer with. */
  async function sharedErrors({ method, path }: (typeof ROUTE_DOCS)[number]) {
    const send = () => request(app)[method](path);
    const session = 'loopline_session=any';
    const answers = [await send(), await send().set('Cookie', session)];
    answers.push(await send().set('Cookie', session).set(USER_ID_HEADER, 'somebody-else'));
    if (method !== 'get') {
      const asJson = () => send().set('Cookie', session).set('Content-Type', 'application/json');
      answers.push(await send().set('Sec-Fetch-Site', 'cross-site'));
      answers.push(await asJson().send('{ broken'));
      answers.push(await asJson().send(JSON.stringify('x'.repeat(101 * 1024))));
      answers.push(await asJson().send('{}'));
    }
    return answers.flatMap(({ status, body }) => {
      const parsed = errorResponseSchema.safeParse(body);
      return parsed.success ? [`${parsed.data.error.code} ${String(status)}`] : [];
    });
  }

  it.each(ROUTE_DOCS.map((doc) => [nameOf(doc), doc] as const))(
    '%s explains the errors of the shared checks',
    async (_name, doc) => {
      const documented = doc.errors.map((error) => `${error.code} ${String(statusOf(error))}`);
      const missing = (await sharedErrors(doc)).filter((one) => !documented.includes(one));

      expect(missing, 'The route answers these errors, but does not explain them').toEqual([]);
      // Without the headers on the page, "Try it out" could not work.
      const has = (code: ErrorCode) => doc.errors.some((error) => error.code === code);
      expect(doc.access !== 'anyone', 'access').toBe(has('UNAUTHENTICATED'));
      expect(doc.access === 'company', 'access').toBe(has('NOT_A_MEMBER'));
    },
  );
});

describe.each(ROUTE_DOCS.map((doc) => [nameOf(doc), doc] as const))('%s', (_name, doc) => {
  it('has a summary, a description, its cookies and what comes next', () => {
    for (const text of [doc.summary, doc.description, doc.cookies, doc.next]) {
      expect(text.trim()).not.toBe('');
    }
  });

  it('describes every field, with an example that passes its schema', () => {
    const schemas = [
      ...(doc.params ? [doc.params] : []),
      ...(doc.body ? [doc.body] : []),
      ...doc.answers.map((one) => one.schema),
    ];
    for (const field of schemas.flatMap(fieldsOf)) {
      expect(field.description, `${field.path} has no description`).not.toBe('');
      expect(field.example, `${field.path} has no example`).toBeDefined();
    }
    if (doc.body) expect(doc.body.safeParse(bodyExample(doc.body)).error).toBeUndefined();
    const parts = [...doc.path.matchAll(/:(\w+)/g)].map(([, name]) => name);
    expect(Object.keys(doc.params?.shape ?? {}), 'the parts of the address').toEqual(parts);
  });

  it('has an example of each successful answer that passes its schema', () => {
    expect(doc.answers.length).toBeGreaterThan(0);
    for (const { schema, examples } of doc.answers) {
      expect(Object.keys(examples).length).toBeGreaterThan(0);
      for (const example of Object.values(examples)) {
        expect(schema.safeParse(example).error).toBeUndefined();
      }
    }
  });

  it('explains each of its errors', () => {
    // /health is not for the app, and answers in a shape of its own.
    if (doc.path !== '/health') expect(doc.errors.map(({ code }) => code)).toContain('INTERNAL');
    for (const error of doc.errors) {
      expect(error.why.trim(), `${error.code}: why`).not.toBe('');
      expect(error.todo.trim(), `${error.code}: what the app should do`).not.toBe('');
      expect(errorResponseSchema.safeParse(errorExample(error)).error).toBeUndefined();
    }
  });
});

describe('the OpenAPI document', () => {
  const document = buildDocument(ROUTE_DOCS);
  const body = (path: string) => JSON.stringify(document.paths?.[path]?.post?.requestBody);

  it('keeps the rules that zod-to-openapi loses', () => {
    const signUp = body('/api/auth/sign-up');

    expect(signUp).toContain('"format":"email"');
    expect(signUp).toContain('"maxLength":254');
    // The flags of the expression are not a part of the pattern.
    expect(signUp).toContain(JSON.stringify('^\\P{Cc}*$'));
    expect(signUp).toContain(JSON.stringify([...SUPPORTED_LOCALES]));
  });

  it('shows the two headers only where they are read', () => {
    const headers = (path: string) =>
      (document.paths?.[path]?.get?.parameters ?? []).map((one) => 'name' in one && one.name);

    expect(headers('/api/auth/sign-up')).toEqual([]);
    expect(headers('/api/profile')).toEqual([USER_ID_HEADER]);
    expect(headers('/api/company')).toEqual([USER_ID_HEADER, COMPANY_ID_HEADER]);
  });

  it('shows the parts of an address, and the fields inside a list', () => {
    const answered = document.paths?.['/api/received-invitations/{id}/accept']?.post;
    const listed = document.paths?.['/api/received-invitations']?.get;

    expect(answered?.parameters).toContainEqual(
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    );
    expect(listed?.description).toContain('invitations[].companyName');
  });

  it('is served as a page and as JSON', async () => {
    const app = buildApp({ docsRouter: createDocsRouter() });

    const page = await request(app).get('/api/docs/');
    const json = await request(app).get('/api/docs/openapi.json');

    expect(page.status).toBe(200);
    expect(page.text).toContain('<title>Loopline API</title>');
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    expect(json.body).toEqual(JSON.parse(JSON.stringify(document)));
  });
});
