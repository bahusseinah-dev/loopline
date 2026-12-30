import { expect, it } from 'vitest';
import { createToken, hashToken } from './token-crypto.ts';

it('makes a different token of 32 bytes each time, safe for a cookie', () => {
  const tokens = Array.from({ length: 100 }, createToken);
  expect(new Set(tokens).size).toBe(100);
  for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

it('hashes with SHA-256', () => {
  // The published test value for 'abc'.
  expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
