import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import {
  activityLog,
  companies,
  invitations,
  memberships,
  teams,
  users,
  type TenantId,
} from '../../db/schema.ts';
import { INVITING } from './activity-log-repository.ts';
import type { InvitationStatus } from './invitation-repository.ts';

// The only queries that look into more than one company. They have no tenant filter, so each one
// is about one person's own memberships, or about invitations that this person received: they have
// the token of the email, or an account with the invited email. An invited person is not in the
// company yet, so the company comes from the invitation and not from a membership (D174).

/**
 * The company to open for a user, as a column of a query on `users`: the last one they used if
 * they are still a member, otherwise the active membership that started last, otherwise null.
 *
 * The outer sql`` is needed. Drizzle leaves the table name out of columns directly inside a
 * selected sql``, when the query has one table, and `id` would then be the one of `memberships`.
 */
export const companyToOpen = sql<TenantId | null>`${sql`(
  select ${memberships.tenantId} from ${memberships}
  where ${memberships.userId} = ${users.id} and ${memberships.endedAt} is null
  order by ${memberships.tenantId} is not distinct from ${users.lastCompanyId} desc,
    ${memberships.startedAt} desc, ${memberships.id} desc
  limit 1
)`}`;

export type CreatedCompany = {
  tenantId: TenantId;
  name: string;
  createdAt: Date;
  role: (typeof memberships.$inferSelect)['role'];
  /** Null while the person who created it is still a member. */
  endedAt: Date | null;
};

/**
 * The companies that this person created after `after`, newest first. Creating a company gives it
 * and the membership of its creator the same time. Everybody else joins later, also another CEO,
 * and so does a creator who left and came back.
 */
export async function findCreatedCompanies(
  tx: Tx,
  { userId, after, limit }: { userId: string; after: Date; limit: number },
): Promise<CreatedCompany[]> {
  return tx
    .select({
      tenantId: companies.id,
      name: companies.name,
      createdAt: companies.createdAt,
      role: memberships.role,
      endedAt: memberships.endedAt,
    })
    .from(memberships)
    .innerJoin(
      companies,
      and(eq(companies.id, memberships.tenantId), eq(companies.createdAt, memberships.startedAt)),
    )
    .where(and(eq(memberships.userId, userId), gt(companies.createdAt, after)))
    .orderBy(desc(companies.createdAt))
    .limit(limit);
}

/** When this person last invited somebody, newest first, in all their companies together. */
export async function findInvitingTimesOfPerson(
  tx: Tx,
  { userId, after, limit }: { userId: string; after: Date; limit: number },
): Promise<Date[]> {
  const rows = await tx
    .select({ createdAt: activityLog.createdAt })
    .from(memberships)
    .innerJoin(
      activityLog,
      // The company too, although the member alone would do: the index begins with it.
      and(
        eq(activityLog.tenantId, memberships.tenantId),
        eq(activityLog.actorId, memberships.id),
        gt(activityLog.createdAt, after),
        inArray(activityLog.action, INVITING),
      ),
    )
    .where(eq(memberships.userId, userId))
    .orderBy(desc(activityLog.createdAt))
    .limit(limit);
  return rows.map((row) => row.createdAt);
}

export type FoundInvitation = {
  id: string;
  tenantId: TenantId;
  companyName: string;
  email: string;
  inviterName: string;
  message: string | null;
  role: (typeof memberships.$inferSelect)['role'];
  /** Null also when the team was archived since: the person then joins without one (UC09). */
  teamName: string | null;
  status: InvitationStatus;
  expiresAt: Date;
};

function selectInvitations(db: Db) {
  return (
    db
      .select({
        id: invitations.id,
        tenantId: invitations.tenantId,
        companyName: companies.name,
        email: invitations.email,
        inviterName: users.name,
        message: invitations.message,
        role: invitations.role,
        teamName: teams.name,
        status: invitations.status,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .innerJoin(companies, eq(companies.id, invitations.tenantId))
      // Also an inviter who left since.
      .innerJoin(memberships, eq(memberships.id, invitations.invitedBy))
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(teams, and(eq(teams.id, invitations.teamId), isNull(teams.archivedAt)))
  );
}

/** In any letter case (D33). */
const sentTo = (email: string) => eq(sql`lower(${invitations.email})`, sql`lower(${email})`);

/** In every state, because an old link has to say what happened to it. */
export async function findInvitationByToken(
  db: Db,
  { tokenHash }: { tokenHash: string },
): Promise<FoundInvitation | undefined> {
  const [invitation] = await selectInvitations(db).where(eq(invitations.tokenHash, tokenHash));
  return invitation;
}

/** What this email can answer now, the newest first. */
export async function findOpenInvitations(
  db: Db,
  { email, now }: { email: string; now: Date },
): Promise<FoundInvitation[]> {
  return selectInvitations(db)
    .where(and(sentTo(email), eq(invitations.status, 'pending'), gt(invitations.expiresAt, now)))
    .orderBy(desc(invitations.expiresAt), desc(invitations.id));
}

/** Undefined also for an invitation to another email, so nobody learns that it exists. */
export async function findInvitationSentTo(
  tx: Tx,
  { id, email }: { id: string; email: string },
): Promise<{ tenantId: TenantId; teamId: string | null } | undefined> {
  const [invitation] = await tx
    .select({ tenantId: invitations.tenantId, teamId: invitations.teamId })
    .from(invitations)
    .where(and(eq(invitations.id, id), sentTo(email)));
  return invitation;
}
