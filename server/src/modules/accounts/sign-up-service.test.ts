import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  emails,
  sessions,
  signUpAttempts,
  trustedDevices,
  users,
  verificationCodes,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase, withCommits } from '../../db/test-database.ts';
import { EmailSendError, type EmailMessage } from '../../email/email-sender.ts';
import { createEmailService } from '../../email/email-service.ts';
import { AppError } from '../../errors.ts';
import { createMemoryLogger } from '../../test-utils.ts';
import { hashPassword, passwordMatches } from './password-crypto.ts';
import { createSignUpService, type SignUpInput, type SignUpService } from './sign-up-service.ts';
import { hashToken } from './token-crypto.ts';
import { createVerificationCodeService } from './verification-code-service.ts';

// The real functions, but the tests can count the calls.
vi.mock('./password-crypto.ts', { spy: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const SARA: SignUpInput = {
  name: 'Sara',
  email: 'sara@example.com',
  password: 'camel under the moon',
  locale: 'en',
};
const OTHER: SignUpInput = { ...SARA, name: 'Somebody', password: 'another long secret' };

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  vi.clearAllMocks();
});

type World = {
  service: SignUpService;
  sent: EmailMessage[];
  log: () => string;
  advance: (ms: number) => void;
  breakMail: (broken: boolean) => void;
  /** Signs up and returns the token and the emailed code. */
  signUp: (input?: SignUpInput) => Promise<{ token: string; code: string }>;
};

function codeIn(message: EmailMessage | undefined): string {
  const code = /^[0-9]{6}$/m.exec(message?.text ?? '')?.[0];
  if (code === undefined) throw new Error('there is no code in the email');
  return code;
}

function wrong(code: string, n = 1): string {
  return String((Number(code) + n) % 1_000_000).padStart(6, '0');
}

async function inWorld(run: (world: World) => Promise<void>): Promise<void> {
  await withCommits(database.pool, async () => {
    let time = Date.parse('2030-01-01T00:00:00.000Z');
    let broken = false;
    const now = () => new Date(time);
    const sent: EmailMessage[] = [];
    const { logger, lines } = createMemoryLogger();
    const { db } = database;

    const emailService = createEmailService({
      db,
      sender: {
        send: (message) => {
          if (broken) return Promise.reject(new EmailSendError('ECONNREFUSED'));
          sent.push(message);
          return Promise.resolve();
        },
      },
      logger,
      timing: { attemptMs: 1_000, waitsMs: [1, 1] },
      now,
    });
    const verificationCodes = createVerificationCodeService({
      db,
      emailService,
      // Made up for this file.
      secret: 'fake-secret-for-tests-only-0123456789',
      now,
    });
    const service = createSignUpService({ db, verificationCodes, now });

    await run({
      service,
      sent,
      log: () => JSON.stringify(lines()),
      advance: (ms) => {
        time += ms;
      },
      breakMail: (value) => {
        broken = value;
      },
      signUp: async (input = SARA) => {
        const { token, send } = await service.startSignUp(input);
        await send();
        return { token, code: codeIn(sent.at(-1)) };
      },
    });
  });
}

/** What the browser would learn from a call: the result, or the error code and its details. */
async function outcome(call: Promise<unknown>): Promise<unknown> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, ...error.details };
    throw error;
  }
}

async function count(
  table:
    | typeof users
    | typeof sessions
    | typeof trustedDevices
    | typeof signUpAttempts
    | typeof verificationCodes
    | typeof emails,
): Promise<number> {
  return database.db.$count(table);
}

