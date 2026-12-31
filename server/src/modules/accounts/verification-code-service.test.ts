import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  emails,
  passwordResetAttempts,
  signUpAttempts,
  users,
  verificationCodes,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase, withCommits } from '../../db/test-database.ts';
import { EmailSendError, type EmailMessage } from '../../email/email-sender.ts';
import { createEmailService } from '../../email/email-service.ts';
import { AppError } from '../../errors.ts';
import { createMemoryLogger } from '../../test-utils.ts';
import {
  createVerificationCodeService,
  type CodeOwner,
  type VerificationCodeService,
} from './verification-code-service.ts';

// Made up for this file. The tests never read the real secret.
const SECRET = 'fake-secret-for-tests-only-0123456789';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type SignUpOwner = Extract<CodeOwner, { purpose: 'sign_up' }>;

type World = {
  service: VerificationCodeService;
  owner: SignUpOwner;
  sent: EmailMessage[];
  log: () => string;
  advance: (ms: number) => void;
  breakMail: (broken: boolean) => void;
  /** Sends a first code and returns it. */
  firstCode: () => Promise<string>;
};

function codeIn(message: EmailMessage | undefined): string {
  const code = /^[0-9]{6}$/m.exec(message?.text ?? '')?.[0];
  if (code === undefined) throw new Error('there is no code in the email');
  return code;
}

/** A 6-digit code that is certainly not `code`. `n` gives different ones. */
function wrong(code: string, n = 1): string {
  return String((Number(code) + n) % 1_000_000).padStart(6, '0');
}

async function addUser(email = 'sara@example.com'): Promise<string> {
  const [user] = await database.db
    .insert(users)
    .values({ email, name: 'Sara', locale: 'en' })
    .returning({ id: users.id });
  if (user === undefined) throw new Error('no user was returned');
  return user.id;
}

async function addAttempt(email = 'sara@example.com'): Promise<SignUpOwner> {
  const [attempt] = await database.db
    .insert(signUpAttempts)
    .values({
      tokenHash: `hash of ${email}`,
      email,
      name: 'Sara',
      passwordHash: 'hash',
      locale: 'en',
      expiresAt: new Date('2030-01-01T01:00:00.000Z'),
    })
    .returning({ id: signUpAttempts.id });
  if (attempt === undefined) throw new Error('no attempt was returned');
  return { purpose: 'sign_up', signUpAttemptId: attempt.id };
}

async function addReset(email: string): Promise<CodeOwner> {
  const [attempt] = await database.db
    .insert(passwordResetAttempts)
    .values({
      tokenHash: `hash of ${email}`,
      email,
      locale: 'en',
      expiresAt: new Date('2030-01-01T01:00:00.000Z'),
    })
    .returning({ id: passwordResetAttempts.id });
  if (attempt === undefined) throw new Error('no attempt was returned');
  return { purpose: 'password_reset', passwordResetAttemptId: attempt.id };
}

/** Real commits, because the service opens its own transactions. The clock only moves by hand. */
async function inWorld(run: (world: World) => Promise<void>): Promise<void> {
  await withCommits(database.pool, async () => {
    let time = Date.parse('2030-01-01T00:00:00.000Z');
    let broken = false;
    const now = () => new Date(time);
    const sent: EmailMessage[] = [];
    const { logger, lines } = createMemoryLogger();

    const emailService = createEmailService({
      db: database.db,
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
    const service = createVerificationCodeService({
      db: database.db,
      emailService,
      secret: SECRET,
      now,
    });
    const owner = await addAttempt();

    await run({
      service,
      owner,
      sent,
      log: () => JSON.stringify(lines()),
      advance: (ms) => {
        time += ms;
      },
      breakMail: (value) => {
        broken = value;
      },
      firstCode: async () => {
        await service.resendCode(owner);
        return codeIn(sent.at(-1));
      },
    });
  });
}

const done = () => Promise.resolve('done');

/** The AppError of a call that must fail, as { code, ...details }. */
async function errorOf(call: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await call;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, ...error.details };
    throw error;
  }
  throw new Error('the call succeeded, but it should fail');
}

async function readCodes(owner: SignUpOwner): Promise<(typeof verificationCodes.$inferSelect)[]> {
  return database.db
    .select()
    .from(verificationCodes)
    .where(eq(verificationCodes.signUpAttemptId, owner.signUpAttemptId))
    .orderBy(verificationCodes.createdAt, verificationCodes.id);
}

