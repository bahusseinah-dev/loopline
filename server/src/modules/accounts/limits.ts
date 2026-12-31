import type { IpLimit } from '../../middleware/ip-limit.ts';
import type { AttemptLimit } from './attempt-counter.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export type Limits = {
  /** After this many wrong tries a code is dead. */
  wrongTriesPerCode: number;
  /**
   * All of these apply at once. Counted apart for sign-up, a new device and a password reset: a
   * stranger can cause the first and the last kind, and must not use up the others.
   */
  codeEmailsPerAddress: readonly { max: number; windowMs: number }[];
  signUpsPerIp: IpLimit;
  passwordResetsPerIp: IpLimit;
  resendsPerIp: IpLimit;
  /** Only wrong and expired codes count, not correct ones. */
  failedCodeChecksPerIp: IpLimit;
  /** Correct passwords do not count, here and in the next three. Also for changing the password. */
  wrongPasswordsPerIp: IpLimit;
  /** By the typed email, with or without an account. For browsers that the account does not know. */
  wrongPasswordsPerEmail: AttemptLimit;
  /** Apart from the one above, so an attack on an account does not stop its owner's devices. */
  wrongPasswordsPerKnownDevice: AttemptLimit;
  /** When changing the password. Apart from signing in, so that a stranger cannot use it up. */
  wrongCurrentPasswordsPerUser: AttemptLimit;
};

/**
 * Every limit of sign-up, sign-in and passwords (D141, D144, D153, D154). A test passes its own
 * numbers to the services instead. There is no environment variable for them on purpose: production cannot be weakened by a wrong setting.
 */
export const LIMITS: Limits = {
  wrongTriesPerCode: 5,
  // sign-up-service.ts and password-reset-service.ts delete old emails. No window here may be
  // longer than they keep them: a day.
  codeEmailsPerAddress: [
    { max: 5, windowMs: HOUR_MS },
    { max: 10, windowMs: 24 * HOUR_MS },
  ],
  signUpsPerIp: { max: 20, windowMs: HOUR_MS },
  passwordResetsPerIp: { max: 20, windowMs: HOUR_MS },
  resendsPerIp: { max: 20, windowMs: HOUR_MS },
  failedCodeChecksPerIp: { max: 30, windowMs: HOUR_MS },
  // Lower than the next one, so one address alone cannot block somebody's account.
  wrongPasswordsPerIp: { max: 20, windowMs: HOUR_MS },
  wrongPasswordsPerEmail: { max: 30, windowMs: 15 * MINUTE_MS },
  wrongPasswordsPerKnownDevice: { max: 30, windowMs: 15 * MINUTE_MS },
  wrongCurrentPasswordsPerUser: { max: 10, windowMs: HOUR_MS },
};
