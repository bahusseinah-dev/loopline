import { errorResponseSchema } from '@loopline/shared';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import { emails, signUpAttempts, users } from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import { LIMITS } from './limits.ts';
import { codeIn, inSignUpWorld, SARA, wrong, type World } from './sign-up-test-world.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const SIGN_UP = '/api/auth/sign-up';
const VERIFY = '/api/auth/sign-up/verify';
const RESEND = '/api/auth/sign-up/resend';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

afterEach(() => {
  vi.useRealTimers();
});

const inWorld = (
  run: (world: World) => Promise<void>,
  options?: Parameters<typeof inSignUpWorld>[2],
) => inSignUpWorld(database, run, options);

type Headers = Record<string, string>;

function signUp(app: Express, email: string, headers: Headers = {}) {
  return request(app)
    .post(SIGN_UP)
    .set(headers)
    .send({ ...SARA, email });
}

function post(app: Express, path: string, cookie: string, body: object = {}) {
  return request(app).post(path).set('Cookie', cookie).send(body);
}

function cookieFrom(res: Response): string {
  const [cookie] = (res.headers['set-cookie'] ?? []) as string[];
  if (cookie === undefined) throw new Error('the answer sets no cookie');
  return cookie.slice(0, cookie.indexOf(';'));
}

/** Checks the whole answer, so nothing in it can say which limit was reached. */
function expectBlocked(res: Response, retryAfterSeconds: number): void {
  expect(res.status).toBe(429);
  const requestId = res.headers['x-request-id'] as string;
  expect(res.body).toEqual({ error: { code: 'TOO_MANY_ATTEMPTS', requestId, retryAfterSeconds } });
  expect(errorResponseSchema.parse(res.body)).toEqual(res.body);
  expect(Object.keys(res.headers).join()).not.toMatch(/limit|retry|set-cookie/i);
}

/** Stops the clock of the IP counters, which is not the clock of the services. */
function stopIpClock(): (ms: number) => void {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2030-01-01T00:00:00.000Z') });
  return (ms) => vi.setSystemTime(Date.now() + ms);
}

it('has the numbers of decision 141', () => {
  expect(LIMITS).toEqual({
    wrongTriesPerCode: 5,
    signUpEmailsPerAddress: [
      { max: 5, windowMs: HOUR },
      { max: 10, windowMs: 24 * HOUR },
    ],
    signUpsPerIp: { max: 20, windowMs: HOUR },
    resendsPerIp: { max: 20, windowMs: HOUR },
    failedCodeChecksPerIp: { max: 30, windowMs: HOUR },
  });
});

