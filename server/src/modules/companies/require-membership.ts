import { COMPANY_ID_HEADER } from '@loopline/shared';
import type { Request, RequestHandler } from 'express';
import { currentUser } from '../accounts/require-user.ts';
import type { CompanyService, Membership } from './company-service.ts';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by `requireMembership`. Read it with `currentMembership(req)`. */
    membership?: Membership;
  }
}

/**
 * Comes after `requireUser`, around every route of a company. The page names the company in a
 * header, and the database is asked each time, so an ended membership or a new role counts from
 * the next request. Answers NOT_A_MEMBER (D148).
 */
export function createRequireMembership(companies: CompanyService): RequestHandler {
  return async (req, _res, next) => {
    const companyId = req.get(COMPANY_ID_HEADER);
    req.membership = await companies.requireMembership(currentUser(req).id, companyId);
    next();
  };
}

/** The only source of `tenantId` in a route. Never take it from the address or the body. */
export function currentMembership(req: Request): Membership {
  if (req.membership === undefined) {
    throw new Error('this route needs the requireMembership middleware');
  }
  return req.membership;
}
