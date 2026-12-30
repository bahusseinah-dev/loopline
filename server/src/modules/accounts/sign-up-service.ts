import type { Locale } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { hashPassword } from './password-crypto.ts';
import { checkNewPassword } from './password-rules.ts';
import {
  deleteOldAttempts,
  findOpenAttempt,
  insertAttempt,
  insertConfirmedUser,
  type SignUpAttempt,
  type User,
} from './sign-up-repository.ts';
import type { SessionService } from './session-service.ts';
import { createToken, hashToken } from './token-crypto.ts';
import type {
  CodeSent,
  SendingState,
  VerificationCodeService,
} from './verification-code-service.ts';

const HOUR_MS = 60 * 60_000;
export const ATTEMPT_VALID_MS = HOUR_MS;
/** Longer than the daily limit looks back, because that limit counts the emails deleted here. */
const DELETE_AFTER_MS = 24 * HOUR_MS;

export type SignUpInput = { name: string; email: string; password: string; locale: Locale };

/** The tokens are for the browser's cookies. Never log them. */
export type ConfirmedSignUp = { user: User; sessionToken: string; deviceToken: string };

export type SignUpService = {
  /**
   * Saves the attempt and its code, but no user (D139). `token` is for the browser's cookie.
   * `send` is a separate step because the browser needs the token even when it throws
   * EMAIL_FAILED: "Try again" is a resend. Throws VALIDATION or TOO_MANY_ATTEMPTS.
   */
  startSignUp: (input: SignUpInput) => Promise<{ token: string; send: () => Promise<CodeSent> }>;
  /** What the code page shows. Throws NOT_FOUND. */
  findOpenSignUp: (token: string) => Promise<{ email: string } & SendingState>;
  /** Throws NOT_FOUND, RESEND_TOO_SOON, TOO_MANY_ATTEMPTS or EMAIL_FAILED. */
  resendSignUpCode: (token: string) => Promise<CodeSent>;
  /**
   * Creates the user and signs them in. `oldSessionToken` is the session that this browser has
   * now, if any. Throws NOT_FOUND, CODE_INVALID or CODE_EXPIRED.
   */
  confirmSignUp: (input: {
    token: string;
    code: string;
    oldSessionToken?: string | undefined;
  }) => Promise<ConfirmedSignUp>;
};

export function createSignUpService(options: {
  db: Db;
  verificationCodes: VerificationCodeService;
  sessions: SessionService;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): SignUpService {
  const { db, verificationCodes, sessions, now: clock = () => new Date() } = options;

  async function openAttempt(token: string): Promise<SignUpAttempt> {
    const attempt = await findOpenAttempt(db, hashToken(token), clock());
    if (attempt === undefined) throw new AppError('NOT_FOUND');
    return attempt;
  }

  return {
    // Nothing here asks whether the email has an account. Only the text of the email depends on
    // it (see prepareCode), so the answer and the time it takes do not give it away.
    startSignUp: async ({ name, email, password, locale }) => {
      checkNewPassword(password);
      const passwordHash = await hashPassword(password);
      const token = createToken();

      const prepared = await db.transaction(async (tx) => {
        const now = clock();
        await deleteOldAttempts(tx, new Date(now.getTime() - DELETE_AFTER_MS));
        const attempt = await insertAttempt(tx, {
          tokenHash: hashToken(token),
          email,
          name,
          passwordHash,
          locale,
          expiresAt: new Date(now.getTime() + ATTEMPT_VALID_MS),
          createdAt: now,
        });
        return verificationCodes.prepareCode(tx, {
          purpose: 'sign_up',
          signUpAttemptId: attempt.id,
        });
      });

      return { token, send: () => verificationCodes.sendPreparedCode(prepared) };
    },

    findOpenSignUp: async (token) => {
      const { id, email } = await openAttempt(token);
      const owner = { purpose: 'sign_up', signUpAttemptId: id } as const;
      return { email, ...(await verificationCodes.readSendingState(owner)) };
    },

    resendSignUpCode: async (token) => {
      const { id } = await openAttempt(token);
      return verificationCodes.resendCode({ purpose: 'sign_up', signUpAttemptId: id });
    },

    confirmSignUp: async ({ token, code, oldSessionToken }) => {
      const attempt = await openAttempt(token);
      const confirmed = await verificationCodes.verifyCode(
        { purpose: 'sign_up', signUpAttemptId: attempt.id, code },
        async (tx) => {
          const user = await insertConfirmedUser(tx, attempt, clock());
          if (user === undefined) return undefined;
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
          };
        },
      );
      // Somebody confirmed this email first. The code stays used, because this throws only after
      // the transaction, and the answer does not say that the account exists.
      if (confirmed === undefined) throw new AppError('CODE_EXPIRED');
      return confirmed;
    },
  };
}
