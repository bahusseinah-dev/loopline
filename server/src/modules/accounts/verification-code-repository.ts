import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { emails, users, verificationCodes } from '../../db/schema.ts';
import type { CodeEmailPurpose, EmailLocale } from '../../email/code-email.ts';

type Owner = { userId: string; purpose: CodeEmailPurpose };

/** Until `tx` ends, any other transaction that asks for the same user's lock waits here. */
export async function lockUser(
  tx: Tx,
  userId: string,
): Promise<{ email: string; locale: EmailLocale } | undefined> {
  const [user] = await tx
    .select({ email: users.email, locale: users.locale })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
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

export async function findNewestCode(tx: Tx, owner: Owner): Promise<NewestCode | undefined> {
  const [code] = await tx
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
    .where(
      and(eq(verificationCodes.userId, owner.userId), eq(verificationCodes.purpose, owner.purpose)),
    )
    .orderBy(desc(verificationCodes.createdAt), desc(verificationCodes.id))
    .limit(1);
  return code;
}

/** `used_at` stays empty: it means that somebody really used the code. */
export async function expireOpenCodes(tx: Tx, owner: Owner, now: Date): Promise<void> {
  await tx
    .update(verificationCodes)
    .set({ expiresAt: now })
    .where(
      and(
        eq(verificationCodes.userId, owner.userId),
        eq(verificationCodes.purpose, owner.purpose),
        isNull(verificationCodes.usedAt),
        gt(verificationCodes.expiresAt, now),
      ),
    );
}

export async function insertCode(
  tx: Tx,
  code: Owner & {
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
