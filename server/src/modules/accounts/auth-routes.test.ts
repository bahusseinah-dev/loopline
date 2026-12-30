import {
  codeSentResponseSchema,
  openCodeResponseSchema,
  userResponseSchema,
} from '@loopline/shared';
import { sql } from 'drizzle-orm';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { sessions, trustedDevices, users } from '../../db/schema.ts';
import { openTestDatabase } from '../../db/test-database.ts';
import { codeIn, inAuthWorld, OTHER, SARA, wrong, type World } from './auth-test-world.ts';
import { hashToken } from './token-crypto.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const SIGN_UP = '/api/auth/sign-up';
const VERIFY = '/api/auth/sign-up/verify';
const RESEND = '/api/auth/sign-up/resend';
const ME = '/api/auth/me';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: World) => Promise<void>, options?: { secureCookies: boolean }) =>
  inAuthWorld(database, run, options);

type SetCookie = { name: string; value: string; settings: string[] };

function cookiesOf(res: Response): SetCookie[] {
  const header = (res.headers['set-cookie'] ?? []) as string[];
  return header.map((line) => {
    const [pair = '', ...settings] = line.split('; ');
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1), settings };
  });
}

function cookieFrom(res: Response, name: string): string {
  const cookie = cookiesOf(res).find((one) => one.name === name);
  if (cookie === undefined) throw new Error(`the answer does not set ${name}`);
  return `${name}=${cookie.value}`;
}

const tokenOf = (cookie: string) => cookie.slice(cookie.indexOf('=') + 1);

function errorOf(res: Response): unknown {
  const { requestId, ...error } = (res.body as { error: Record<string, unknown> }).error;
  expect(requestId).toBe(res.headers['x-request-id']);
  return { status: res.status, ...error };
}

function post(app: Express, path: string, cookie: string, body: object = {}) {
  return request(app).post(path).set('Cookie', cookie).send(body);
}

/** Signs up through the API and returns the cookie and the emailed code. */
async function start({ app, sent }: World, input: object = SARA) {
  const res = await request(app).post(SIGN_UP).send(input);
  return { cookie: cookieFrom(res, 'loopline_sign_up'), code: codeIn(sent.at(-1)) };
}

