import type { FormerMember, Member, MembersResponse } from '@loopline/shared';
import type { Db, Tx } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import { inOrder } from '../accounts/profile-service.ts';
import { insertActivity } from './activity-log-repository.ts';
import type { Membership } from './company-repository.ts';
import {
  endInvitation,
  lockCompany,
  lockInviteGrant,
  lockMembership,
  lockPendingCeoInvitations,
} from './invitation-repository.ts';
import {
  countCeos,
  findMemberships,
  insertInviteGrant,
  isMembership,
  revokeInviteGrant,
  saveRole,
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
  /**
   * Makes an employee a CEO, or a CEO an employee, also themselves (UC16). Throws NOT_FOUND,
   * FORBIDDEN, STALE_STATE or LAST_CEO.
   */
  changeRole: (requested: Membership, targetId: string, role: Membership['role']) => Promise<void>;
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

/** Whose membership changes, who does it, and when. */
type MemberChange = {
  tenantId: Membership['tenantId'];
  membershipId: string;
  actorId: string;
  now: Date;
};

/** A company always keeps one CEO (D37). Call it with the company locked. */
async function requireAnotherCeo(tx: Tx, { tenantId, role }: Membership): Promise<void> {
  if (role === 'ceo' && (await countCeos(tx, { tenantId })) < 2) throw new AppError('LAST_CEO');
}

/** Call it when the permission is locked. */
async function takePermission(
  tx: Tx,
  { tenantId, membershipId, actorId, now }: MemberChange,
): Promise<void> {
  await revokeInviteGrant(tx, { tenantId, membershipId, revokedBy: actorId, revokedAt: now });
  await insertActivity(tx, {
    tenantId,
    actorId,
    action: 'permission_revoked',
    targetType: 'membership',
    targetId: membershipId,
    teamId: null,
    details: { permission: 'invite_members' },
    createdAt: now,
  });
}

/**
 * An invitation for the role `ceo` does not outlive the CEO who sent it. Otherwise they could invite
 * a second email of their own, and come back as a CEO (D173).
 */
async function cancelCeoInvitations(
  tx: Tx,
  { tenantId, membershipId, actorId, now }: MemberChange,
): Promise<void> {
  const sent = await lockPendingCeoInvitations(tx, { tenantId, invitedBy: membershipId });
  for (const { id, email, teamId } of sent) {
    await endInvitation(tx, { tenantId, id, status: 'cancelled', respondedAt: now });
    await insertActivity(tx, {
      tenantId,
      actorId,
      action: 'invitation_cancelled',
      targetType: 'invitation',
      targetId: id,
      teamId,
      details: { email, role: 'ceo' },
      createdAt: now,
    });
  }
}

export function createMemberService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): MemberService {
  const { db, now: clock = () => new Date() } = options;

  /**
   * What every change that a CEO makes to a member has in common: the permission, and the locks in
   * the order of an invitation: company, actor, target. `target` is undefined when the membership
   * ended. With the company locked, two CEOs cannot lock each other's memberships at the same time.
   */
  async function changeMember(
    { id: actorId, tenantId, role }: Membership,
    targetId: string,
    change: (
      tx: Tx,
      locked: { target: Membership | undefined; actorId: string; now: Date },
    ) => Promise<void>,
  ): Promise<void> {
    const wanted = { tenantId, membershipId: targetId };
    // Before the permission (G1). A former member is found too, and refused further below.
    if (!(await isMembership(db, wanted))) throw new AppError('NOT_FOUND');
    // Here too, so that an employee never holds up the company with its lock.
    if (role !== 'ceo') throw new AppError('FORBIDDEN');

    await db.transaction(async (tx) => {
      await lockCompany(tx, { tenantId });
      const actor = await lockMembership(tx, { tenantId, membershipId: actorId });
      // Changed since the request began, for example while it waited for a lock.
      if (actor === undefined) throw new AppError('NOT_A_MEMBER');
      if (actor.role !== 'ceo') throw new AppError('FORBIDDEN');
      const target = await lockMembership(tx, wanted);
      // After the locks, so that a request that had to wait does not save an old time.
      await change(tx, { target, actorId, now: clock() });
    });
  }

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

    setInvitePermission: async (requested, targetId, change) => {
      await changeMember(requested, targetId, async (tx, { target, actorId, now }) => {
        // A former member, or a CEO, who can invite without it (D162).
        if (target?.role !== 'employee') throw new AppError('STALE_STATE');
        const { tenantId, id: membershipId } = target;
        const isGranted = await lockInviteGrant(tx, { tenantId, membershipId });
        if (change === 'revoke') {
          if (!isGranted) throw new AppError('STALE_STATE');
          await takePermission(tx, { tenantId, membershipId, actorId, now });
          return;
        }
        if (isGranted) throw new AppError('ALREADY_GRANTED');
        await insertInviteGrant(tx, { tenantId, membershipId, grantedBy: actorId, grantedAt: now });
        await insertActivity(tx, {
          tenantId,
          actorId,
          action: 'permission_granted',
          targetType: 'membership',
          targetId,
          teamId: null,
          details: { permission: 'invite_members' },
          createdAt: now,
        });
      });
    },

    changeRole: async (requested, targetId, role) => {
      await changeMember(requested, targetId, async (tx, { target, actorId, now }) => {
        // A former member, or somebody who has this role already.
        if (target === undefined || target.role === role) throw new AppError('STALE_STATE');
        const { tenantId, id: membershipId } = target;
        if (role === 'employee') await requireAnotherCeo(tx, target);

        await saveRole(tx, { tenantId, membershipId, role });
        await insertActivity(tx, {
          tenantId,
          actorId,
          action: role === 'ceo' ? 'member_promoted' : 'member_demoted',
          targetType: 'membership',
          targetId,
          teamId: null,
          details: {},
          createdAt: now,
        });
        if (role === 'employee') {
          await cancelCeoInvitations(tx, { tenantId, membershipId, actorId, now });
        } else if (await lockInviteGrant(tx, { tenantId, membershipId })) {
          // Otherwise it would come back by itself with a later demotion (D162).
          await takePermission(tx, { tenantId, membershipId, actorId, now });
        }
      });
    },
  };
}
