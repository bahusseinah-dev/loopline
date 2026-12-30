import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { companies, memberships, type TenantId } from '../../db/schema.ts';

// Every function on a table of a company takes `{ tenantId, ... }` as one object. Lint then
// refuses a function that takes the company and forgets to use it.

const membershipColumns = {
  id: memberships.id,
  tenantId: memberships.tenantId,
  role: memberships.role,
};

export type Membership = Pick<typeof memberships.$inferSelect, keyof typeof membershipColumns>;

export async function findActiveMembership(
  db: Db,
  { tenantId, userId }: { tenantId: TenantId; userId: string },
): Promise<Membership | undefined> {
  const [membership] = await db
    .select(membershipColumns)
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, tenantId),
        eq(memberships.userId, userId),
        isNull(memberships.endedAt),
      ),
    );
  return membership;
}

export async function findCompany(
  db: Db,
  { tenantId }: { tenantId: TenantId },
): Promise<{ id: TenantId; name: string } | undefined> {
  const [company] = await db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(eq(companies.id, tenantId));
  return company;
}
