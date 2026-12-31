import { and, desc, eq, gt, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import {
  emails,
  passwordResetAttempts,
  signUpAttempts,
  users,
  verificationCodes,
} from '../../db/schema.ts';
import type { EmailLocale } from '../../email/email-layout.ts';

/**
 * Whose code it is. During sign-up there is no user yet, only an attempt (D139). A password reset
 * may be for an email without an account, so there it is the attempt too (D153).
 */
export type CodeOwner =
  | { purpose: 'sign_up'; signUpAttemptId: string }
  | { purpose: 'new_device'; userId: string }
  | { purpose: 'password_reset'; passwordResetAttemptId: string };

export type Recipient = { email: string; locale: EmailLocale };

function ownerId(owner: CodeOwner): SQL {
  switch (owner.purpose) {
    case 'sign_up':
      return eq(verificationCodes.signUpAttemptId, owner.signUpAttemptId);
    case 'new_device':
      return eq(verificationCodes.userId, owner.userId);
    case 'password_reset':
      return eq(verificationCodes.passwordResetAttemptId, owner.passwordResetAttemptId);
  }
}

function ownedBy(owner: CodeOwner): SQL | undefined {
  return and(eq(verificationCodes.purpose, owner.purpose), ownerId(owner));
}

/** Until `tx` ends, any other transaction that asks for the same owner's lock waits here. */
export async function lockOwner(tx: Tx, owner: CodeOwner): Promise<Recipient | undefined> {
  switch (owner.purpose) {
    case 'sign_up': {
      const [row] = await tx
        .select({ email: signUpAttempts.email, locale: signUpAttempts.locale })
        .from(signUpAttempts)
        .where(eq(signUpAttempts.id, owner.signUpAttemptId))
        .for('update');
      return row;
    }
    case 'new_device': {
      const [row] = await tx
        .select({ email: users.email, locale: users.locale })
        .from(users)
        .where(eq(users.id, owner.userId))
        .for('update');
      return row;
    }
    case 'password_reset': {
      const [row] = await tx
        .select({ email: passwordResetAttempts.email, locale: passwordResetAttempts.locale })
        .from(passwordResetAttempts)
        .where(eq(passwordResetAttempts.id, owner.passwordResetAttemptId))
        .for('update');
      return row;
    }
  }
}

/** The account with this email, in any letter case (D33). */
export async function findAccountByEmail(
  db: Pick<Db, 'select'>,
  email: string,
): Promise<Recipient | undefined> {
  const [user] = await db
    .select({ email: users.email, locale: users.locale })
    .from(users)
    .where(eq(sql`lower(${users.email})`, sql`lower(${email})`));
  return user;
}

export type NewestCode = {
  id: string;
  codeHash: string;
  failedAttempts: number;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
  emailStatus: 'pending' | 'sent' | 'failed';
  emailSentAt: Date | null;
};

// Works with `db` too, for a request that only reads.
export async function findNewestCode(
  db: Pick<Db, 'select'>,
  owner: CodeOwner,
): Promise<NewestCode | undefined> {
  const [code] = await db
    .select({
      id: verificationCodes.id,
      codeHash: verificationCodes.codeHash,
      failedAttempts: verificationCodes.failedAttempts,
      expiresAt: verificationCodes.expiresAt,
      usedAt: verificationCodes.usedAt,
      createdAt: verificationCodes.createdAt,
      emailStatus: emails.status,
      emailSentAt: emails.sentAt,
    })
    .from(verificationCodes)
    .innerJoin(emails, eq(emails.id, verificationCodes.emailId))
    .where(ownedBy(owner))
    .orderBy(desc(verificationCodes.createdAt), desc(verificationCodes.id))
    .limit(1);
  return code;
}

/** `used_at` stays empty: it means that somebody really used the code. */
export async function expireOpenCodes(tx: Tx, owner: CodeOwner, now: Date): Promise<void> {
  await tx
    .update(verificationCodes)
    .set({ expiresAt: now })
    .where(
      and(ownedBy(owner), isNull(verificationCodes.usedAt), gt(verificationCodes.expiresAt, now)),
    );
}

export async function insertCode(
  tx: Tx,
  code: CodeOwner & {
    id: string;
    emailId: string;
    codeHash: string;
    createdAt: Date;
    expiresAt: Date;
  },
): Promise<void> {
  await tx.insert(verificationCodes).values(code);
}

/** The codes of attempts that are about to be deleted, and the emails that carried them. */
export async function deleteCodesOf(
  tx: Tx,
  column:
    typeof verificationCodes.signUpAttemptId | typeof verificationCodes.passwordResetAttemptId,
  attemptIds: string[],
): Promise<void> {
  // The codes point at the emails, so they go first.
  const codes = await tx
    .delete(verificationCodes)
    .where(inArray(column, attemptIds))
    .returning({ emailId: verificationCodes.emailId });
  const emailIds = codes.map((code) => code.emailId);
  if (emailIds.length > 0) await tx.delete(emails).where(inArray(emails.id, emailIds));
}

export async function markCodeUsed(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.update(verificationCodes).set({ usedAt: now }).where(eq(verificationCodes.id, id));
}

export async function saveFailedAttempts(tx: Tx, id: string, count: number): Promise<void> {
  await tx
    .update(verificationCodes)
    .set({ failedAttempts: count })
    .where(eq(verificationCodes.id, id));
}