describe('sign-up through the API', () => {
  it('has no user and no session before the correct code, and signs in after it', async () => {
    await inWorld(async (world) => {
      const { app, sent } = world;
      const nobody = { status: 401, code: 'UNAUTHENTICATED' };
      expect(errorOf(await request(app).get(ME))).toEqual(nobody);

      const started = await request(app).post(SIGN_UP).send(SARA);
      expect(started.status).toBe(200);
      expect(started.body).toEqual({ resendInSeconds: 60 });
      expect(codeSentResponseSchema.parse(started.body)).toEqual(started.body);
      const cookie = cookieFrom(started, 'loopline_sign_up');
      const code = codeIn(sent[0]);

      const failed = await post(app, VERIFY, cookie, { code: wrong(code) });
      expect(errorOf(failed)).toEqual({ status: 400, code: 'CODE_INVALID' });
      expect(cookiesOf(failed)).toEqual([]);
      for (const table of [users, sessions, trustedDevices]) {
        expect(await database.db.$count(table)).toBe(0);
      }
      // The sign-up token is not a session.
      const session = `loopline_session=${tokenOf(cookie)}`;
      expect(errorOf(await request(app).get(ME).set('Cookie', session))).toEqual(nobody);

      const verified = await post(app, VERIFY, cookie, { code });
      expect(verified.status).toBe(200);
      const [user] = await database.db.select().from(users);
      expect(verified.body).toEqual({
        user: {
          id: user?.id,
          name: 'Sara',
          email: 'sara@example.com',
          locale: 'en',
          profileCompleted: false,
          companyId: null,
        },
      });
      expect(userResponseSchema.parse(verified.body)).toEqual(verified.body);

      const me = await request(app).get(ME).set('Cookie', cookieFrom(verified, 'loopline_session'));
      expect(me.status).toBe(200);
      expect(me.body).toEqual(verified.body);
    });
  });

  it('GET /sign-up shows the open sign-up, and the seconds count down', async () => {
    await inWorld(async (world) => {
      const { app, advance } = world;
      const { cookie } = await start(world);
      const read = () => request(app).get(SIGN_UP).set('Cookie', cookie);

      const first = await read();
      expect(first.body).toEqual({
        email: 'sara@example.com',
        resendInSeconds: 60,
        emailFailed: false,
      });
      expect(openCodeResponseSchema.parse(first.body)).toEqual(first.body);
      advance(20_500);
      expect((await read()).body).toMatchObject({ resendInSeconds: 40 });
      advance(MINUTE);
      expect((await read()).body).toMatchObject({ resendInSeconds: 0 });
      advance(HOUR);
      expect(errorOf(await read())).toEqual({ status: 404, code: 'NOT_FOUND' });
    });
  });

  it('resends after 60 seconds, and only the new code works', async () => {
    await inWorld(async (world) => {
      const { app, sent, advance } = world;
      const { cookie } = await start(world);
      expect(errorOf(await post(app, RESEND, cookie))).toEqual({
        status: 429,
        code: 'RESEND_TOO_SOON',
        retryAfterSeconds: 60,
      });
      advance(MINUTE);
      const resent = await post(app, RESEND, cookie);
      expect([resent.status, resent.body]).toEqual([200, { resendInSeconds: 60 }]);
      expect((await post(app, VERIFY, cookie, { code: codeIn(sent.at(-1)) })).status).toBe(200);
    });
  });

  it('EMAIL_FAILED still sets the cookie, so trying again works at once', async () => {
    await inWorld(async ({ app, sent, breakMail }) => {
      breakMail(true);
      const failed = await request(app).post(SIGN_UP).send(SARA);
      expect(errorOf(failed)).toEqual({ status: 503, code: 'EMAIL_FAILED' });
      const cookie = cookieFrom(failed, 'loopline_sign_up');
      const read = () => request(app).get(SIGN_UP).set('Cookie', cookie);
      expect((await read()).body).toMatchObject({ resendInSeconds: 0, emailFailed: true });

      breakMail(false);
      expect((await post(app, RESEND, cookie)).status).toBe(200);
      expect((await read()).body).toMatchObject({ resendInSeconds: 60, emailFailed: false });
      expect((await post(app, VERIFY, cookie, { code: codeIn(sent[0]) })).status).toBe(200);
    });
  });

  it('CODE_EXPIRED: after 10 minutes, and for the second correct code of one email', async () => {
    await inWorld(async (world) => {
      const { app, advance } = world;
      const expired = { status: 400, code: 'CODE_EXPIRED' };
      const late = await start(world);
      advance(10 * MINUTE);
      expect(errorOf(await post(app, VERIFY, late.cookie, { code: late.code }))).toEqual(expired);

      const mine = await start(world);
      const theirs = await start(world, OTHER);
      expect((await post(app, VERIFY, mine.cookie, { code: mine.code })).status).toBe(200);
      const second = await post(app, VERIFY, theirs.cookie, { code: theirs.code });
      expect(errorOf(second)).toEqual(expired);
      expect(cookiesOf(second)).toEqual([]);
    });
  });

  it('NOT_FOUND: no cookie, an unknown one, or a value that cookie-parser makes an object', async () => {
    await inWorld(async ({ app }) => {
      const notFound = { status: 404, code: 'NOT_FOUND' };
      for (const cookie of ['', 'loopline_sign_up=unknown', 'loopline_sign_up=j:{"a":1}']) {
        expect(errorOf(await request(app).get(SIGN_UP).set('Cookie', cookie))).toEqual(notFound);
        expect(errorOf(await post(app, VERIFY, cookie, { code: '123456' }))).toEqual(notFound);
        expect(errorOf(await post(app, RESEND, cookie))).toEqual(notFound);
      }
    });
  });
});

