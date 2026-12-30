import { and, desc, eq, gt } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { companies, memberships, type TenantId } from '../../db/schema.ts';

// The only queries that look into more than one company. They have no tenant filter, so each one
// is about one person's own memberships and nothing else.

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
