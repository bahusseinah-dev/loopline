import type { IpLimit } from '../../middleware/ip-limit.ts';

const HOUR_MS = 60 * 60_000;

export type Limits = {
  /** After this many wrong tries a code is dead. */
  wrongTriesPerCode: number;
  /** Code emails and "account already exists" emails together. All of these apply at once. */
  signUpEmailsPerAddress: readonly { max: number; windowMs: number }[];
  signUpsPerIp: IpLimit;
  resendsPerIp: IpLimit;
  /** Only wrong and expired codes count, not correct ones. */
  failedCodeChecksPerIp: IpLimit;
};

/**
 * Every limit of sign-up (D141). A test passes its own numbers to the services instead. There is
 * no environment variable for them on purpose: production cannot be weakened by a wrong setting.
 */
export const LIMITS: Limits = {
  wrongTriesPerCode: 5,
  // sign-up-service.ts deletes old emails. No window here may be longer than it keeps them: a day.
  signUpEmailsPerAddress: [
    { max: 5, windowMs: HOUR_MS },
    { max: 10, windowMs: 24 * HOUR_MS },
  ],
  signUpsPerIp: { max: 20, windowMs: HOUR_MS },
  resendsPerIp: { max: 20, windowMs: HOUR_MS },
  failedCodeChecksPerIp: { max: 30, windowMs: HOUR_MS },
};
