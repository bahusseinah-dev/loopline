import { describe, expect, it } from 'vitest';
import { AppError } from '../../errors.ts';
import { hashPassword, passwordMatches } from './password-crypto.ts';
import { checkNewPassword } from './password-rules.ts';

/** The broken rule, or 'ok'. */
function check(password: string): string {
  try {
    checkNewPassword(password);
    return 'ok';
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    expect(error.code).toBe('VALIDATION');
    // The error travels to the client and the log, so it must not carry the password.
    if (password !== '') expect(JSON.stringify([error, error.message])).not.toContain(password);
    expect(error.details.fields).toHaveLength(1);
    expect(error.details.fields?.[0]?.path).toBe('password');
    return error.details.fields?.[0]?.rule ?? '';
  }
}

describe('checkNewPassword', () => {
  it.each([
    ['nothing', '', 'too_small'],
    ['7 characters', 'xk4!vqz', 'too_small'],
    ['8 characters', 'xk4!vqzt', 'ok'],
    ['128 characters', 'xk4!vqzt'.repeat(16), 'ok'],
    ['129 characters', `${'xk4!vqzt'.repeat(16)}x`, 'too_big'],
    ['7 emoji, which are 14 units in JavaScript', '🐪'.repeat(7), 'too_small'],
    ['7 Arabic letters', 'قمرطويل', 'too_small'],
    ['Arabic words with a space', 'قمر طويل جدا', 'ok'],
    // 8 as typed, but each pair is one letter: alef + hamza above.
    ['4 letters typed in 8 parts', '\u0627\u0654'.repeat(4), 'too_small'],
    ['a common password', 'iloveyou', 'too_common'],
    ['a common password in capitals', 'PassWord1', 'too_common'],
    ['a common password in wide letters', 'ｐａｓｓｗｏｒｄ', 'too_common'],
    ['a common password inside a longer one', 'password of a camel', 'ok'],
  ])('%s', (_name, password, expected) => {
    expect(check(password)).toBe(expected);
  });
});

describe('hashPassword', () => {
  it('uses Argon2id with 19 MiB, 2 passes and 1 thread, and a new salt each time', async () => {
    const [first, second] = await Promise.all([hashPassword('xk4!vqzt'), hashPassword('xk4!vqzt')]);
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(second).not.toBe(first);
    expect(await passwordMatches(first, 'xk4!vqzt')).toBe(true);
    expect(await passwordMatches(first, 'xk4!vqzT')).toBe(false);
  });

  it('accepts the same Arabic password from another keyboard', async () => {
    const oneSign = '\u0623\u062D\u0645\u062F \u0648\u0644\u064A\u062F';
    const twoSigns = '\u0627\u0654\u062D\u0645\u062F \u0648\u0644\u064A\u062F';
    expect(twoSigns).not.toBe(oneSign);
    expect(await passwordMatches(await hashPassword(oneSign), twoSigns)).toBe(true);
    expect(await passwordMatches(await hashPassword(twoSigns), oneSign)).toBe(true);
  });
});
