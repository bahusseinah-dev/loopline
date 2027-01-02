import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import {
  companies,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  teams,
  users,
  type TenantId,
} from '../../db/schema.ts';
import type { Membership } from './company-repository.ts';

/**
 * Until `tx` ends, other invitations of this company wait here. So two of them cannot both take the
 * last free place of a limit, or both invite the same email. NO KEY: a plain FOR UPDATE would also
 * stop everything else that adds a row to the company.
 */
export async function lockCompany(
  tx: Tx,
  { tenantId }: { tenantId: TenantId },
): Promise<{ name: string } | undefined> {
  const [company] = await tx
    .select({ name: companies.name })
    .from(companies)
    .where(eq(companies.id, tenantId))
    .for('no key update');
  return company;
}

/** The newest state of an active membership. Until `tx` ends, nobody can end it or change its role. */
export async function lockMembership(
  tx: Tx,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
): Promise<Membership | undefined> {
  const [membership] = await tx
    .select({ id: memberships.id, tenantId: memberships.tenantId, role: memberships.role })
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.id, membershipId),
        isNull(memberships.endedAt),
      ),
    )
    .for('update');
  return membership;
}

function activeInviteGrant(
  db: Pick<Db, 'select'>,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
) {
  return db
    .select({ id: permissionGrants.id })
    .from(permissionGrants)
    .where(
      and(
        eq(permissionGrants.tenantId, tenantId),
        eq(permissionGrants.membershipId, membershipId),
        eq(permissionGrants.permission, 'invite_members'),
        isNull(permissionGrants.revokedAt),
      ),
    );
}

export async function hasInviteGrant(
  db: Pick<Db, 'select'>,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
): Promise<boolean> {
  return (await activeInviteGrant(db, { tenantId, membershipId })).length > 0;
}

/** The same, and nobody can revoke it until `tx` ends. */
export async function lockInviteGrant(
  tx: Tx,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
): Promise<boolean> {
  return (await activeInviteGrant(tx, { tenantId, membershipId }).for('update')).length > 0;
}

/** Until `tx` ends, nobody can archive the team. */
export async function lockTeam(
  tx: Tx,
  { tenantId, teamId }: { tenantId: TenantId; teamId: string },
): Promise<{ archivedAt: Date | null } | undefined> {
  const [team] = await tx
    .select({ archivedAt: teams.archivedAt })
    .from(teams)
    .where(and(eq(teams.tenantId, tenantId), eq(teams.id, teamId)))
    .for('update');
  return team;
}

/** Whether this member is the Scrum Master of the team. If so, that stays true until `tx` ends. */
export async function lockScrumMaster(
  tx: Tx,
  { tenantId, teamId, membershipId }: { tenantId: TenantId; teamId: string; membershipId: string },
): Promise<boolean> {
  const rows = await tx
    .select({ id: teamMembers.id })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.tenantId, tenantId),
        eq(teamMembers.teamId, teamId),
        eq(teamMembers.membershipId, membershipId),
        eq(teamMembers.role, 'scrum_master'),
        isNull(teamMembers.leftAt),
      ),
    )
    .for('update');
  return rows.length > 0;
}

/** Whether somebody with this email, in any letter case, is in the company now. */
export async function isActiveMember(
  tx: Tx,
  { tenantId, email }: { tenantId: TenantId; email: string },
): Promise<boolean> {
  const rows = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        isNull(memberships.endedAt),
        eq(sql`lower(${users.email})`, sql`lower(${email})`),
      ),
    );
  return rows.length > 0;
}

/** The pending invitation of this email, in any letter case. It can be expired. */
export async function lockPendingInvitation(
  tx: Tx,
  { tenantId, email }: { tenantId: TenantId; email: string },
): Promise<{ id: string; expiresAt: Date } | undefined> {
  const [invitation] = await tx
    .select({ id: invitations.id, expiresAt: invitations.expiresAt })
    .from(invitations)
    .where(
      and(
        eq(invitations.tenantId, tenantId),
        eq(sql`lower(${invitations.email})`, sql`lower(${email})`),
        eq(invitations.status, 'pending'),
      ),
    )
    .for('update');
  return invitation;
}

/** The pending invitations for the role `ceo` that one member sent, also the expired ones. */
export async function lockPendingCeoInvitations(
  tx: Tx,
  { tenantId, invitedBy }: { tenantId: TenantId; invitedBy: string },
): Promise<{ id: string; email: string; teamId: string | null }[]> {
  return tx
    .select({ id: invitations.id, email: invitations.email, teamId: invitations.teamId })
    .from(invitations)
    .where(
      and(
        eq(invitations.tenantId, tenantId),
        eq(invitations.invitedBy, invitedBy),
        eq(invitations.role, 'ceo'),
        eq(invitations.status, 'pending'),
      ),
    )
    .orderBy(asc(invitations.id))
    .for('update');
}

export type InvitationValues = {
  email: string;
  role: Membership['role'];
  teamId: string | null;
  message: string | null;
  tokenHash: string;
  /** A membership. */
  invitedBy: string;
  expiresAt: Date;
};

export type SavedInvitation = { id: string } & Pick<
  InvitationValues,
  'email' | 'role' | 'teamId' | 'expiresAt'
>;

const savedColumns = {
  id: invitations.id,
  email: invitations.email,
  role: invitations.role,
  teamId: invitations.teamId,
  expiresAt: invitations.expiresAt,
};

