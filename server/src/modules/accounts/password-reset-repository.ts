import { and, eq, gt, inArray, lt, ne, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { passwordResetAttempts, users, verificationCodes } from '../../db/schema.ts';
import { signedInUser, type SignedInUser } from './session-repository.ts';
import { deleteCodesOf } from './verification-code-repository.ts';

export type PasswordResetAttempt = typeof passwordResetAttempts.$inferSelect;

// Only so that one request never has to clean up a very long list. The next one continues.
const MAX_DELETED_AT_ONCE = 500;

export async function insertPasswordReset(
  tx: Tx,
  attempt: Omit<PasswordResetAttempt, 'id'>,
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(passwordResetAttempts)
    .values(attempt)
    .returning({ id: passwordResetAttempts.id });
  if (row === undefined) throw new Error('the password reset attempt was not returned');
  return row;
}

export async function findOpenPasswordReset(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<PasswordResetAttempt | undefined> {
  const [attempt] = await db
    .select()
    .from(passwordResetAttempts)
    .where(
      and(eq(passwordResetAttempts.tokenHash, tokenHash), gt(passwordResetAttempts.expiresAt, now)),
    );
  return attempt;
}

export async function endPasswordReset(tx: Tx, id: string, now: Date): Promise<void> {
  await tx
    .update(passwordResetAttempts)
    .set({ expiresAt: now })
    .where(eq(passwordResetAttempts.id, id));
}

/**
 * Makes the codes of every other open reset for this email useless. The attempts stay open and
 * wrong codes get the same answers as before: a stranger with an attempt of their own must not
 * notice that somebody could reset this password, because that says that there is an account.
 * Without `id`, when the password was changed in another way, it is every open reset.
 */
export async function cancelOtherResetCodes(
  tx: Tx,
  { id, email }: { id?: string; email: string },
  now: Date,
): Promise<void> {
  const others = await tx
    .select({ id: passwordResetAttempts.id })
    .from(passwordResetAttempts)
    .where(
      and(
        eq(sql`lower(${passwordResetAttempts.email})`, sql`lower(${email})`),
        gt(passwordResetAttempts.expiresAt, now),
        id === undefined ? undefined : ne(passwordResetAttempts.id, id),
      ),
    )
    // One whose code is being checked right now waits for the user's row, which we hold. Waiting
    // for it here would block both, so it is skipped: it comes after us, and the last one wins.
    .for('update', { skipLocked: true });
  if (others.length === 0) return;
  await tx
    .update(verificationCodes)
    // No code has an empty hash, so none matches.
    .set({ codeHash: '' })
    .where(
      inArray(
        verificationCodes.passwordResetAttemptId,
        others.map((other) => other.id),
      ),
    );
}

/** Deletes attempts that expired before `before`, with their codes and the emails of those. */
export async function deleteOldPasswordResets(tx: Tx, before: Date): Promise<void> {
  // Two requests can clean at the same time: each skips the rows that the other already holds.
  const old = await tx
    .select({ id: passwordResetAttempts.id })
    .from(passwordResetAttempts)
    .where(lt(passwordResetAttempts.expiresAt, before))
    .limit(MAX_DELETED_AT_ONCE)
    .for('update', { skipLocked: true });
  if (old.length === 0) return;
  const ids = old.map((attempt) => attempt.id);
  await deleteCodesOf(tx, verificationCodes.passwordResetAttemptId, ids);
  await tx.delete(passwordResetAttempts).where(inArray(passwordResetAttempts.id, ids));
}

/** The account with this email, in any letter case (D33). Until `tx` ends, nobody else can change it. */
export async function lockUserByEmail(tx: Tx, email: string): Promise<SignedInUser | undefined> {
  const [user] = await tx
    .select(signedInUser)
    .from(users)
    .where(eq(sql`lower(${users.email})`, sql`lower(${email})`))
    .for('update');
  return user;
}

export async function savePasswordHash(
  tx: Tx,
  userId: string,
  passwordHash: string,
): Promise<void> {
  await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
}
