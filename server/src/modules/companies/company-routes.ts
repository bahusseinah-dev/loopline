import { Router } from 'express';
import type { CompanyService } from './company-service.ts';
import { currentMembership } from './require-membership.ts';

/** Everything under /api/company: the current company. */
export function createCompanyRouter({ companies }: { companies: CompanyService }): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await companies.getCompany(currentMembership(req)));
  });

  return router;
}