describe('sign-up', () => {
  it('creates the user only after the correct code', async () => {
    await inWorld(async ({ service, signUp }) => {
      const { token, code } = await signUp();
      expect(await outcome(service.confirmSignUp({ token, code: wrong(code) }))).toEqual({
        code: 'CODE_INVALID',
      });
      for (const table of [users, sessions, trustedDevices]) expect(await count(table)).toBe(0);

      const user = await service.confirmSignUp({ token, code });
      expect(user).toMatchObject({
        name: 'Sara',
        email: 'sara@example.com',
        locale: 'en',
        profileCompletedAt: null,
      });
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
      expect(await passwordMatches(user.passwordHash ?? '', SARA.password)).toBe(true);
      expect(await count(users)).toBe(1);
    });
  });

  it('VALIDATION: refuses a weak password before it saves or sends anything', async () => {
    await inWorld(async ({ service, sent }) => {
      expect(await outcome(service.startSignUp({ ...SARA, password: 'password' }))).toEqual({
        code: 'VALIDATION',
        fields: [{ path: 'password', rule: 'too_common' }],
      });
      expect(hashPassword).not.toHaveBeenCalled();
      expect(await count(signUpAttempts)).toBe(0);
      expect(sent).toEqual([]);
    });
  });

  it('NOT_FOUND: an unknown token, or an attempt after one hour', async () => {
    await inWorld(async ({ service, signUp, advance }) => {
      const { token, code } = await signUp();
      const notFound = { code: 'NOT_FOUND' };
      expect(await outcome(service.confirmSignUp({ token: 'other', code }))).toEqual(notFound);
      expect(await outcome(service.resendSignUpCode('other'))).toEqual(notFound);

      advance(HOUR - 1);
      expect(await service.resendSignUpCode(token)).toEqual({ resendInSeconds: 60 });
      advance(1);
      expect(await outcome(service.resendSignUpCode(token))).toEqual(notFound);
      expect(await outcome(service.confirmSignUp({ token, code }))).toEqual(notFound);
    });
  });

  it('EMAIL_FAILED: the token still works, and trying again needs no wait', async () => {
    await inWorld(async ({ service, sent, breakMail }) => {
      breakMail(true);
      const { token, send } = await service.startSignUp(SARA);
      expect(await outcome(send())).toEqual({ code: 'EMAIL_FAILED' });

      breakMail(false);
      expect(await service.resendSignUpCode(token)).toEqual({ resendInSeconds: 60 });
      expect((await service.confirmSignUp({ token, code: codeIn(sent[0]) })).name).toBe('Sara');
    });
  });

  it('keeps the password, the token and the code out of the database and the log', async () => {
    await inWorld(async ({ service, signUp, log }) => {
      const { token, code } = await signUp();
      await outcome(service.confirmSignUp({ token, code: wrong(code) }));
      await service.confirmSignUp({ token, code });

      const stored = await database.db.execute(sql`
        select sign_up_attempts::text as row from sign_up_attempts
        union all select users::text from users
        union all select emails::text from emails`);
      expect(stored.rows).toHaveLength(3);
      const everything = JSON.stringify(stored.rows) + log();
      expect(everything).toContain(hashToken(token));
      expect(everything).toContain('email sent');
      expect(everything).not.toContain(SARA.password);
      expect(everything).not.toContain(token);
      expect(log()).not.toContain('argon2');
      expect(log()).not.toContain(SARA.email);
    });
  });
});

describe('two attempts for one email', () => {
  it('gives the account the name and password of the confirmed attempt', async () => {
    await inWorld(async ({ service, signUp }) => {
      const mine = await signUp(SARA);
      // Within the 60 seconds: a second sign-up is a new attempt, with its own code.
      const theirs = await signUp(OTHER);

      if (mine.code !== theirs.code) {
        const mixed = service.confirmSignUp({ token: theirs.token, code: mine.code });
        expect(await outcome(mixed)).toEqual({ code: 'CODE_INVALID' });
      }
      const user = await service.confirmSignUp(mine);
      expect(user.name).toBe('Sara');
      expect(await passwordMatches(user.passwordHash ?? '', SARA.password)).toBe(true);
      expect(await passwordMatches(user.passwordHash ?? '', OTHER.password)).toBe(false);
    });
  });

  it('CODE_EXPIRED: a later correct code, which changes nothing and stays used', async () => {
    await inWorld(async ({ service, signUp }) => {
      const mine = await signUp(SARA);
      const theirs = await signUp({ ...OTHER, email: 'SARA@example.com' });
      const user = await service.confirmSignUp(mine);

      for (let n = 0; n < 2; n += 1) {
        expect(await outcome(service.confirmSignUp(theirs))).toEqual({ code: 'CODE_EXPIRED' });
      }
      expect(await database.db.select().from(users)).toEqual([user]);
    });
  });
});

