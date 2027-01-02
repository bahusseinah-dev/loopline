import { Router } from 'express';
import { createRequireUser } from '../accounts/require-user.ts';
import type { SessionService } from '../accounts/session-service.ts';
import { createCompanyRouter } from './company-routes.ts';
import type { CompanyService } from './company-service.ts';
import { createInvitationRouter } from './invitation-routes.ts';
import type { InvitationService } from './invitation-service.ts';
import { createMemberRouter } from './member-routes.ts';
import type { MemberService } from './member-service.ts';
import { createRequireMembership } from './require-membership.ts';

/**
 * Every route that works inside a company. A new feature adds its router to `routers`, and is
 * then open to active members only, without any code of its own.
 */
export function createCompanyArea(options: {
  sessions: SessionService;
  companies: CompanyService;
  invitations: InvitationService;
  members: MemberService;
  /** Routes that only a test has. */
  testRouters?: Record<`/${string}`, Router>;
}): Router {
  const { sessions, companies, invitations, members, testRouters } = options;
  const requireUser = createRequireUser(sessions);
  const requireMembership = createRequireMembership(companies);

  const routers: Record<`/${string}`, Router> = {
    '/company': createCompanyRouter({ companies, members }),
    '/invitations': createInvitationRouter({ invitations }),
    '/members': createMemberRouter({ members }),
    ...testRouters,
  };

  const area = Router();
  // Per address, and not once for the whole area: an unknown address must stay NOT_FOUND (D130).
  for (const [path, router] of Object.entries(routers)) {
    area.use(path, requireUser, requireMembership, router);
  }
  return area;
}
