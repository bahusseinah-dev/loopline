import { Router } from 'express';
import { createRequireUser } from '../accounts/require-user.ts';
import type { SessionService } from '../accounts/session-service.ts';
import { createCompanyRouter } from './company-routes.ts';
import type { CompanyService } from './company-service.ts';
import { createRequireMembership } from './require-membership.ts';

/**
 * Every route that works inside a company. A new feature adds its router to `routers`, and is
 * then open to active members only, without any code of its own.
 */
export function createCompanyArea(options: {
  sessions: SessionService;
  companies: CompanyService;
  /** Routes that only a test has. */
  testRouters?: Record<`/${string}`, Router>;
}): Router {
  const { sessions, companies, testRouters } = options;
  const requireUser = createRequireUser(sessions);
  const requireMembership = createRequireMembership(companies);

  const routers: Record<`/${string}`, Router> = {
    '/company': createCompanyRouter({ companies }),
    ...testRouters,
  };

  const area = Router();
  // Per address, and not once for the whole area: an unknown address must stay NOT_FOUND (D130).
  for (const [path, router] of Object.entries(routers)) {
    area.use(path, requireUser, requireMembership, router);
  }
  return area;
}
