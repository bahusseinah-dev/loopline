import {
  createInvitationRequestSchema,
  type CancelInvitationResponse,
  type InvitationResponse,
  type SentInvitationsResponse,
} from '@loopline/shared';
import { Router } from 'express';
import { parseBody } from '../../parse-body.ts';
import { currentUser } from '../accounts/require-user.ts';
import { invitationId } from './invitation-id.ts';
import type { InvitationService } from './invitation-service.ts';
import { currentMembership } from './require-membership.ts';

/** Everything under /api/invitations that a member of the company does. */
export function createInvitationRouter({
  invitations,
}: {
  invitations: InvitationService;
}): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const membership = currentMembership(req);
    // Before the fields: somebody who may not invite learns nothing about them (G1).
    await invitations.requireInviter(membership);
    const input = parseBody(createInvitationRequestSchema, req.body);
    const userId = currentUser(req).id;
    res.status(201).json(await invitations.createInvitation({ userId, membership }, input));
  });

  router.get('/', async (req, res) => {
    const found = await invitations.listInvitations(currentMembership(req));
    res.json({ invitations: found } satisfies SentInvitationsResponse);
  });

  router.post('/:id/cancel', async (req, res) => {
    await invitations.cancelInvitation(currentMembership(req), invitationId(req.params.id));
    res.json({} satisfies CancelInvitationResponse);
  });

  router.post('/:id/resend', async (req, res) => {
    const sender = { userId: currentUser(req).id, membership: currentMembership(req) };
    res.json(
      (await invitations.resendInvitation(
        sender,
        invitationId(req.params.id),
      )) satisfies InvitationResponse,
    );
  });

  return router;
}
