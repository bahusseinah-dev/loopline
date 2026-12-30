import type { CompanyResponse } from '@loopline/shared';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import type { TenantId } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { findActiveMembership, findCompany, type Membership } from './company-repository.ts';

export type { Membership };

export type CompanyService = {
  /**
   * The user's active membership in the company that the request names. Throws NOT_A_MEMBER, and
   * the same for a company that does not exist, so nobody learns which ones do.
   */
  requireMembership: (userId: string, companyId: string | undefined) => Promise<Membership>;
  getCompany: (membership: Membership) => Promise<CompanyResponse>;
};

export function createCompanyService({ db }: { db: Db }): CompanyService {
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

    getCompany: async ({ tenantId, role }) => {
      const company = await findCompany(db, { tenantId });
      if (company === undefined) throw new Error('the company of the membership was not found');
      return { ...company, role };
    },
  };
}
