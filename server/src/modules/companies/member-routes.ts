import type { ChangeMemberResponse } from '@loopline/shared';
import { Router } from 'express';
import type { MemberService } from './member-service.ts';
import { currentMembership } from './require-membership.ts';
import { rowId } from './row-id.ts';

/** Everything under /api/members: the people of the current company. */
export function createMemberRouter({ members }: { members: MemberService }): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await members.listMembers(currentMembership(req)));
  });

  router.post('/:id/allow-inviting', async (req, res) => {
    await members.setInvitePermission(currentMembership(req), rowId(req.params.id), 'grant');
    res.json({} satisfies ChangeMemberResponse);
  });

  router.post('/:id/stop-inviting', async (req, res) => {
    await members.setInvitePermission(currentMembership(req), rowId(req.params.id), 'revoke');
    res.json({} satisfies ChangeMemberResponse);
  });

  router.post('/:id/promote', async (req, res) => {
    await members.changeRole(currentMembership(req), rowId(req.params.id), 'ceo');
    res.json({} satisfies ChangeMemberResponse);
  });

  router.post('/:id/demote', async (req, res) => {
    await members.changeRole(currentMembership(req), rowId(req.params.id), 'employee');
    res.json({} satisfies ChangeMemberResponse);
  });

  router.post('/:id/end', async (req, res) => {
    await members.endMembership(currentMembership(req), rowId(req.params.id));
    res.json({} satisfies ChangeMemberResponse);
  });

  return router;
}
