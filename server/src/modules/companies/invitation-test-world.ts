import { randomUUID } from 'node:crypto';
import type { CreateInvitationRequest } from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import type { Response } from 'supertest';
import type { Database } from '../../db/client.ts';
import {
  companies,
  memberships,
  permissionGrants,
  teamMembers,
  teams,
  type TenantId,
} from '../../db/schema.ts';
import { inTwoCompanies, type CompanyWorld, type Person } from './company-test-world.ts';
import type { InvitationLimits } from './invitation-limits.ts';

export const INVITATIONS = '/api/invitations';
export const NEW = 'new@example.com';

export type InviteWorld = CompanyWorld & {
  invite: (
    person: Person,
    input?: Partial<CreateInvitationRequest>,
    company?: string,
  ) => Promise<Response>;
  membershipOf: (person: Person, tenantId?: TenantId) => Promise<string>;
  /** Gives the permission to invite. */
  grantTo: (person: Person, changes?: { tenantId?: TenantId; revoked?: boolean }) => Promise<void>;
  addTeam: (options?: {
    tenantId?: TenantId;
    archived?: boolean;
    scrumMaster?: Person;
    developer?: Person;
  }) => Promise<string>;
  addCompanies: (count: number, ceo: Person) => Promise<TenantId[]>;
};

/** Two companies, and what a test of invitations needs in them. */
export async function inInviteWorld(
  database: Database,
  run: (world: InviteWorld) => Promise<void>,
  invitationLimits: Partial<InvitationLimits> = {},
): Promise<void> {
  const { db } = database;
  await inTwoCompanies(
    database,
    async (world) => {
      const { nasaq } = world;
      const membershipOf: InviteWorld['membershipOf'] = async (person, tenantId = nasaq) => {
        const [row] = await db
          .select({ id: memberships.id })
          .from(memberships)
          .where(and(eq(memberships.userId, person.id), eq(memberships.tenantId, tenantId)));
        if (row === undefined) throw new Error('no membership was found');
        return row.id;
      };
      await run({
        ...world,
        membershipOf,
        invite: (person, input = {}, company = nasaq) =>
          person.send('post', INVITATIONS, {
            company,
            body: { email: NEW, role: 'employee', ...input },
          }),
        grantTo: async (person, { tenantId = nasaq, revoked = false } = {}) => {
          const membershipId = await membershipOf(person, tenantId);
          await db.insert(permissionGrants).values({
            tenantId,
            membershipId,
            permission: 'invite_members',
            grantedBy: membershipId,
            revokedAt: revoked ? new Date() : null,
          });
        },
        addTeam: async ({ tenantId = nasaq, archived, scrumMaster, developer } = {}) => {
          const [team] = await db
            .insert(teams)
            .values({ tenantId, name: randomUUID(), archivedAt: archived ? new Date() : null })
            .returning();
          if (team === undefined) throw new Error('no team was returned');
          const people = [
            [scrumMaster, 'scrum_master'],
            [developer, 'developer'],
          ] as const;
          for (const [person, role] of people) {
            if (person === undefined) continue;
            const membershipId = await membershipOf(person, tenantId);
            await db.insert(teamMembers).values({ tenantId, teamId: team.id, membershipId, role });
          }
          return team.id;
        },
        addCompanies: async (count, ceo) => {
          const rows = await db
            .insert(companies)
            .values(Array.from({ length: count }, (_, n) => ({ name: `Company ${String(n)}` })))
            .returning({ id: companies.id });
          await db
            .insert(memberships)
            .values(rows.map(({ id }) => ({ tenantId: id, userId: ceo.id, role: 'ceo' as const })));
          return rows.map(({ id }) => id);
        },
      });
    },
    { invitationLimits },
  );
}

/** The token in the link of an email. */
export function tokenIn(message: { text: string } | undefined): string {
  const token = /\/invitations#([\w-]{43})$/m.exec(message?.text ?? '')?.[1];
  if (token === undefined) throw new Error('there is no link in the email');
  return token;
}
