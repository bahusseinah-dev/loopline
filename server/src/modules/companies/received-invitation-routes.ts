import {
  openInvitationRequestSchema,
  type AcceptInvitationResponse,
  type DeclineInvitationResponse,
  type OpenInvitationResponse,
  type ReceivedInvitationsResponse,
} from '@loopline/shared';
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../errors.ts';
import { createIpLimit } from '../../middleware/ip-limit.ts';
import { parseBody } from '../../parse-body.ts';
import { createFindUser, createRequireUser, currentUser } from '../accounts/require-user.ts';
import type { SessionService } from '../accounts/session-service.ts';
import { userResponse } from '../accounts/user-response.ts';
import { INVITATION_LIMITS, type InvitationLimits } from './invitation-limits.ts';
import type { ReceivedInvitationService } from './received-invitation-service.ts';

function invitationId(value: unknown): string {
  // PostgreSQL would fail on text that is not an id.
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new AppError('NOT_FOUND');
  return id.data;
}

/**
 * Everything under /api/received-invitations: what an invited person does before they are in the
 * company. So it is not in `company-area.ts`, and shows only invitations to this person's email.
 */
export function createReceivedInvitationRouter(options: {
  receivedInvitations: ReceivedInvitationService;
  sessions: SessionService;
  limits?: InvitationLimits;
}): Router {
  const { receivedInvitations, sessions, limits = INVITATION_LIMITS } = options;
  const router = Router();
  const requireUser = createRequireUser(sessions);
  const findUser = createFindUser(sessions);
  const limitUnknownLinks = createIpLimit(limits.unknownLinksPerIp, { onlyErrors: ['NOT_FOUND'] });

  // It changes nothing. A POST only because a body is in no log, and an address is in many.
  router.post('/open', limitUnknownLinks, async (req, res) => {
    const { token } = parseBody(openInvitationRequestSchema, req.body);
    const user = await findUser(req);
    res.json(
      (await receivedInvitations.openInvitation(token, user?.id)) satisfies OpenInvitationResponse,
    );
  });

  router.get('/', requireUser, async (req, res) => {
    const invitations = await receivedInvitations.listInvitations(currentUser(req).id);
    res.json({ invitations } satisfies ReceivedInvitationsResponse);
  });

  router.post('/:id/accept', requireUser, async (req, res) => {
    const { user, company } = await receivedInvitations.acceptInvitation(
      currentUser(req).id,
      invitationId(req.params.id),
    );
    res.json({ ...userResponse(user), company } satisfies AcceptInvitationResponse);
  });

  router.post('/:id/decline', requireUser, async (req, res) => {
    await receivedInvitations.declineInvitation(currentUser(req).id, invitationId(req.params.id));
    res.json({} satisfies DeclineInvitationResponse);
  });

  return router;
}
