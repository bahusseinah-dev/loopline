import { and, eq, isNull } from 'drizzle-orm';
import type { Db, Tx } from '../../db/client.ts';
import { companies, memberships, users, type TenantId } from '../../db/schema.ts';
import { signedInUser, type SignedInUser } from '../accounts/session-repository.ts';

// Every function on a table of a company takes `{ tenantId, ... }` as one object. Lint then
// refuses a function that takes the company and forgets to use it.

const membershipColumns = {
  id: memberships.id,
  tenantId: memberships.tenantId,
  role: memberships.role,
};

export type Membership = Pick<typeof memberships.$inferSelect, keyof typeof membershipColumns>;

export async function findActiveMembership(
  db: Pick<Db, 'select'>,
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

/** Its id is the `tenantId` of everything that is added to it. */
export async function insertCompany(
  tx: Tx,
  company: { name: string; createdAt: Date },
): Promise<TenantId> {
  const [row] = await tx.insert(companies).values(company).returning({ id: companies.id });
  if (row === undefined) throw new Error('the company was not returned');
  return row.id;
}

export async function insertMembership(
  tx: Tx,
  {
    tenantId,
    ...membership
  }: { tenantId: TenantId; userId: string; role: Membership['role']; startedAt: Date },
): Promise<string> {
  const [row] = await tx
    .insert(memberships)
    .values({ tenantId, ...membership })
    .returning({ id: memberships.id });
  if (row === undefined) throw new Error('the membership was not returned');
  return row.id;
}

/** The company that this person's next sign-in opens. */
export async function saveLastCompany(
  tx: Tx,
  { tenantId, userId }: { tenantId: TenantId; userId: string },
): Promise<SignedInUser | undefined> {
  const [user] = await tx
    .update(users)
    .set({ lastCompanyId: tenantId })
    .where(eq(users.id, userId))
    .returning(signedInUser);
  return user;
}