describe('verifyCode', () => {
  it('accepts the emailed code, runs onSuccess and marks the code as used', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      const name = await service.verifyCode({ ...owner, code }, async (tx) => {
        const [attempt] = await tx
          .update(signUpAttempts)
          .set({ name: 'Confirmed' })
          .where(eq(signUpAttempts.id, owner.signUpAttemptId))
          .returning({ name: signUpAttempts.name });
        return attempt?.name;
      });

      expect(name).toBe('Confirmed');
      const [row] = await readCodes(owner);
      expect(row?.usedAt).toBeInstanceOf(Date);
      expect(row?.failedAttempts).toBe(0);
    });
  });

  it('CODE_INVALID: counts the attempt, and the count survives the error', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      let ran = false;
      const attempt = service.verifyCode({ ...owner, code: wrong(code) }, () => {
        ran = true;
        return done();
      });

      expect(await errorOf(attempt)).toEqual({ code: 'CODE_INVALID' });
      expect(ran).toBe(false);
      expect((await readCodes(owner))[0]).toMatchObject({ failedAttempts: 1, usedAt: null });
      // One mistake does not spoil the right code.
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });

  it('CODE_EXPIRED: from the 5th wrong attempt on, also for the right code', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      const errors: unknown[] = [];
      for (let n = 1; n <= 5; n += 1) {
        const attempt = service.verifyCode({ ...owner, code: wrong(code, n) }, done);
        errors.push((await errorOf(attempt)).code);
      }

      expect(errors).toEqual([
        'CODE_INVALID',
        'CODE_INVALID',
        'CODE_INVALID',
        'CODE_INVALID',
        'CODE_EXPIRED',
      ]);
      expect(await errorOf(service.verifyCode({ ...owner, code }, done))).toEqual({
        code: 'CODE_EXPIRED',
      });
      expect((await readCodes(owner))[0]).toMatchObject({ failedAttempts: 5, usedAt: null });
    });
  });

  it('works 1 ms before the 10 minutes are over', async () => {
    await inWorld(async ({ service, owner, firstCode, advance }) => {
      const code = await firstCode();
      advance(10 * MINUTE - 1);
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });

  it('CODE_EXPIRED: at exactly 10 minutes', async () => {
    await inWorld(async ({ service, owner, firstCode, advance }) => {
      const code = await firstCode();
      advance(10 * MINUTE);
      expect(await errorOf(service.verifyCode({ ...owner, code }, done))).toEqual({
        code: 'CODE_EXPIRED',
      });
    });
  });

  it('CODE_EXPIRED: a code that was already used', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      await service.verifyCode({ ...owner, code }, done);
      expect(await errorOf(service.verifyCode({ ...owner, code }, done))).toEqual({
        code: 'CODE_EXPIRED',
      });
    });
  });

  it('CODE_EXPIRED: no code was ever sent', async () => {
    await inWorld(async ({ service, owner }) => {
      expect(await errorOf(service.verifyCode({ ...owner, code: '123456' }, done))).toEqual({
        code: 'CODE_EXPIRED',
      });
    });
  });

  it('leaves the code unused when onSuccess fails', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      const failing = service.verifyCode({ ...owner, code }, () =>
        Promise.reject(new Error('the session was not created')),
      );
      await expect(failing).rejects.toThrow('the session was not created');

      expect((await readCodes(owner))[0]?.usedAt).toBeNull();
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });

  it('does not accept the code of another attempt or another purpose', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      // The same email in both, because that is when mixing them up would do harm.
      const others: CodeOwner[] = [
        await addAttempt('SARA@example.com'),
        { purpose: 'new_device', userId: await addUser() },
        await addReset('sara@example.com'),
      ];

      for (const other of others) {
        expect(await errorOf(service.verifyCode({ ...other, code }, done))).toEqual({
          code: 'CODE_EXPIRED',
        });
      }
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });
});

