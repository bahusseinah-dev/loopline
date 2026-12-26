import { describe, expect, it } from 'vitest';
import { isSensitiveKey, REDACTED } from './logger.ts';
import { createMemoryLogger } from './test-utils.ts';

describe('isSensitiveKey', () => {
  it.each([
    'password',
    'newPassword',
    'new_password',
    'code',
    'Cookie',
    'Set-Cookie',
    'resetToken',
  ])('hides %s', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(['statusCode', 'email', 'method', 'path'])('keeps %s', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });
});

describe('logger', () => {
  it('hides a password and a code nested deeply, also inside arrays', () => {
    const { logger, lines } = createMemoryLogger();

    logger.info(
      {
        level1: {
          level2: {
            level3: { password: 'hunter2-pass', code: '123456', email: 'a@example.com' },
            list: [{ deeper: { verificationCode: '654321' } }],
          },
        },
      },
      'nested',
    );

    const raw = JSON.stringify(lines());
    expect(raw).not.toContain('hunter2-pass');
    expect(raw).not.toContain('123456');
    expect(raw).not.toContain('654321');

    const line = lines()[0] as { level1: { level2: { level3: Record<string, unknown> } } };
    expect(line.level1.level2.level3).toEqual({
      password: REDACTED,
      code: REDACTED,
      email: 'a@example.com',
    });
  });

  it('hides secrets in child logger bindings', () => {
    const { logger, lines } = createMemoryLogger();

    logger.child({ user: { session: { token: 'tok-abc-xyz' } } }).info('child');

    expect(JSON.stringify(lines())).not.toContain('tok-abc-xyz');
  });

  it('hides secrets stored on an error object', () => {
    const { logger, lines } = createMemoryLogger();
    const err = Object.assign(new Error('boom'), { details: { input: { password: 'p@ss-err' } } });

    logger.error({ err }, 'failed');

    expect(JSON.stringify(lines())).not.toContain('p@ss-err');
  });
});
