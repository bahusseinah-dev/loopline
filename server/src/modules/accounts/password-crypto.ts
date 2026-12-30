import { randomBytes } from 'node:crypto';
import { hash, verify, type Options } from '@node-rs/argon2';

// The minimum that OWASP recommends (D139), written here so that a new version of the library
// cannot change it. Argon2id is the library's default and is not set here: its name for it is a
// `const enum`, which our TypeScript settings cannot import. password.test.ts checks it.
const OPTIONS: Options = {
  /** In KiB, so 19 MiB. */
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

// Both functions bring the password to one form themselves, so no caller can forget it and lock
// somebody out because of another keyboard.
const oneForm = (password: string) => password.normalize('NFKC');

/** Slow on purpose, and not on the main thread. The result also holds the salt and the options. */
export function hashPassword(password: string): Promise<string> {
  return hash(oneForm(password), OPTIONS);
}

// Made when the server starts, with the options above, so checking it is as slow as a real one.
const NOBODYS_HASH = await hash(randomBytes(32).toString('base64url'), OPTIONS);

/**
 * `storedHash` is null when there is no account, or one without a password. The answer is then
 * always false, but after the same work: a faster answer would say who has an account.
 */
export async function passwordMatches(
  storedHash: string | null,
  password: string,
): Promise<boolean> {
  const matches = await verify(storedHash ?? NOBODYS_HASH, oneForm(password));
  return storedHash !== null && matches;
}