describe('resendCode', () => {
  it('replaces the old code, and marks it expired but not used', async () => {
    await inWorld(async ({ service, owner, sent, firstCode, advance }) => {
      const oldCode = await firstCode();
      advance(MINUTE);
      expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });
      const newCode = codeIn(sent[1]);

      const [old, fresh] = await readCodes(owner);
      expect(old).toMatchObject({ usedAt: null, expiresAt: fresh?.createdAt });
      // Both codes are random, so once in a million they are the same.
      if (oldCode !== newCode) {
        const attempt = service.verifyCode({ ...owner, code: oldCode }, done);
        expect(await errorOf(attempt)).toEqual({ code: 'CODE_INVALID' });
      }
      expect(await service.verifyCode({ ...owner, code: newCode }, done)).toBe('done');
    });
  });

  it('RESEND_TOO_SOON: 1 ms before the 60 seconds are over, but not at 60', async () => {
    await inWorld(async ({ service, owner, sent, firstCode, advance }) => {
      await firstCode();
      advance(18 * SECOND);
      expect(await errorOf(service.resendCode(owner))).toEqual({
        code: 'RESEND_TOO_SOON',
        retryAfterSeconds: 42,
      });
      advance(42 * SECOND - 1);
      expect(await errorOf(service.resendCode(owner))).toEqual({
        code: 'RESEND_TOO_SOON',
        retryAfterSeconds: 1,
      });
      expect(sent).toHaveLength(1);

      advance(1);
      expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });
      expect(sent).toHaveLength(2);
    });
  });

  it('EMAIL_FAILED: trying again works at once', async () => {
    await inWorld(async ({ service, owner, sent, breakMail }) => {
      breakMail(true);
      expect(await errorOf(service.resendCode(owner))).toEqual({ code: 'EMAIL_FAILED' });

      breakMail(false);
      expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });
      expect(await service.verifyCode({ ...owner, code: codeIn(sent[0]) }, done)).toBe('done');
    });
  });

  it('EMAIL_FAILED: the code still works, because the email may arrive late', async () => {
    await inWorld(async ({ service, owner, breakMail }) => {
      breakMail(true);
      const prepared = await database.db.transaction((tx) => service.prepareCode(tx, owner));
      if (prepared.status !== 'ready') throw new Error('expected a new code');
      expect(await errorOf(service.sendPreparedCode(prepared))).toEqual({ code: 'EMAIL_FAILED' });

      const code = codeIn({ ...prepared.content, to: '' });
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });

  it('waits 60 seconds after a code whose email was never finished', async () => {
    await inWorld(async ({ service, owner, advance }) => {
      // As if the server stopped between the commit and the end of the sending.
      await database.db.transaction((tx) => service.prepareCode(tx, owner));

      advance(MINUTE - 1);
      expect(await errorOf(service.resendCode(owner))).toMatchObject({ code: 'RESEND_TOO_SOON' });
      advance(1);
      expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });
    });
  });

  it('sends a new device code to a user, and keeps its limit apart from sign-up', async () => {
    await inWorld(async ({ service, sent, firstCode }) => {
      await firstCode();
      const device: CodeOwner = { purpose: 'new_device', userId: await addUser() };
      expect(await service.resendCode(device)).toEqual({ resendInSeconds: 60 });
      expect(sent.map((message) => message.subject)).toEqual([
        'Your Loopline verification code',
        'Sign-in from a new device',
      ]);
      const code = codeIn(sent[1]);
      expect(await service.verifyCode({ ...device, code }, done)).toBe('done');
    });
  });
});

describe('prepareCode', () => {
  it('writes to the owner of an account, in their language, instead of sending a code', async () => {
    await inWorld(async ({ service, sent }) => {
      await database.db
        .insert(users)
        .values({ email: 'Omar@example.com', name: 'Omar', locale: 'ar' });
      const owner = await addAttempt('omar@EXAMPLE.com');
      expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });

      expect(sent.map(({ to, subject }) => [to, subject])).toEqual([
        ['Omar@example.com', 'لديك حساب في Loopline بالفعل'],
      ]);
      expect(sent[0]?.text).not.toMatch(/[0-9]/);
      const templates = await database.db
        .select({ template: emails.template })
        .from(emails)
        .orderBy(asc(emails.id));
      expect(templates).toEqual([{ template: 'account_exists' }]);
      // There is a code all the same, so wrong attempts behave as for a new email.
      expect(await readCodes(owner)).toHaveLength(1);
      expect(await errorOf(service.resendCode(owner))).toMatchObject({ code: 'RESEND_TOO_SOON' });
    });
  });

  it('sends a reset code to an account, and "no account" to any other email', async () => {
    await inWorld(async ({ service, sent }) => {
      await database.db
        .insert(users)
        .values({ email: 'Omar@example.com', name: 'Omar', locale: 'ar' });
      const known = await addReset('omar@EXAMPLE.com');
      const unknown = await addReset('nobody@example.com');
      for (const owner of [known, unknown]) {
        expect(await service.resendCode(owner)).toEqual({ resendInSeconds: 60 });
      }

      // To the owner in their language, and to anybody else in the language of the page.
      expect(sent.map(({ to, subject }) => [to, subject])).toEqual([
        ['Omar@example.com', 'إعادة تعيين كلمة المرور في Loopline'],
        ['nobody@example.com', 'No Loopline account with this email'],
      ]);
      expect(sent[1]?.text).not.toMatch(/[0-9]/);
      // Both have a code, so wrong attempts behave the same.
      const codes = await database.db.select().from(verificationCodes);
      expect(codes.map((code) => [code.purpose, code.userId])).toEqual([
        ['password_reset', null],
        ['password_reset', null],
      ]);
      expect(await service.verifyCode({ ...known, code: codeIn(sent[0]) }, done)).toBe('done');
    });
  });

  it('sends nothing within 60 seconds, and the last code still works', async () => {
    await inWorld(async ({ service, owner, sent, firstCode, advance }) => {
      const code = await firstCode();
      advance(20 * SECOND);
      const prepared = await database.db.transaction((tx) => service.prepareCode(tx, owner));

      expect(prepared).toEqual({ status: 'recently_sent', resendInSeconds: 40 });
      expect(await service.sendPreparedCode(prepared)).toEqual({ resendInSeconds: 40 });
      expect(sent).toHaveLength(1);
      expect(await readCodes(owner)).toHaveLength(1);
      expect(await service.verifyCode({ ...owner, code }, done)).toBe('done');
    });
  });

  it('makes a new code at once when the last one was used', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      await service.verifyCode({ ...owner, code }, done);
      const prepared = await database.db.transaction((tx) => service.prepareCode(tx, owner));
      expect(prepared.status).toBe('ready');
    });
  });

  it('saves nothing when the use case rolls back', async () => {
    await inWorld(async ({ service, owner }) => {
      const failing = database.db.transaction(async (tx) => {
        await service.prepareCode(tx, owner);
        throw new Error('something else failed');
      });
      await expect(failing).rejects.toThrow('something else failed');
      expect(await readCodes(owner)).toEqual([]);
    });
  });
});