export async function insertInvitation(
  tx: Tx,
  { tenantId, ...values }: { tenantId: TenantId; createdAt: Date } & InvitationValues,
): Promise<SavedInvitation> {
  const [row] = await tx
    .insert(invitations)
    .values({ tenantId, ...values })
    .returning(savedColumns);
  if (row === undefined) throw new Error('the invitation was not returned');
  return row;
}

/**
 * Makes an expired invitation a new one. Every value is replaced and nothing of the old one stays:
 * otherwise an employee could renew an invitation for a `ceo` and give out that role (D166).
 */
export async function replaceInvitation(
  tx: Tx,
  { tenantId, id, ...values }: { tenantId: TenantId; id: string } & InvitationValues,
): Promise<SavedInvitation> {
  const [row] = await tx
    .update(invitations)
    .set(values)
    .where(and(eq(invitations.tenantId, tenantId), eq(invitations.id, id)))
    .returning(savedColumns);
  if (row === undefined) throw new Error('the invitation was not returned');
  return row;
}

export type InvitationStatus = (typeof invitations.$inferSelect)['status'];

export type InvitationRow = {
  email: string;
  role: Membership['role'];
  teamId: string | null;
  message: string | null;
  status: InvitationStatus;
  /** A membership. */
  invitedBy: string;
  expiresAt: Date;
};

function selectInvitation(tx: Tx, { tenantId, id }: { tenantId: TenantId; id: string }) {
  return tx
    .select({
      email: invitations.email,
      role: invitations.role,
      teamId: invitations.teamId,
      message: invitations.message,
      status: invitations.status,
      invitedBy: invitations.invitedBy,
      expiresAt: invitations.expiresAt,
    })
    .from(invitations)
    .where(and(eq(invitations.tenantId, tenantId), eq(invitations.id, id)));
}

/** To learn what else has to be locked before the invitation itself. */
export async function findInvitation(
  tx: Tx,
  { tenantId, id }: { tenantId: TenantId; id: string },
): Promise<InvitationRow | undefined> {
  const [invitation] = await selectInvitation(tx, { tenantId, id });
  return invitation;
}

/** The newest state of one invitation. Until `tx` ends, nobody else can answer or change it. */
export async function lockInvitation(
  tx: Tx,
  { tenantId, id }: { tenantId: TenantId; id: string },
): Promise<InvitationRow | undefined> {
  const [invitation] = await selectInvitation(tx, { tenantId, id }).for('update');
  return invitation;
}

/** A new token ends the old link, because only the hash of the newest one is stored. */
export async function renewLink(
  tx: Tx,
  {
    tenantId,
    id,
    ...values
  }: { tenantId: TenantId; id: string } & Pick<
    InvitationValues,
    'tokenHash' | 'invitedBy' | 'expiresAt'
  >,
): Promise<SavedInvitation> {
  const [row] = await tx
    .update(invitations)
    .set(values)
    .where(and(eq(invitations.tenantId, tenantId), eq(invitations.id, id)))
    .returning(savedColumns);
  if (row === undefined) throw new Error('the invitation was not returned');
  return row;
}

export type Inviter = { name: string; email: string; locale: 'ar' | 'en' };

/** The person behind a membership. Undefined when they are not in the company any more. */
export async function findActiveInviter(
  tx: Tx,
  { tenantId, membershipId }: { tenantId: TenantId; membershipId: string },
): Promise<Inviter | undefined> {
  const [inviter] = await tx
    .select({ name: users.name, email: users.email, locale: users.locale })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.id, membershipId),
        isNull(memberships.endedAt),
      ),
    );
  return inviter;
}

export type ListedInvitation = {
  id: string;
  email: string;
  role: Membership['role'];
  teamName: string | null;
  inviterName: string;
  status: InvitationStatus;
  expiresAt: Date;
  respondedAt: Date | null;
};

/**
 * The invitations of the company, or only those that one member sent. Those without an answer come
 * first. In each part the newest first, and a resent one is new again.
 */
export async function findSentInvitations(
  db: Db,
  { tenantId, invitedBy }: { tenantId: TenantId; invitedBy: string | undefined },
): Promise<ListedInvitation[]> {
  return (
    db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        teamName: teams.name,
        inviterName: users.name,
        status: invitations.status,
        expiresAt: invitations.expiresAt,
        respondedAt: invitations.respondedAt,
      })
      .from(invitations)
      // Also an inviter who left since.
      .innerJoin(memberships, eq(memberships.id, invitations.invitedBy))
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(teams, eq(teams.id, invitations.teamId))
      .where(
        and(
          eq(invitations.tenantId, tenantId),
          invitedBy === undefined ? undefined : eq(invitations.invitedBy, invitedBy),
        ),
      )
      .orderBy(
        desc(eq(invitations.status, 'pending')),
        desc(sql`coalesce(${invitations.respondedAt}, ${invitations.expiresAt})`),
        desc(invitations.id),
      )
  );
}

export async function endInvitation(
  tx: Tx,
  {
    tenantId,
    id,
    ...values
  }: {
    tenantId: TenantId;
    id: string;
    status: Exclude<InvitationStatus, 'pending'>;
    respondedAt: Date;
  },
): Promise<void> {
  await tx
    .update(invitations)
    .set(values)
    .where(and(eq(invitations.tenantId, tenantId), eq(invitations.id, id)));
}

/** Somebody who just joined the company, so they cannot be in the team already. */
export async function insertDeveloper(
  tx: Tx,
  {
    tenantId,
    ...member
  }: { tenantId: TenantId; teamId: string; membershipId: string; joinedAt: Date },
): Promise<void> {
  await tx.insert(teamMembers).values({ tenantId, ...member, role: 'developer' });
}
