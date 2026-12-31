import { errorResponseSchema, type ErrorCode } from '@loopline/shared';
import { Router } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { AppError, type ErrorDetails } from './errors.ts';
import { createMemoryLogger } from './test-utils.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function setup(checkDatabase: () => Promise<void> = () => Promise.resolve()) {
  const memory = createMemoryLogger();
  const extraRouter = Router();
  extraRouter.get('/test/boom', () => {
    throw new Error('database password is hunter2 at /srv/internal/db.ts');
  });
  extraRouter.post('/test/fail', (req) => {
    const { code, details } = req.body as { code: ErrorCode; details?: ErrorDetails };
    throw new AppError(code, details);
  });
  // Mounted after the /api router, so a request must never get this far.
  extraRouter.get('/api/no-such-route', (_req, res) => {
    res.send('<html>a page</html>');
  });
  extraRouter.post('/test/echo', (req, res) => {
    res.json({ received: true, body: req.body as unknown });
  });
  // These tests are about what surrounds the routes. auth-routes.test.ts has the real ones.
  const app = createApp({
    logger: memory.logger,
    checkDatabase,
    authRouter: Router(),
    profileRouter: Router(),
    companiesRouter: Router(),
    receivedInvitationsRouter: Router(),
    companyArea: Router(),
    extraRouter,
  });
  return { app, ...memory };
}

describe('GET /health', () => {
  it('answers 200 with status ok and a request id', async () => {
    const { app } = setup();

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'ok' });
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('answers 503 when the database fails, with no connection detail anywhere', async () => {
    const { app, lines } = setup(() =>
      Promise.reject(
        Object.assign(new Error('connect ECONNREFUSED 10.1.2.3:5433 user=secret-user'), {
          code: 'ECONNREFUSED',
        }),
      ),
    );

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error', database: 'error' });
    const raw = JSON.stringify(lines());
    expect(raw).toContain('ECONNREFUSED');
    expect(raw).not.toContain('10.1.2.3');
    expect(raw).not.toContain('secret-user');
  });

  it('sends security headers from helmet and hides Express', async () => {
    const { app } = setup();

    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('ignores a request id sent by the client', async () => {
    const { app } = setup();

    const res = await request(app).get('/health').set('X-Request-Id', 'forged');

    expect(res.headers['x-request-id']).toMatch(UUID);
  });
});

describe('error shape', () => {
  it.each([
    [403, { code: 'NOT_A_MEMBER' }],
    [400, { code: 'CODE_INVALID' }],
    [400, { code: 'CODE_EXPIRED' }],
    [429, { code: 'RESEND_TOO_SOON', details: { retryAfterSeconds: 42 } }],
    [429, { code: 'TOO_MANY_ATTEMPTS', details: { retryAfterSeconds: 3600 } }],
    [503, { code: 'EMAIL_FAILED' }],
  ] as const)('%i for %j', async (status, error) => {
    const { app } = setup();

    const res = await request(app).post('/test/fail').send(error);

    expect(res.status).toBe(status);
    const details = 'details' in error ? error.details : {};
    expect(res.body).toEqual({
      error: { code: error.code, requestId: res.headers['x-request-id'], ...details },
    });
    expect(errorResponseSchema.parse(res.body)).toEqual(res.body);
  });

  it('unknown route: 404 NOT_FOUND', async () => {
    const { app } = setup();

    const res = await request(app).get('/no-such-route');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', requestId: res.headers['x-request-id'] },
    });
    expect(errorResponseSchema.safeParse(res.body).success).toBe(true);
  });

  it('unknown /api route: 404 NOT_FOUND as JSON, and nothing after /api can answer it', async () => {
    const { app } = setup();

    const res = await request(app).get('/api/no-such-route');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', requestId: res.headers['x-request-id'] },
    });
  });

  it('invalid JSON: 400 VALIDATION, and the body is not logged', async () => {
    const { app, lines } = setup();

    const res = await request(app)
      .post('/test/echo')
      .set('Content-Type', 'application/json')
      .send('{"password": "hunter2-json", broken');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION', requestId: res.headers['x-request-id'] },
    });
    expect(JSON.stringify(lines())).not.toContain('hunter2-json');
  });

  it('body too large: 413 VALIDATION', async () => {
    const { app } = setup();

    const res = await request(app)
      .post('/test/echo')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'x'.repeat(200 * 1024) }));

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION', requestId: res.headers['x-request-id'] },
    });
  });

  it('unexpected error: 500 INTERNAL with no details, details go to the log', async () => {
    const { app, lines } = setup();

    const res = await request(app).get('/test/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL', requestId: res.headers['x-request-id'] },
    });
    expect(res.text).not.toContain('hunter2');
    expect(res.text).not.toContain('db.ts');

    const logged = lines().find((line) => line.err !== undefined) as
      { level: number; err: { message: string; stack: string }; req: { id: string } } | undefined;
    expect(logged?.level).toBe(50); // pino's number for "error"
    expect(logged?.err.message).toContain('hunter2');
    expect(logged?.err.stack).toContain('Error');
    expect(logged?.req.id).toBe(res.headers['x-request-id']);
  });
});

describe('request log', () => {
  it('logs method, path and status, but not cookies, the query string or the body', async () => {
    const { app, lines } = setup();

    await request(app)
      .post('/test/echo?token=tok-in-query')
      .set('Cookie', 'session=cookie-value-123')
      .send({ password: 'hunter2-body', code: '123456' });

    const raw = JSON.stringify(lines());
    expect(raw).not.toContain('tok-in-query');
    expect(raw).not.toContain('cookie-value-123');
    expect(raw).not.toContain('hunter2-body');
    expect(raw).not.toContain('123456');

    const line = lines().at(-1) as { req: { id: string }; res: unknown };
    expect(line.req.id).toMatch(UUID);
    expect(line.req).toEqual({ id: line.req.id, method: 'POST', path: '/test/echo' });
    expect(line.res).toEqual({ statusCode: 200 });
  });
});
