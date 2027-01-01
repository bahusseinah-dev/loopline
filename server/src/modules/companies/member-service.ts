import type { FormerMember, Member, MembersResponse } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { inOrder } from '../accounts/profile-service.ts';
import { insertActivity } from './activity-log-repository.ts';
import type { Membership } from './company-repository.ts';
import { lockCompany, lockInviteGrant, lockMembership } from './invitation-repository.ts';
import {
  findMemberships,
  insertInviteGrant,
  isMembership,
  revokeInviteGrant,
  type MembershipRow,
} from './member-repository.ts';

export type MemberService = {
  /** Everybody who is or was in the company, for every active member (UC11, D160). */
  listMembers: (membership: Membership) => Promise<MembersResponse>;
  /**
   * Gives an employee the permission to invite, or takes it away (UC17). It counts from the next
   * request of that person. Throws NOT_FOUND, FORBIDDEN, STALE_STATE or ALREADY_GRANTED.
   */
  setInvitePermission: (
    requested: Membership,
    targetId: string,
    change: 'grant' | 'revoke',
  ) => Promise<void>;
};

const isActive = ({ endedAt }: MembershipRow) => endedAt === null;

/** One row per person who left and did not come back: their latest, the last who left first. */
function formerOf(rows: MembershipRow[]): FormerMember[] {
  const seen = new Set(rows.filter(isActive).map(({ userId }) => userId));
  return rows
    .flatMap(({ endedAt, ...row }) => (endedAt === null ? [] : [{ ...row, endedAt }]))
    .toSorted((a, b) => b.endedAt.getTime() - a.endedAt.getTime())
    .filter(({ userId }) => {
      const isLatest = !seen.has(userId);
      seen.add(userId);
      return isLatest;
    })
    .map(({ id, name, email, role, endedAt }) => ({
      id,
      name,
      email,
      role,
      endedAt: endedAt.toISOString(),
    }));
}

export function createMemberService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): MemberService {
  const { db, now: clock = () => new Date() } = options;

  return {
    listMembers: async ({ id: ownId, tenantId }) => {
      const rows = await findMemberships(db, { tenantId });
      const active = rows.filter(isActive).map((row): Member => ({
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        specialties: inOrder(row.specialties),
        profileCompleted: row.profileCompletedAt !== null,
        hasInvitePermission: row.inviteGrantId !== null,
        isYou: row.id === ownId,
      }));
      return { active, former: formerOf(rows) };
    },

    setInvitePermission: async ({ id: actorId, tenantId, role }, targetId, change) => {
      const target = { tenantId, membershipId: targetId };
      // Before the permission (G1). A former member is found too, and refused further below.
      if (!(await isMembership(db, target))) throw new AppError('NOT_FOUND');
      // Here too, so that an employee never holds up the company with its lock.
      if (role !== 'ceo') throw new AppError('FORBIDDEN');

      await db.transaction(async (tx) => {
        // The order of an invitation: company, membership, grant. With the company locked, two
        // CEOs cannot lock each other's memberships at the same time.
        await lockCompany(tx, { tenantId });
        const actor = await lockMembership(tx, { tenantId, membershipId: actorId });
        // Changed since the request began, for example while it waited for a lock.
        if (actor === undefined) throw new AppError('NOT_A_MEMBER');
        if (actor.role !== 'ceo') throw new AppError('FORBIDDEN');
        // A former member, or a CEO, who can invite without it (D162).
        if ((await lockMembership(tx, target))?.role !== 'employee') {
          throw new AppError('STALE_STATE');
        }
        const isGranted = await lockInviteGrant(tx, target);
        const now = clock();
        if (change === 'grant') {
          if (isGranted) throw new AppError('ALREADY_GRANTED');
          await insertInviteGrant(tx, { ...target, grantedBy: actorId, grantedAt: now });
        } else {
          if (!isGranted) throw new AppError('STALE_STATE');
          await revokeInviteGrant(tx, { ...target, revokedBy: actorId, revokedAt: now });
        }
        await insertActivity(tx, {
          tenantId,
          actorId,
          action: change === 'grant' ? 'permission_granted' : 'permission_revoked',
          targetType: 'membership',
          targetId,
          teamId: null,
          details: { permission: 'invite_members' },
          createdAt: now,
        });
      });
    },
  };
}
