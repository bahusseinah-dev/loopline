import {
  createCompanyRequestSchema,
  type ChangeMemberResponse,
  type CreateCompanyResponse,
} from '@loopline/shared';
import { Router } from 'express';
import { parseBody } from '../../parse-body.ts';
import { createRequireUser, currentUser } from '../accounts/require-user.ts';
import type { SessionService } from '../accounts/session-service.ts';
import { userResponse } from '../accounts/user-response.ts';
import type { CompanyService } from './company-service.ts';
import type { MemberService } from './member-service.ts';
import { currentMembership } from './require-membership.ts';

/** Everything under /api/company: the current company. */
export function createCompanyRouter(options: {
  companies: CompanyService;
  members: MemberService;
}): Router {
  const { companies, members } = options;
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await companies.getCompany(currentMembership(req)));
  });

  router.post('/leave', async (req, res) => {
    await members.leaveCompany(currentMembership(req));
    res.json({} satisfies ChangeMemberResponse);
  });

  return router;
}

/**
 * Everything under /api/companies: what a person does without being inside a company. So it is not
 * in `company-area.ts`, and must never answer with the data of a company the person is not in.
 */
export function createCompaniesRouter(options: {
  companies: CompanyService;
  sessions: SessionService;
}): Router {
  const { companies, sessions } = options;
  const router = Router();
  router.use(createRequireUser(sessions));

  router.post('/', async (req, res) => {
    const input = parseBody(createCompanyRequestSchema, req.body);
    const { user, company } = await companies.createCompany(currentUser(req).id, input);
    res.status(201).json({ ...userResponse(user), company } satisfies CreateCompanyResponse);
  });

  return router;
}
