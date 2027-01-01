import type { FormerMember, Member, MembersResponse } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import { inOrder } from '../accounts/profile-service.ts';
import type { Membership } from './company-repository.ts';
import { findMemberships, type MembershipRow } from './member-repository.ts';

export type MemberService = {
  /** Everybody who is or was in the company, for every active member (UC11, D160). */
  listMembers: (membership: Membership) => Promise<MembersResponse>;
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

export function createMemberService({ db }: { db: Db }): MemberService {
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
  };
}
