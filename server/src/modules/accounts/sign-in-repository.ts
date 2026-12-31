import { and, desc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { signInAttempts, trustedDevices, users } from '../../db/schema.ts';
import { signedInUser, type SignedInUser } from './session-repository.ts';

/** `passwordHash` is null for an account that has no password. */
export type SignInAccount = {
  userId: string;
  passwordHash: string | null;
  /** The one of the browser's device tokens that this account trusts, if any. */
  device: { id: string; tokenHash: string } | null;
};

/**
 * The account with this email, in any letter case (D33), and its device. One query for both, so
 * an unknown email takes the same trip to the database as a known one.
 */
export async function findSignInAccount(
  db: Db,
  query: { email: string; deviceTokenHashes: string[]; deviceUsedAfter: Date },
): Promise<SignInAccount | undefined> {
  const [account] = await db
    .select({
      userId: users.id,
      passwordHash: users.passwordHash,
      device: { id: trustedDevices.id, tokenHash: trustedDevices.tokenHash },
    })
    .from(users)
    .leftJoin(
      trustedDevices,
      and(
        // Only this person's devices: somebody else's token in the same browser proves nothing.
        eq(trustedDevices.userId, users.id),
        inArray(trustedDevices.tokenHash, query.deviceTokenHashes),
        gt(trustedDevices.lastUsedAt, query.deviceUsedAfter),
      ),
    )
    .where(eq(sql`lower(${users.email})`, sql`lower(${query.email})`))
    .orderBy(desc(trustedDevices.lastUsedAt))
    .limit(1);
  return account;
}

/** The newest state of the user. Until `tx` ends, nobody else can change it. */
export async function lockUser(
  tx: Tx,
  userId: string,
): Promise<{ user: SignedInUser; passwordHash: string | null } | undefined> {
  const [row] = await tx
    .select({ user: signedInUser, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  return row;
}

/** Null for an account that has no password. */
export async function findPasswordHash(db: Db, userId: string): Promise<string | null> {
  const [user] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  return user?.passwordHash ?? null;
}

export async function markDeviceUsed(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.update(trustedDevices).set({ lastUsedAt: now }).where(eq(trustedDevices.id, id));
}

export async function insertSignInAttempt(
  tx: Tx,
  attempt: { userId: string; tokenHash: string; createdAt: Date; expiresAt: Date },
): Promise<void> {
  await tx.insert(signInAttempts).values(attempt);
}

/** Only this user's, whose row is locked, so two clean-ups never wait for each other. */
export async function deleteExpiredSignInAttempts(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<void> {
  await tx
    .delete(signInAttempts)
    .where(and(eq(signInAttempts.userId, userId), lte(signInAttempts.expiresAt, now)));
}

export async function findOpenSignInAttempt(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<{ id: string; user: SignedInUser } | undefined> {
  const [attempt] = await db
    .select({ id: signInAttempts.id, user: signedInUser })
    .from(signInAttempts)
    .innerJoin(users, eq(users.id, signInAttempts.userId))
    .where(and(eq(signInAttempts.tokenHash, tokenHash), gt(signInAttempts.expiresAt, now)));
  return attempt;
}

/** Also the open ones, after a new password (D153). */
export async function deleteSignInAttempts(tx: Tx, userId: string): Promise<void> {
  await tx.delete(signInAttempts).where(eq(signInAttempts.userId, userId));
}

/** False when it was already gone. */
export async function deleteSignInAttempt(tx: Tx, id: string): Promise<boolean> {
  const deleted = await tx
    .delete(signInAttempts)
    .where(eq(signInAttempts.id, id))
    .returning({ id: signInAttempts.id });
  return deleted.length > 0;
}
