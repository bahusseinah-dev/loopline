import { describe, expect, it } from 'vitest';
import { codeMatches, generateCode, hashCode } from './verification-code-crypto.ts';

const input = {
  secret: 'fake-secret-for-tests-only-0123456789',
  codeId: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0dea',
  purpose: 'sign_up',
  code: '004217',
} as const;

describe('generateCode', () => {
  it('keeps the zeros at the start', () => {
    expect(generateCode(() => 4_217)).toBe('004217');
    expect(generateCode(() => 0)).toBe('000000');
  });

  it('asks for a number below one million', () => {
    generateCode((min, max) => {
      expect([min, max]).toEqual([0, 1_000_000]);
      return 1;
    });
  });

  it('always has 6 digits, and is not always the same', () => {
    const codes = Array.from({ length: 200 }, () => generateCode());
    for (const code of codes) expect(code).toMatch(/^[0-9]{6}$/);
    expect(new Set(codes).size).toBeGreaterThan(150);
  });
});

describe('hashCode', () => {
  it('does not contain the code', () => {
    expect(hashCode(input)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCode(input)).not.toContain(input.code);
  });

  it.each([
    ['row', { codeId: '01a2c3cb-f5a2-798a-93b0-b48ae2ee0deb' }],
    ['purpose', { purpose: 'new_device' }],
    ['secret', { secret: 'another-fake-secret-for-tests-0123456789' }],
    ['code', { code: '004218' }],
  ] as const)('changes with the %s, and then does not match', (_name, change) => {
    const stored = hashCode(input);
    expect(hashCode({ ...input, ...change })).not.toBe(stored);
    expect(codeMatches(stored, { ...input, ...change })).toBe(false);
  });

  it('matches the same input, and refuses a broken hash', () => {
    expect(codeMatches(hashCode(input), input)).toBe(true);
    expect(codeMatches('', input)).toBe(false);
    expect(codeMatches('abcd', input)).toBe(false);
  });
});
