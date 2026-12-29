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

export function passwordMatches(storedHash: string, password: string): Promise<boolean> {
  return verify(storedHash, oneForm(password));
}