describe('sign-up emails per address', () => {
  // The five emails of the first hour, one minute apart, in different letter cases.
  const CASES = ['sara@example.com', 'SARA@example.com', 'Sara@Example.com', 'sara@EXAMPLE.com'];

  it.each([false, true])(
    '5 per hour, sign-ups and resends together (registered: %s)',
    async (registered) => {
      await inWorld(async ({ app, sent, advance }) => {
        if (registered) {
          await database.db
            .insert(users)
            .values({ email: 'sARA@example.com', name: 'Sara', locale: 'en' });
        }
        let cookie = '';
        for (const email of CASES) {
          const res = await signUp(app, email);
          expect(res.status).toBe(200);
          cookie = cookieFrom(res);
          advance(MINUTE);
        }
        expect((await post(app, RESEND, cookie)).status).toBe(200);
        advance(MINUTE);
        expect(sent).toHaveLength(5);

        // 5 minutes after the first email, which leaves the window after 60.
        expectBlocked(await signUp(app, SARA.email), 55 * 60);
        expectBlocked(await post(app, RESEND, cookie), 55 * 60);
        expect(sent).toHaveLength(5);
        expect(await database.db.$count(signUpAttempts)).toBe(4);
        expect((await signUp(app, 'omar@example.com')).status).toBe(200);

        advance(55 * MINUTE - 1);
        expectBlocked(await signUp(app, SARA.email), 1);
        advance(1);
        expect((await signUp(app, SARA.email)).status).toBe(200);
        // Only one place became free: the second email was made a minute after the first.
        expectBlocked(await signUp(app, SARA.email), 60);
      });
    },
  );

  it('10 per day', async () => {
    await inWorld(async ({ app, advance }) => {
      for (let n = 0; n < 10; n += 1) {
        if (n === 5) advance(HOUR);
        expect((await signUp(app, SARA.email)).status).toBe(200);
      }
      // The hour asks for 60 minutes and the day for 23 hours: the longer one is the true answer.
      expectBlocked(await signUp(app, SARA.email), 23 * 60 * 60);
      advance(23 * HOUR - 1);
      expectBlocked(await signUp(app, SARA.email), 1);
      advance(1);
      expect((await signUp(app, SARA.email)).status).toBe(200);
    });
  });

  it('does not count failed emails', async () => {
    await inWorld(async ({ app, breakMail }) => {
      breakMail(true);
      const failed = await signUp(app, SARA.email);
      const cookie = cookieFrom(failed);
      for (let n = 0; n < 6; n += 1) expect((await post(app, RESEND, cookie)).status).toBe(503);
      breakMail(false);
      expect((await post(app, RESEND, cookie)).status).toBe(200);
    });
  });

  it('still holds after a restart, which clears only the counters per IP', async () => {
    await inWorld(
      async ({ app, restart }) => {
        for (let n = 0; n < 5; n += 1) expect((await signUp(app, SARA.email)).status).toBe(200);
        expect((await signUp(app, 'omar@example.com')).status).toBe(429);

        const restarted = restart();
        expect((await signUp(restarted, 'omar@example.com')).status).toBe(200);
        expectBlocked(await signUp(restarted, SARA.email), 60 * 60);
      },
      { limits: { signUpsPerIp: { max: 5, windowMs: HOUR } } },
    );
  });

  it.each([false, true])(
    'sign-ups at the same time share the last place (registered: %s)',
    async (registered) => {
      await inWorld(async ({ service, signUp: start, sent }) => {
        if (registered) {
          await database.db.insert(users).values({ email: SARA.email, name: 'Sara', locale: 'en' });
        }
        for (let n = 0; n < 4; n += 1) await (await service.startSignUp(SARA)).send();

        const results = await meetAtLock(database.pool, {
          hold: (client) =>
            client.query(
              `select pg_advisory_xact_lock(hashtextextended(lower('sara@example.com'), 0))`,
            ),
          waiting: 'select pg_advisory_xact_lock(%',
          calls: CASES.map((email) => () => service.startSignUp({ ...SARA, email })),
        });

        const codes = results.map((result) => {
          if (result.status === 'fulfilled') return 'ok';
          const reason: unknown = result.reason;
          return reason instanceof AppError ? reason.code : reason;
        });
        expect(codes.sort()).toEqual([...Array<string>(3).fill('TOO_MANY_ATTEMPTS'), 'ok']);
        expect(await database.db.$count(emails)).toBe(5);

        // Another address does not wait for this one.
        await start({ ...SARA, email: 'omar@example.com' });
        expect(sent).toHaveLength(5);
      });
    },
  );
});