describe('requests at the same time', () => {
  /** The calls meet at the attempt's row. */
  function together<T>(
    owner: SignUpOwner,
    calls: (() => Promise<T>)[],
  ): Promise<PromiseSettledResult<T>[]> {
    return meetAtLock(database.pool, {
      hold: (client) =>
        client.query('select 1 from sign_up_attempts where id = $1 for update', [
          owner.signUpAttemptId,
        ]),
      waiting: '%from "sign_up_attempts"%for update%',
      calls,
    });
  }

  function summary(results: PromiseSettledResult<unknown>[]): unknown[] {
    return results
      .map((result) => {
        if (result.status === 'fulfilled') return 'ok';
        const reason: unknown = result.reason;
        return reason instanceof AppError ? reason.code : reason;
      })
      .sort();
  }

  it('counts both of two wrong attempts', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      const results = await together(owner, [
        () => service.verifyCode({ ...owner, code: wrong(code, 1) }, done),
        () => service.verifyCode({ ...owner, code: wrong(code, 2) }, done),
      ]);

      expect(summary(results)).toEqual(['CODE_INVALID', 'CODE_INVALID']);
      expect((await readCodes(owner))[0]?.failedAttempts).toBe(2);
    });
  });

  it('lets a code be used only once', async () => {
    await inWorld(async ({ service, owner, firstCode }) => {
      const code = await firstCode();
      let runs = 0;
      const use = () =>
        service.verifyCode({ ...owner, code }, () => {
          runs += 1;
          return done();
        });
      const results = await together(owner, [use, use]);

      expect(summary(results)).toEqual(['CODE_EXPIRED', 'ok']);
      expect(runs).toBe(1);
    });
  });

  it('sends one new code for two resends', async () => {
    await inWorld(async ({ service, owner, sent, firstCode, advance }) => {
      await firstCode();
      advance(MINUTE);
      const resend = () => service.resendCode(owner);
      const results = await together(owner, [resend, resend]);

      expect(summary(results)).toEqual(['RESEND_TOO_SOON', 'ok']);
      expect(sent).toHaveLength(2);
      const [first, second, ...more] = await readCodes(owner);
      expect(more).toEqual([]);
      // Only the second one is valid: the first ended at the moment it was replaced.
      expect(first?.expiresAt).toEqual(second?.createdAt);
      expect(second?.expiresAt.getTime()).toBe((second?.createdAt.getTime() ?? 0) + 10 * MINUTE);
    });
  });
});

describe('secrecy', () => {
  it('keeps the code and the secret out of every table and log line', async () => {
    await inWorld(async ({ service, owner, firstCode, log }) => {
      const code = await firstCode();
      await errorOf(service.verifyCode({ ...owner, code: wrong(code) }, done));
      await service.verifyCode({ ...owner, code }, done);

      const stored = await database.db.execute(sql`
        select code_hash as value from verification_codes
        union all select concat_ws(' ', to_email, template, status, last_error) from emails`);
      expect(stored.rows).toHaveLength(2);
      expect(JSON.stringify(stored.rows)).not.toContain(SECRET);
      expect(log()).not.toContain(SECRET);
      expect(JSON.stringify(stored.rows)).not.toContain(code);
      expect(log()).toContain('email sent');
      // Whole words only: ids and times in the log are long and could hold any 6 digits.
      expect(log()).not.toMatch(new RegExp(`(?<![0-9a-f])${code}(?![0-9a-f])`));
    });
  });
});
