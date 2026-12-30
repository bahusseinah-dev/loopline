import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { companies, memberships, users, type TenantId } from '../../db/schema.ts';

// The only queries that look into more than one company. They have no tenant filter, so each one
// is about one person's own memberships and nothing else.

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
