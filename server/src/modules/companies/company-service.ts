import type { CompanyResponse, CreateCompanyRequest } from '@loopline/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import type { TenantId } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import type { SignedInUser } from '../accounts/session-service.ts';
import { lockUser } from '../accounts/sign-in-repository.ts';
import { findCreatedCompanies } from './across-companies.ts';
import {
  findActiveMembership,
  findCompany,
  insertCompany,
  insertMembership,
  saveLastCompany,
  type Membership,
} from './company-repository.ts';
import { hasInviteGrant } from './invitation-repository.ts';

/** The same name again within this time is a double click, or a retry after a lost answer (D149). */
const REPEAT_MS = 60_000;

/** New companies per person. Those that the person left count too. */
const CREATE_LIMIT = { max: 10, windowMs: 24 * 60 * 60_000 };

export type { Membership };

export type CompanyService = {
  /**
   * The user's active membership in the company that the request names. Throws NOT_A_MEMBER, and
   * the same for a company that does not exist, so nobody learns which ones do.
   */
  requireMembership: (userId: string, companyId: string | undefined) => Promise<Membership>;
  getCompany: (membership: Membership) => Promise<CompanyResponse>;
  /** Makes the user the CEO of a new company, which opens from now on (UC08). */
  createCompany: (
    userId: string,
    input: CreateCompanyRequest,
  ) => Promise<{ user: SignedInUser; company: CompanyResponse }>;
};

/** What the pages use to offer inviting. Every request about invitations checks it again. */
async function canInvite(
  db: Pick<Db, 'select'>,
  { id: membershipId, tenantId, role }: Membership,
): Promise<boolean> {
  return role === 'ceo' || hasInviteGrant(db, { tenantId, membershipId });
}

export function createCompanyService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): CompanyService {
  const { db, now: clock = () => new Date() } = options;

  return {
    requireMembership: async (userId, companyId) => {
      // PostgreSQL would fail on text that is not an id.
      if (!z.uuid().safeParse(companyId).success) throw new AppError('NOT_A_MEMBER');
      // Only a claim here. The query below is what proves it.
      const tenantId = companyId as TenantId;
      const membership = await findActiveMembership(db, { tenantId, userId });
      if (membership === undefined) throw new AppError('NOT_A_MEMBER');
      return membership;
    },

    getCompany: async (membership) => {
      const { tenantId, role } = membership;
      const company = await findCompany(db, { tenantId });
      if (company === undefined) throw new Error('the company of the membership was not found');
      return { ...company, role, canInvite: await canInvite(db, membership) };
    },

    createCompany: async (userId, { name }) =>
      db.transaction(async (tx) => {
        // A second request of this person waits here, and then sees what the first one saved.
        if ((await lockUser(tx, userId)) === undefined) {
          throw new Error('the user of the session was not found');
        }
        const now = clock();
        const created = await findCreatedCompanies(tx, {
          userId,
          after: new Date(now.getTime() - CREATE_LIMIT.windowMs),
          limit: CREATE_LIMIT.max,
        });

        const repeated = created.find(
          (company) =>
            company.name === name &&
            company.endedAt === null &&
            company.createdAt.getTime() > now.getTime() - REPEAT_MS,
        );
        const open = async (tenantId: TenantId) => {
          const user = await saveLastCompany(tx, { tenantId, userId });
          if (user === undefined) throw new Error('the user of the session was not found');
          // Read again: a repeated one can have another role by now.
          const membership = await findActiveMembership(tx, { tenantId, userId });
          if (membership === undefined) throw new Error('the new membership was not found');
          const { role } = membership;
          return {
            user,
            company: { id: tenantId, name, role, canInvite: await canInvite(tx, membership) },
          };
        };
        // Before the limit, so that the answer of the last allowed one can also be repeated.
        if (repeated !== undefined) return open(repeated.tenantId);

        // Newest first, so this is the one that has to leave the window.
        const blocking = created[CREATE_LIMIT.max - 1];
        if (blocking !== undefined) {
          const waitMs = blocking.createdAt.getTime() + CREATE_LIMIT.windowMs - now.getTime();
          throw new AppError('TOO_MANY_ATTEMPTS', { retryAfterSeconds: Math.ceil(waitMs / 1_000) });
        }

        const tenantId = await insertCompany(tx, { name, createdAt: now });
        // The same time as the company: that is how findCreatedCompanies knows who created it.
        await insertMembership(tx, { tenantId, userId, role: 'ceo', startedAt: now });
        return open(tenantId);
      }),
  };
}