describe('VALIDATION', () => {
  it.each([
    ['name', '   ', 'too_small'],
    ['name', 'x'.repeat(101), 'too_big'],
    ['name', 'Sa\u0000ra', 'invalid_format'],
    ['email', 'not-an-email', 'invalid_format'],
    ['email', 'a@example.com, b@example.com', 'invalid_format'],
    ['email', `${'a'.repeat(250)}@example.com`, 'too_big'],
    ['password', 'short', 'too_small'],
    ['password', 'x'.repeat(129), 'too_big'],
    ['password', 'password', 'too_common'],
    ['locale', 'fr', 'invalid_value'],
  ])('%s %j', async (path, value, rule) => {
    await inWorld(async ({ app, sent }) => {
      const res = await request(app)
        .post(SIGN_UP)
        .send({ ...SARA, [path]: value });
      expect(errorOf(res)).toEqual({ status: 400, code: 'VALIDATION', fields: [{ path, rule }] });
      expect(cookiesOf(res)).toEqual([]);
      expect(sent).toEqual([]);
    });
  });

  it('names every field when the body is missing', async () => {
    await inWorld(async ({ app }) => {
      const fields = ['name', 'email', 'password', 'locale'];
      expect(errorOf(await request(app).post(SIGN_UP))).toMatchObject({
        status: 400,
        fields: fields.map((path) => ({ path })),
      });
    });
  });

  it('a code that is not 6 digits is refused and does not count as a wrong attempt', async () => {
    await inWorld(async (world) => {
      const { app } = world;
      const { cookie, code } = await start(world);
      for (const bad of ['12345', '1234567', 'abcdef', 123456, `${code}\n`, undefined]) {
        const res = await post(app, VERIFY, cookie, { code: bad });
        expect(errorOf(res)).toMatchObject({ status: 400, code: 'VALIDATION' });
      }
      expect((await post(app, VERIFY, cookie, { code })).status).toBe(200);
    });
  });

  it('removes spaces around the name and the email', async () => {
    await inWorld(async (world) => {
      const { cookie, code } = await start(world, {
        ...SARA,
        name: ' Sara ',
        email: ' sara@example.com ',
      });
      const res = await post(world.app, VERIFY, cookie, { code });
      expect(res.body).toMatchObject({ user: { name: 'Sara', email: 'sara@example.com' } });
    });
  });
});

describe('an email that already has an account', () => {
  /** All that a browser can see of an answer. Random values become a description of their form. */
  function visible(res: Response): unknown {
    const { 'x-request-id': requestId, ...headers } = res.headers as Record<string, string>;
    return {
      status: res.status,
      body: JSON.parse(res.text.replaceAll(requestId ?? '', '<request id>')) as unknown,
      headerNames: Object.keys(headers).sort(),
      length: headers['content-length'],
      cookies: cookiesOf(res).map(({ name, value, settings }) => ({
        name,
        value: TOKEN.test(value) ? '<token>' : value,
        // The exact second is the clock's; Max-Age says the same and stays.
        settings: settings.map((one) => one.replace(/^Expires=.*/, 'Expires=<time>')),
      })),
    };
  }

  /** Every request that a browser can make without knowing the code. */
  async function script({ app, advance, breakMail }: World): Promise<unknown[]> {
    const seen: unknown[] = [];
    const see = (res: Response) => {
      seen.push(visible(res));
      return res;
    };
    const signUp = () => request(app).post(SIGN_UP).send(SARA);

    const cookie = cookieFrom(see(await signUp()), 'loopline_sign_up');
    see(await request(app).get(SIGN_UP).set('Cookie', cookie));
    see(await post(app, RESEND, cookie));
    advance(MINUTE);
    breakMail(true);
    see(await post(app, RESEND, cookie));
    see(await signUp());
    breakMail(false);
    see(await request(app).get(SIGN_UP).set('Cookie', cookie));
    see(await post(app, RESEND, cookie));
    for (const code of ['wrong!', ...Array<string>(6).fill('000000')]) {
      see(await post(app, VERIFY, cookie, { code }));
    }
    see(await request(app).get(ME).set('Cookie', cookie));
    // Two emails were sent so far. The limit per address lets three more through.
    advance(MINUTE);
    for (let n = 0; n < 5; n += 1) see(await signUp());
    see(await post(app, RESEND, cookie));
    advance(HOUR);
    see(await request(app).get(SIGN_UP).set('Cookie', cookie));
    return seen;
  }

  it('gives the same status, body and cookies as a new email', async () => {
    const runs: unknown[][] = [];
    for (const registered of [false, true]) {
      await inWorld(async (world) => {
        if (registered) {
          await database.db
            .insert(users)
            .values({ email: 'Sara@Example.com', name: 'Sara', locale: 'ar' });
        }
        runs.push(await script(world));
        // Proof that the two runs really were the two cases.
        expect(world.sent[0]?.subject).toBe(
          registered ? 'لديك حساب في Loopline بالفعل' : 'Your Loopline verification code',
        );
      });
    }

    const [fresh, registered] = runs;
    expect(registered).toEqual(fresh);
    const statuses = (fresh as { status: number }[]).map(({ status }) => status);
    expect(statuses).toEqual([
      ...[200, 200, 429, 503, 503, 200, 200],
      ...Array<number>(7).fill(400),
      ...[401, 200, 200, 200, 429, 429, 429, 404],
    ]);
    expect(fresh?.[0]).toMatchObject({ cookies: [{ name: 'loopline_sign_up', value: '<token>' }] });
  });
});