describe('limits per IP', () => {
  it('20 sign-ups per hour, whatever the address', async () => {
    const advanceIpClock = stopIpClock();
    await inWorld(async ({ app }) => {
      for (let n = 0; n < 20; n += 1) {
        expect((await signUp(app, `person${String(n)}@example.com`)).status).toBe(200);
      }
      expectBlocked(await signUp(app, 'one-more@example.com'), 60 * 60);
      advanceIpClock(HOUR - 1);
      expectBlocked(await signUp(app, 'one-more@example.com'), 1);
      advanceIpClock(1);
      expect((await signUp(app, 'one-more@example.com')).status).toBe(200);
    });
  });

  it('20 resends per hour', async () => {
    stopIpClock();
    await inWorld(async ({ app }) => {
      const cookie = cookieFrom(await signUp(app, SARA.email));
      for (let n = 0; n < 20; n += 1) {
        expect((await post(app, RESEND, cookie)).body).toMatchObject({
          error: { code: 'RESEND_TOO_SOON' },
        });
      }
      expectBlocked(await post(app, RESEND, cookie), 60 * 60);
    });
  });

  it('30 failed code checks per hour; correct codes and other errors do not count', async () => {
    const advanceIpClock = stopIpClock();
    await inWorld(async ({ app, sent }) => {
      const start = async (email: string) => {
        const cookie = cookieFrom(await signUp(app, email));
        return { cookie, code: codeIn(sent.at(-1)) };
      };
      const sara = await start(SARA.email);
      const guess = () => post(app, VERIFY, sara.cookie, { code: wrong(sara.code) });
      // CODE_INVALID four times, then CODE_EXPIRED: both are failed checks.
      for (let n = 0; n < 29; n += 1) expect((await guess()).status).toBe(400);

      for (let n = 0; n < 3; n += 1) {
        const other = await start(`person${String(n)}@example.com`);
        expect((await post(app, VERIFY, other.cookie, { code: other.code })).status).toBe(200);
        expect((await post(app, VERIFY, other.cookie, { code: 'abc' })).status).toBe(400);
        expect((await post(app, VERIFY, '', { code: '123456' })).status).toBe(404);
      }

      const last = await start('last@example.com');
      expect((await guess()).status).toBe(400);
      expectBlocked(await guess(), 60 * 60);
      expectBlocked(await post(app, VERIFY, last.cookie, { code: last.code }), 60 * 60);
      advanceIpClock(HOUR);
      expect((await post(app, VERIFY, last.cookie, { code: last.code })).status).toBe(200);
    });
  });

  it('requests at the same time cannot pass a limit together', async () => {
    await inWorld(
      async ({ app, sent }) => {
        const people = ['a', 'b', 'c', 'd', 'e'].map((name) => `${name}@example.com`);
        const started = await Promise.all(people.map((email) => signUp(app, email)));
        expect(started.map((res) => res.status).sort()).toEqual([200, 200, 429, 429, 429]);

        const ok = started.find((res) => res.status === 200);
        const cookie = ok === undefined ? '' : cookieFrom(ok);
        const code = '000000';
        expect(sent.map(codeIn)).not.toContain(code);
        const guesses = await Promise.all(people.map(() => post(app, VERIFY, cookie, { code })));
        expect(guesses.map((res) => res.status).sort()).toEqual([400, 400, 429, 429, 429]);
      },
      {
        limits: {
          signUpsPerIp: { max: 2, windowMs: HOUR },
          failedCodeChecksPerIp: { max: 2, windowMs: HOUR },
        },
      },
    );
  });

  it('a request that another site forged does not count', async () => {
    await inWorld(
      async ({ app }) => {
        const forged = { 'Sec-Fetch-Site': 'cross-site' };
        for (let n = 0; n < 3; n += 1) {
          expect((await signUp(app, SARA.email, forged)).status).toBe(403);
        }
        expect((await signUp(app, SARA.email)).status).toBe(200);
      },
      { limits: { signUpsPerIp: { max: 1, windowMs: HOUR } } },
    );
  });
});

describe('TRUST_PROXY_HOPS', () => {
  const limits = { signUpsPerIp: { max: 2, windowMs: HOUR } };

  async function statuses(app: Express, forwarded: string[]): Promise<number[]> {
    const seen: number[] = [];
    for (const [n, value] of forwarded.entries()) {
      const email = `person${String(n)}@example.com`;
      seen.push((await signUp(app, email, { 'X-Forwarded-For': value })).status);
    }
    return seen;
  }

  it('0: a fake X-Forwarded-For does not avoid the limit', async () => {
    await inWorld(
      async ({ app }) => {
        const fake = ['203.0.113.1', '203.0.113.2', '203.0.113.3', '1.1.1.1, 203.0.113.4'];
        expect(await statuses(app, fake)).toEqual([200, 200, 429, 429]);
      },
      { limits },
    );
  });

  it('1: only the address that our proxy added counts, not what the visitor wrote', async () => {
    await inWorld(
      async ({ app }) => {
        // The proxy adds the real address at the end.
        const fake = ['1.1.1.1, 203.0.113.9', '2.2.2.2, 203.0.113.9', '3.3.3.3, 203.0.113.9'];
        expect(await statuses(app, fake)).toEqual([200, 200, 429]);
        expect(await statuses(app, ['203.0.113.10'])).toEqual([200]);
      },
      { limits, trustProxyHops: 1 },
    );
  });

  it('counts one IPv6 network as one visitor, because a home has very many addresses', async () => {
    await inWorld(
      async ({ app }) => {
        const home = ['2001:db8:1:1::1', '2001:db8:1:1::2', '2001:db8:1:1:abcd::3'];
        expect(await statuses(app, home)).toEqual([200, 200, 429]);
      },
      { limits, trustProxyHops: 1 },
    );
  });
});
