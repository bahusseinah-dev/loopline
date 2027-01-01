import { Router } from 'express';
import type { MemberService } from './member-service.ts';
import { currentMembership } from './require-membership.ts';

/** Everything under /api/members: the people of the current company. */
export function createMemberRouter({ members }: { members: MemberService }): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await members.listMembers(currentMembership(req)));
  });

  return router;
}