describe('cookies and tokens', () => {
  const settings = (maxAge: number, secure: boolean) => [
    `Max-Age=${String(maxAge)}`,
    'Path=/',
    expect.stringMatching(/^Expires=/) as unknown,
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
    'SameSite=Lax',
  ];

  it.each([false, true])('sets and clears them correctly (secure: %s)', async (secure) => {
    await inWorld(
      async ({ app, sent }) => {
        const started = await request(app).post(SIGN_UP).send(SARA);
        expect(cookiesOf(started)).toEqual([
          {
            name: 'loopline_sign_up',
            value: expect.stringMatching(TOKEN) as unknown,
            settings: settings(60 * 60, secure),
          },
        ]);

        const cookie = cookieFrom(started, 'loopline_sign_up');
        const verified = await post(app, VERIFY, cookie, { code: codeIn(sent[0]) });
        expect(cookiesOf(verified)).toEqual([
          {
            name: 'loopline_session',
            value: expect.stringMatching(TOKEN) as unknown,
            settings: settings(30 * 24 * 60 * 60, secure),
          },
          {
            name: 'loopline_device',
            value: expect.stringMatching(TOKEN) as unknown,
            settings: settings(365 * 24 * 60 * 60, secure),
          },
          {
            name: 'loopline_sign_up',
            value: '',
            settings: [
              'Path=/',
              'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
              'HttpOnly',
              ...(secure ? ['Secure'] : []),
              'SameSite=Lax',
            ],
          },
        ]);
      },
      { secureCookies: secure },
    );
  });

  it('stores only hashes, and no secret reaches the log or an answer', async () => {
    await inWorld(async (world) => {
      const { app, sent, advance, breakMail, log } = world;
      const answers: Response[] = [];
      const see = (res: Response) => {
        answers.push(res);
        return res;
      };

      const cookie = cookieFrom(
        see(await request(app).post(SIGN_UP).send(SARA)),
        'loopline_sign_up',
      );
      see(await request(app).post(SIGN_UP).send('{"password": "camel under the moon", broken'));
      see(await post(app, VERIFY, cookie, { code: 'wrong!' }));
      see(await post(app, VERIFY, cookie, { code: wrong(codeIn(sent[0])) }));
      advance(MINUTE);
      breakMail(true);
      see(await post(app, RESEND, cookie));
      breakMail(false);
      see(await post(app, RESEND, cookie));
      const codes = sent.map((message) => codeIn(message));
      const verified = see(await post(app, VERIFY, cookie, { code: codes.at(-1) }));
      const session = cookieFrom(verified, 'loopline_session');
      const device = cookieFrom(verified, 'loopline_device');
      see(await request(app).get(ME).set('Cookie', `${session}; ${device}`));

      // The worst case for a log: a query with the token's hash in it fails.
      await database.db.execute(sql`alter table sessions rename to sessions_gone`);
      try {
        const broken = see(await request(app).get(ME).set('Cookie', session));
        expect(errorOf(broken)).toEqual({ status: 500, code: 'INTERNAL' });
      } finally {
        await database.db.execute(sql`alter table sessions_gone rename to sessions`);
      }

      const tokens = [cookie, session, device].map(tokenOf);
      const hashes = tokens.map(hashToken);
      const passwords = [SARA.password, 'argon2'];
      expect(log()).toContain(VERIFY);
      expect(log()).toContain('Failed query');
      for (const secret of [...tokens, ...hashes, ...codes, ...passwords, SARA.email]) {
        expect(log()).not.toContain(secret);
      }
      const bodies = answers.map((res) => res.text).join('\n');
      for (const secret of [...tokens, ...hashes, ...codes, ...passwords]) {
        expect(bodies).not.toContain(secret);
      }

      const stored = await database.db.execute(sql`
        select sessions::text as row from sessions
        union all select trusted_devices::text from trusted_devices
        union all select sign_up_attempts::text from sign_up_attempts`);
      const rows = JSON.stringify(stored.rows);
      for (const hash of hashes) expect(rows).toContain(hash);
      for (const token of tokens) expect(rows).not.toContain(token);
    });
  });
});