describe('an email that already has an account', () => {
  /** Everything a browser can do before the right code, and everything it sees. */
  async function script(world: World, input: SignUpInput): Promise<unknown[]> {
    const { service, advance, breakMail } = world;
    const seen: unknown[] = [];
    const { token, send } = await service.startSignUp(input);
    seen.push(token.length, await outcome(send()));
    seen.push(await outcome(service.resendSignUpCode(token)));
    advance(MINUTE);
    breakMail(true);
    seen.push(await outcome(service.resendSignUpCode(token)));
    breakMail(false);
    seen.push(await outcome(service.resendSignUpCode(token)));
    // Not a code that can be drawn, so it is wrong for certain in both runs.
    for (let n = 0; n < 6; n += 1) {
      seen.push(await outcome(service.confirmSignUp({ token, code: 'wrong!' })));
    }
    advance(HOUR);
    seen.push(await outcome(service.confirmSignUp({ token, code: 'wrong!' })));
    return seen;
  }

  it('gives the same answers as a new email, with the same work', async () => {
    const runs: { seen: unknown[]; work: unknown }[] = [];

    for (const registered of [false, true]) {
      await inWorld(async (world) => {
        if (registered) {
          await database.db
            .insert(users)
            .values({ email: 'Sara@Example.com', name: 'Sara', locale: 'ar' });
        }
        vi.clearAllMocks();
        const seen = await script(world, SARA);
        runs.push({
          seen,
          work: {
            hashes: vi.mocked(hashPassword).mock.calls.length,
            sent: world.sent.length,
            attempts: await count(signUpAttempts),
            codes: await count(verificationCodes),
            emails: await count(emails),
          },
        });
        // Only the person who owns the mailbox can see the difference.
        const subject = registered
          ? 'لديك حساب في Loopline بالفعل'
          : 'Your Loopline verification code';
        expect(world.sent.map((message) => message.subject)).toEqual([subject, subject]);
      });
    }

    const [fresh, registered] = runs;
    expect(registered).toEqual(fresh);
    expect(fresh?.work).toEqual({ hashes: 1, sent: 2, attempts: 1, codes: 3, emails: 3 });
    expect(fresh?.seen).toEqual([
      43,
      { resendInSeconds: 60 },
      { code: 'RESEND_TOO_SOON', retryAfterSeconds: 60 },
      { code: 'EMAIL_FAILED' },
      { resendInSeconds: 60 },
      ...Array<unknown>(4).fill({ code: 'CODE_INVALID' }),
      ...Array<unknown>(2).fill({ code: 'CODE_EXPIRED' }),
      { code: 'NOT_FOUND' },
    ]);
  });

  it('a resend after somebody else confirmed the email sends no code', async () => {
    await inWorld(async ({ service, sent, signUp, advance }) => {
      const mine = await signUp(SARA);
      const theirs = await signUp(OTHER);
      await service.confirmSignUp(mine);
      advance(MINUTE);
      await service.resendSignUpCode(theirs.token);
      expect(sent.at(-1)?.subject).toBe('You already have a Loopline account');
    });
  });
});

describe('cleanup', () => {
  it('deletes attempts one day after they expired, with their codes and emails', async () => {
    await inWorld(async ({ service, signUp, advance }) => {
      await signUp(SARA);
      const confirmed = await signUp({ ...OTHER, email: 'omar@example.com' });
      const omar = await service.confirmSignUp(confirmed);

      advance(HOUR + DAY);
      await signUp({ ...SARA, email: 'first@example.com' });
      expect(await count(signUpAttempts)).toBe(3);

      advance(1);
      await signUp({ ...SARA, email: 'second@example.com' });
      for (const table of [signUpAttempts, verificationCodes, emails]) {
        expect(await count(table)).toBe(2);
      }
      const addresses = await database.db.select({ to: emails.toEmail }).from(emails);
      expect(addresses.map(({ to }) => to).sort()).toEqual([
        'first@example.com',
        'second@example.com',
      ]);
      // The account itself stays.
      expect(await database.db.select().from(users)).toEqual([omar]);
    });
  });
});

describe('sign-ups at the same time', () => {
  function summary(results: PromiseSettledResult<unknown>[]): unknown[] {
    return results
      .map((result) => {
        if (result.status === 'fulfilled') return 'ok';
        const reason: unknown = result.reason;
        return reason instanceof AppError ? reason.code : reason;
      })
      .sort();
  }

  it('two correct codes for one email create one account', async () => {
    await inWorld(async ({ service, signUp }) => {
      const first = await signUp(SARA);
      const second = await signUp({ ...OTHER, email: 'Sara@Example.com' });

      const results = await meetAtLock(database.pool, {
        // An account that is not committed: both have to wait to learn whether the email is free.
        hold: (client) =>
          client.query(
            `insert into users (id, email, name, locale)
             values (gen_random_uuid(), 'sara@example.com', 'Holder', 'en')`,
          ),
        waiting: 'insert into "users"%',
        calls: [first, second].map((attempt) => () => service.confirmSignUp(attempt)),
      });

      expect(summary(results)).toEqual(['CODE_EXPIRED', 'ok']);
      const created = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );
      expect(await database.db.select().from(users)).toEqual(created);
    });
  });

  it('one code sent twice creates one account', async () => {
    await inWorld(async ({ service, signUp }) => {
      const attempt = await signUp();
      const confirm = () => service.confirmSignUp(attempt);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from sign_up_attempts for update'),
        waiting: '%from "sign_up_attempts"%for update%',
        calls: [confirm, confirm],
      });

      expect(summary(results)).toEqual(['CODE_EXPIRED', 'ok']);
      expect(await count(users)).toBe(1);
    });
  });

  it('a sign-up does not wait for rows that another one is cleaning up', async () => {
    await inWorld(async ({ signUp, advance }) => {
      await signUp();
      advance(2 * DAY);
      const holder = await database.pool.connect();
      try {
        await holder.query('begin');
        await holder.query('select 1 from sign_up_attempts for update');
        await signUp(OTHER);
        expect(await count(signUpAttempts)).toBe(2);
      } finally {
        await holder.query('rollback');
        holder.release();
      }
    });
  });
});
