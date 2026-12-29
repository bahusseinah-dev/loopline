import { and, desc, eq, gt, isNull, sql, type SQL } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { emails, signUpAttempts, users, verificationCodes } from '../../db/schema.ts';
import type { EmailLocale } from '../../email/email-layout.ts';

/** Whose code it is. During sign-up there is no user yet, only an attempt (D139). */
export type CodeOwner =
  { purpose: 'sign_up'; signUpAttemptId: string } | { purpose: 'new_device'; userId: string };

export type Recipient = { email: string; locale: EmailLocale };

function ownedBy(owner: CodeOwner): SQL | undefined {
  return and(
    eq(verificationCodes.purpose, owner.purpose),
    owner.purpose === 'sign_up'
      ? eq(verificationCodes.signUpAttemptId, owner.signUpAttemptId)
      : eq(verificationCodes.userId, owner.userId),
  );
}

/** Until `tx` ends, any other transaction that asks for the same owner's lock waits here. */
export async function lockOwner(tx: Tx, owner: CodeOwner): Promise<Recipient | undefined> {
  const [row] =
    owner.purpose === 'sign_up'
      ? await tx
          .select({ email: signUpAttempts.email, locale: signUpAttempts.locale })
          .from(signUpAttempts)
          .where(eq(signUpAttempts.id, owner.signUpAttemptId))
          .for('update')
      : await tx
          .select({ email: users.email, locale: users.locale })
          .from(users)
          .where(eq(users.id, owner.userId))
          .for('update');
  return row;
}

/** The account with this email, in any letter case (D33). */
export async function findAccountByEmail(tx: Tx, email: string): Promise<Recipient | undefined> {
  const [user] = await tx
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

export async function markCodeUsed(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.update(verificationCodes).set({ usedAt: now }).where(eq(verificationCodes.id, id));
}

export async function saveFailedAttempts(tx: Tx, id: string, count: number): Promise<void> {
  await tx
    .update(verificationCodes)
    .set({ failedAttempts: count })
    .where(eq(verificationCodes.id, id));
}