describe('a browser that is used again', () => {
  const people = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `${name}@example.com`);

  /** Signs up in a browser that already has `cookies`, and returns the answer. */
  async function signUpIn(world: World, email: string, cookies: string): Promise<Response> {
    const { cookie, code } = await start(world, { ...SARA, email });
    return post(world.app, VERIFY, `${cookie}; ${cookies}`, { code });
  }

  it('a sign-up closes the session that the browser had, and no other', async () => {
    await inWorld(async (world) => {
      const { app } = world;
      const status = async (session: string) =>
        (await request(app).get(ME).set('Cookie', session)).status;
      const [first = '', second = '', third = ''] = people;
      const old = cookieFrom(await signUpIn(world, first, ''), 'loopline_session');
      const elsewhere = cookieFrom(await signUpIn(world, second, ''), 'loopline_session');

      const { cookie, code } = await start(world, { ...SARA, email: third });
      const failed = await post(app, VERIFY, `${cookie}; ${old}`, { code: wrong(code) });
      expect(failed.status).toBe(400);
      expect(await status(old)).toBe(200);

      const verified = await post(app, VERIFY, `${cookie}; ${old}`, { code });
      expect(await status(cookieFrom(verified, 'loopline_session'))).toBe(200);
      expect(await status(old)).toBe(401);
      expect(await status(elsewhere)).toBe(200);
    });
  });

  it('the device cookie keeps the last 5 people, the newest first', async () => {
    await inWorld(async (world) => {
      let device = '';
      const newest: string[] = [];
      for (const email of people) {
        device = cookieFrom(await signUpIn(world, email, device), 'loopline_device');
        const tokens = tokenOf(device).split('.');
        for (const token of tokens) expect(token).toMatch(TOKEN);
        newest.unshift(tokens[0] ?? '');
        expect(tokens).toEqual(newest.slice(0, 5));
      }
      expect(new Set(newest).size).toBe(6);
    });
  });

  it('drops anything in the device cookie that is not a token', async () => {
    await inWorld(async (world) => {
      const known = 'k'.repeat(43);
      const junk = `loopline_device=.short.${known}.${'x'.repeat(44)}`;
      const device = cookieFrom(await signUpIn(world, SARA.email, junk), 'loopline_device');
      expect(tokenOf(device).split('.')).toEqual([expect.stringMatching(TOKEN), known]);
    });
  });
});

describe('GET /me', () => {
  const unauthenticated = { status: 401, code: 'UNAUTHENTICATED' };

  async function signIn(world: World): Promise<string> {
    const { cookie, code } = await start(world);
    return cookieFrom(await post(world.app, VERIFY, cookie, { code }), 'loopline_session');
  }

  it('refuses an unknown session, and one that cookie-parser makes an object', async () => {
    await inWorld(async ({ app }) => {
      for (const cookie of ['loopline_session=unknown', 'loopline_session=j:{"a":1}']) {
        expect(errorOf(await request(app).get(ME).set('Cookie', cookie))).toEqual(unauthenticated);
      }
    });
  });

  it('refuses a session after exactly 30 days, however much it was used', async () => {
    await inWorld(async (world) => {
      const session = await signIn(world);
      const me = () => request(world.app).get(ME).set('Cookie', session);
      world.advance(30 * DAY - 1);
      expect((await me()).status).toBe(200);
      world.advance(1);
      expect(errorOf(await me())).toEqual(unauthenticated);
    });
  });

  it('refuses a revoked session, and leaves the others open', async () => {
    await inWorld(async (world) => {
      const revoked = await signIn(world);
      const [user] = await database.db.select().from(users);
      const other = await database.db.transaction((tx) =>
        world.sessions.createSession(tx, user?.id ?? ''),
      );
      await database.db.execute(
        sql`update sessions set revoked_at = now() where token_hash = ${hashToken(tokenOf(revoked))}`,
      );

      expect(errorOf(await request(world.app).get(ME).set('Cookie', revoked))).toEqual(
        unauthenticated,
      );
      const open = await request(world.app).get(ME).set('Cookie', `loopline_session=${other}`);
      expect(open.status).toBe(200);
    });
  });
});

it('FORBIDDEN: a sign-up sent by another site saves and sends nothing', async () => {
  await inWorld(async ({ app, sent }) => {
    const res = await request(app).post(SIGN_UP).set('Sec-Fetch-Site', 'cross-site').send(SARA);
    expect(errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
    expect(cookiesOf(res)).toEqual([]);
    expect(sent).toEqual([]);
  });
});
