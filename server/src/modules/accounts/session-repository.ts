import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { sessions, trustedDevices, users } from '../../db/schema.ts';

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
};

export type SignedInUser = Pick<typeof users.$inferSelect, keyof typeof signedInUser>;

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
