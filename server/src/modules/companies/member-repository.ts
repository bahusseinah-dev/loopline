import type { Specialty } from '@loopline/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import {
  memberships,
  permissionGrants,
  teamMembers,
  users,
  userSpecialties,
  type TenantId,
} from '../../db/schema.ts';
import type { Membership } from './company-repository.ts';

export type MembershipRow = {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Membership['role'];
  /** In no order. */
  specialties: Specialty[];
  profileCompletedAt: Date | null;
  /** The active permission to invite, if there is one. */
  inviteGrantId: string | null;
  /** Null while the person is a member. */
  endedAt: Date | null;
};

/**
 * Every membership of the company, also the ended ones, the oldest first. One query for both, so
 * somebody who leaves or comes back at this moment is never in both lists, or in none.
 */
export async function findMemberships(
  db: Db,
  { tenantId }: { tenantId: TenantId },
): Promise<MembershipRow[]> {
  return db
    .select({
      id: memberships.id,
      userId: memberships.userId,
      name: users.name,
      email: users.email,
      role: memberships.role,
      specialties: sql<Specialty[]>`array(
        select ${userSpecialties.specialty} from ${userSpecialties}
        where ${userSpecialties.userId} = ${memberships.userId}
      )`,
      profileCompletedAt: users.profileCompletedAt,
      inviteGrantId: permissionGrants.id,
      endedAt: memberships.endedAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(
      permissionGrants,
      // At most one row: an index allows one active permission per membership.
      and(
        eq(permissionGrants.tenantId, memberships.tenantId),
        eq(permissionGrants.membershipId, memberships.id),
        eq(permissionGrants.permission, 'invite_members'),
        isNull(permissionGrants.revokedAt),
      ),
    )
    .where(eq(memberships.tenantId, tenantId))
    .orderBy(asc(memberships.startedAt), asc(memberships.id));
}

/** Whether this membership is of the company, also when it ended. */
export async function isMembership(
  db: Pick<Db, 'select'>,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
): Promise<boolean> {
  const rows = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, membershipId)));
  return rows.length > 0;
}

/**
 * How many CEOs the company has now. It stays true only while the company is locked: everybody who
 * changes a role or a membership, or accepts an invitation, takes that lock first (D191).
 */
export async function countCeos(tx: Tx, { tenantId }: { tenantId: TenantId }): Promise<number> {
  return tx.$count(
    memberships,
    and(
      eq(memberships.tenantId, tenantId),
      eq(memberships.role, 'ceo'),
      isNull(memberships.endedAt),
    ),
  );
}

export async function saveRole(
  tx: Tx,
  {
    tenantId,
    membershipId,
    role,
  }: { tenantId: TenantId; membershipId: string; role: Membership['role'] },
): Promise<void> {
  await tx
    .update(memberships)
    .set({ role })
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, membershipId)));
}

/** The row stays, and the person keeps their account (S2.6). */
export async function saveMembershipEnd(
  tx: Tx,
  { tenantId, membershipId, endedAt }: { tenantId: TenantId; membershipId: string; endedAt: Date },
): Promise<void> {
  await tx
    .update(memberships)
    .set({ endedAt })
    .where(and(eq(memberships.tenantId, tenantId), eq(memberships.id, membershipId)));
}

/** Out of every team they are in now. Returns what they were in each one. */
export async function leaveTeams(
  tx: Tx,
  { tenantId, membershipId, leftAt }: { tenantId: TenantId; membershipId: string; leftAt: Date },
): Promise<{ teamId: string; role: 'scrum_master' | 'developer' }[]> {
  return tx
    .update(teamMembers)
    .set({ leftAt })
    .where(
      and(
        eq(teamMembers.tenantId, tenantId),
        eq(teamMembers.membershipId, membershipId),
        isNull(teamMembers.leftAt),
      ),
    )
    .returning({ teamId: teamMembers.teamId, role: teamMembers.role });
}

/** Every permission that is active, also those in one team. Returns what was taken away. */
export async function revokeAllGrants(
  tx: Tx,
  {
    tenantId,
    membershipId,
    ...values
  }: { tenantId: TenantId; membershipId: string; revokedBy: string; revokedAt: Date },
): Promise<Pick<typeof permissionGrants.$inferSelect, 'permission' | 'teamId'>[]> {
  return tx
    .update(permissionGrants)
    .set(values)
    .where(
      and(
        eq(permissionGrants.tenantId, tenantId),
        eq(permissionGrants.membershipId, membershipId),
        isNull(permissionGrants.revokedAt),
      ),
    )
    .returning({ permission: permissionGrants.permission, teamId: permissionGrants.teamId });
}

export async function insertInviteGrant(
  tx: Tx,
  grant: { tenantId: TenantId; membershipId: string; grantedBy: string; grantedAt: Date },
): Promise<void> {
  await tx.insert(permissionGrants).values({ ...grant, permission: 'invite_members' });
}

/** The row stays, and says who took the permission away and when (D41). */
export async function revokeInviteGrant(
  tx: Tx,
  {
    tenantId,
    membershipId,
    ...values
  }: { tenantId: TenantId; membershipId: string; revokedBy: string; revokedAt: Date },
): Promise<void> {
  await tx
    .update(permissionGrants)
    .set(values)
    .where(
      and(
        eq(permissionGrants.tenantId, tenantId),
        eq(permissionGrants.membershipId, membershipId),
        eq(permissionGrants.permission, 'invite_members'),
        isNull(permissionGrants.revokedAt),
      ),
    );
}
