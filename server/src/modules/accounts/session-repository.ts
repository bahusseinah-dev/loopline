import { and, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { sessions, trustedDevices, users, type TenantId } from '../../db/schema.ts';
import { companyToOpen } from '../companies/across-companies.ts';

export async function insertSession(
  tx: Tx,
  session: { userId: string; tokenHash: string; createdAt: Date; expiresAt: Date },
): Promise<void> {
  await tx.insert(sessions).values(session);
}

/** Does nothing when no open session has this token. */
export async function revokeSession(tx: Tx, tokenHash: string, now: Date): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)));
}

/** Every open session of this user, in every browser. */
export async function revokeUserSessions(tx: Tx, userId: string, now: Date): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

/** Every open session of this user, except the one with this token. */
export async function revokeOtherSessions(
  tx: Tx,
  { userId, tokenHash }: { userId: string; tokenHash: string },
  now: Date,
): Promise<void> {
  await tx
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(sessions.userId, userId),
        ne(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
      ),
    );
}

/** The open session with this token now ends at `until`. False when none is open. */
export async function shortenSession(
  tx: Tx,
  tokenHash: string,
  { now, until }: { now: Date; until: Date },
): Promise<boolean> {
  const open = await tx
    .update(sessions)
    // Never later than it would have ended anyway.
    .set({ expiresAt: sql`least(${sessions.expiresAt}, ${until.toISOString()}::timestamptz)` })
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        isNull(sessions.revokedAt),
      ),
    )
    .returning({ id: sessions.id });
  return open.length > 0;
}

/** Every browser that this user confirmed. Other people's devices there are other rows. */
export async function deleteTrustedDevices(tx: Tx, userId: string): Promise<void> {
  await tx.delete(trustedDevices).where(eq(trustedDevices.userId, userId));
}

export async function insertTrustedDevice(
  tx: Tx,
  device: { userId: string; tokenHash: string; createdAt: Date; lastUsedAt: Date },
): Promise<void> {
  await tx.insert(trustedDevices).values(device);
}

// The columns are named one by one, so the password hash never travels with a request.
export const signedInUser = {
  id: users.id,
  name: users.name,
  email: users.email,
  locale: users.locale,
  profileCompletedAt: users.profileCompletedAt,
  /** Null for somebody without a company. */
  companyId: companyToOpen,
};

export type SignedInUser = Pick<
  typeof users.$inferSelect,
  Exclude<keyof typeof signedInUser, 'companyId'>
> & { companyId: TenantId | null };

/** The user of a session that is not expired and not revoked. */
export async function findSessionUser(
  db: Db,
  tokenHash: string,
  now: Date,
): Promise<SignedInUser | undefined> {
  const [user] = await db
    .select(signedInUser)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now),
        isNull(sessions.revokedAt),
      ),
    );
  return user;
}

/**
 * The email of this account, only if its owner proved that it is theirs. Every account of today
 * did, but the column allows one that did not, and an invitation must not open for it (D38).
 */
export async function findVerifiedEmail(
  db: Pick<Db, 'select'>,
  userId: string,
): Promise<string | undefined> {
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, userId), isNotNull(users.emailVerifiedAt)));
  return user?.email;
}
