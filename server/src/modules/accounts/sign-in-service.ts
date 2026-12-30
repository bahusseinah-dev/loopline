import type { Db } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { passwordMatches } from './password-crypto.ts';
import { DEVICE_VALID_MS, type SessionService, type SignedInUser } from './session-service.ts';
import {
  deleteExpiredSignInAttempts,
  deleteSignInAttempt,
  findOpenSignInAttempt,
  findSignInAccount,
  insertSignInAttempt,
  lockUser,
  markDeviceUsed,
} from './sign-in-repository.ts';
import { createToken, hashToken } from './token-crypto.ts';
import type {
  CodeSent,
  SendingState,
  VerificationCodeService,
} from './verification-code-service.ts';

export const SIGN_IN_ATTEMPT_VALID_MS = 60 * 60_000;

export type SignInInput = {
  email: string;
  password: string;
  /** From this browser's cookies: the people it knows, and the session it has now. */
  deviceTokens: string[];
  oldSessionToken?: string | undefined;
};

/** The tokens are for the browser's cookies. Never log them. */
export type SignedIn = { user: SignedInUser; sessionToken: string; deviceToken: string };

export type SignInStart =
  | ({ status: 'signed_in' } & SignedIn)
  /** `send` is a separate step for the same reason as in sign-up: it can throw EMAIL_FAILED. */
  | { status: 'code_required'; token: string; send: () => Promise<CodeSent> };

export type SignInService = {
  /**
   * Checks the password. A known device is signed in; for a new one it saves an attempt and a
   * code, but no session (D144). Throws INVALID_CREDENTIALS, the same for an unknown email, a
   * wrong password and an account without a password.
   */
  startSignIn: (input: SignInInput) => Promise<SignInStart>;
  /** What the code page shows. Throws NOT_FOUND. */
  findOpenSignIn: (token: string) => Promise<{ email: string } & SendingState>;
  /** Throws NOT_FOUND, RESEND_TOO_SOON or EMAIL_FAILED. */
  resendSignInCode: (token: string) => Promise<CodeSent>;
  /** Signs in and remembers the device. Throws NOT_FOUND, CODE_INVALID or CODE_EXPIRED. */
  confirmSignIn: (input: {
    token: string;
    code: string;
    oldSessionToken?: string | undefined;
  }) => Promise<SignedIn>;
};

export function createSignInService(options: {
  db: Db;
  verificationCodes: VerificationCodeService;
  sessions: SessionService;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): SignInService {
  const { db, verificationCodes, sessions, now: clock = () => new Date() } = options;

  async function openAttempt(token: string): Promise<{ id: string; user: SignedInUser }> {
    const attempt = await findOpenSignInAttempt(db, hashToken(token), clock());
    if (attempt === undefined) throw new AppError('NOT_FOUND');
    return attempt;
  }

  return {
    startSignIn: async ({ email, password, deviceTokens, oldSessionToken }) => {
      const account = await findSignInAccount(db, {
        email,
        deviceTokenHashes: deviceTokens.map(hashToken),
        deviceUsedAfter: new Date(clock().getTime() - DEVICE_VALID_MS),
      });
      // Always checked, even without an account, so every failure does the same work. Before the
      // transaction, because it is slow on purpose.
      const matches = await passwordMatches(account?.passwordHash ?? null, password);
      if (account === undefined || !matches) throw new AppError('INVALID_CREDENTIALS');
      const { userId, passwordHash, device } = account;

      return db.transaction(async (tx): Promise<SignInStart> => {
        const locked = await lockUser(tx, userId);
        // The password was changed while we were checking the old one.
        if (locked?.passwordHash !== passwordHash) throw new AppError('INVALID_CREDENTIALS');
        const now = clock();

        const deviceToken = deviceTokens.find((one) => hashToken(one) === device?.tokenHash);
        if (device !== null && deviceToken !== undefined) {
          await markDeviceUsed(tx, device.id, now);
          const sessionToken = await sessions.createSession(tx, userId, oldSessionToken);
          // The same device token again, not a new one: a lost answer then breaks nothing.
          return { status: 'signed_in', user: locked.user, sessionToken, deviceToken };
        }

        await deleteExpiredSignInAttempts(tx, userId, now);
        const token = createToken();
        await insertSignInAttempt(tx, {
          userId,
          tokenHash: hashToken(token),
          createdAt: now,
          expiresAt: new Date(now.getTime() + SIGN_IN_ATTEMPT_VALID_MS),
        });
        const prepared = await verificationCodes.prepareCode(tx, { purpose: 'new_device', userId });
        return {
          status: 'code_required',
          token,
          send: () => verificationCodes.sendPreparedCode(prepared),
        };
      });
    },

    findOpenSignIn: async (token) => {
      const { user } = await openAttempt(token);
      const owner = { purpose: 'new_device', userId: user.id } as const;
      return { email: user.email, ...(await verificationCodes.readSendingState(owner)) };
    },

    resendSignInCode: async (token) => {
      const { user } = await openAttempt(token);
      return verificationCodes.resendCode({ purpose: 'new_device', userId: user.id });
    },

    confirmSignIn: async ({ token, code, oldSessionToken }) => {
      const { id, user } = await openAttempt(token);
      return verificationCodes.verifyCode(
        { purpose: 'new_device', userId: user.id, code },
        async (tx) => {
          // Cancelled after we read it, for example by a password reset. Throwing here also
          // undoes the use of the code.
          if (!(await deleteSignInAttempt(tx, id))) throw new AppError('NOT_FOUND');
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
          };
        },
      );
    },
  };
}
