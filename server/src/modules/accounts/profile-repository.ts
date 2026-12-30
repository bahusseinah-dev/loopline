import type { Specialty } from '@loopline/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { users, userSpecialties } from '../../db/schema.ts';
import { signedInUser, type SignedInUser } from './session-repository.ts';

/** One query, so a save at the same moment is seen completely or not at all. */
export async function findProfile(
  db: Db,
  userId: string,
): Promise<{ user: SignedInUser; specialties: Specialty[] } | undefined> {
  const rows = await db
    .select({ user: signedInUser, specialty: userSpecialties.specialty })
    .from(users)
    .leftJoin(userSpecialties, eq(userSpecialties.userId, users.id))
    .where(eq(users.id, userId));
  const [first] = rows;
  if (first === undefined) return undefined;
  // Somebody without specialties is one row, with null in it.
  const specialties = rows.flatMap(({ specialty }) => (specialty === null ? [] : [specialty]));
  return { user: first.user, specialties };
}

/**
 * Also locks the user until `tx` ends, so a second save waits here. `profile_completed_at` keeps
 * the time of the first save.
 */
export async function updateProfile(
  tx: Tx,
  userId: string,
  { name, now }: { name: string; now: Date },
): Promise<SignedInUser | undefined> {
  const firstSave = sql.param(now, users.profileCompletedAt);
  const [user] = await tx
    .update(users)
    .set({ name, profileCompletedAt: sql`coalesce(${users.profileCompletedAt}, ${firstSave})` })
    .where(eq(users.id, userId))
    .returning(signedInUser);
  return user;
}

/** Call it after `updateProfile`, which holds the lock. */
export async function replaceSpecialties(
  tx: Tx,
  userId: string,
  specialties: Specialty[],
): Promise<void> {
  await tx.delete(userSpecialties).where(eq(userSpecialties.userId, userId));
  if (specialties.length === 0) return;
  await tx.insert(userSpecialties).values(specialties.map((specialty) => ({ userId, specialty })));
}
