import { and, eq, getTableColumns, gt, inArray, lt } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { emails, signUpAttempts, users, verificationCodes } from '../../db/schema.ts';
import { signedInUser, type SignedInUser } from './session-repository.ts';

export type SignUpAttempt = typeof signUpAttempts.$inferSelect;
export type User = typeof users.$inferSelect & SignedInUser;

// Only so that one sign-up never has to clean up a very long list. The next one continues.
const MAX_DELETED_AT_ONCE = 500;

export async function insertAttempt(
  tx: Tx,
  attempt: Omit<SignUpAttempt, 'id'>,
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(signUpAttempts)
    .values(attempt)
    .returning({ id: signUpAttempts.id });
  if (row === undefined) throw new Error('the sign-up attempt was not returned');
  return row;
}

export async function findOpenAttempt(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<SignUpAttempt | undefined> {
  const [attempt] = await db
    .select()
    .from(signUpAttempts)
    .where(and(eq(signUpAttempts.tokenHash, tokenHash), gt(signUpAttempts.expiresAt, now)));
  return attempt;
}

/** Deletes attempts that expired before `before`, with their codes and the emails of those. */
export async function deleteOldAttempts(tx: Tx, before: Date): Promise<void> {
  // Two sign-ups can clean at the same time: each skips the rows that the other already holds.
  const old = await tx
    .select({ id: signUpAttempts.id })
    .from(signUpAttempts)
    .where(lt(signUpAttempts.expiresAt, before))
    .limit(MAX_DELETED_AT_ONCE)
    .for('update', { skipLocked: true });
  if (old.length === 0) return;
  const ids = old.map((attempt) => attempt.id);

  // The codes point at the other two tables, so they go first.
  const codes = await tx
    .delete(verificationCodes)
    .where(inArray(verificationCodes.signUpAttemptId, ids))
    .returning({ emailId: verificationCodes.emailId });
  const emailIds = codes.map((code) => code.emailId);
  if (emailIds.length > 0) await tx.delete(emails).where(inArray(emails.id, emailIds));
  await tx.delete(signUpAttempts).where(inArray(signUpAttempts.id, ids));
}

/**
 * Returns undefined when the email already has an account. The unique index decides that, so it
 * also holds for two requests at the same moment: the second waits for the first.
 */
export async function insertConfirmedUser(
  tx: Tx,
  attempt: SignUpAttempt,
  now: Date,
): Promise<User | undefined> {
  const { email, name, passwordHash, locale } = attempt;
  const [user] = await tx
    .insert(users)
    .values({ email, name, passwordHash, locale, emailVerifiedAt: now })
    .onConflictDoNothing()
    .returning({ ...getTableColumns(users), ...signedInUser });
  return user;
}
