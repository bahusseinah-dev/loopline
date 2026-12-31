import { Router } from 'express';
import { notFound } from './middleware/not-found.ts';

// Every feature route lives under /api, so it can never clash with a page of the web app
// (decision 130). Feature routers are mounted here, above the notFound line.
export function createApiRouter(options: {
  authRouter: Router;
  profileRouter: Router;
  companiesRouter: Router;
  receivedInvitationsRouter: Router;
  companyArea: Router;
  docsRouter?: Router | undefined;
}): Router {
  const router = Router();

  router.use('/auth', options.authRouter);
  router.use('/profile', options.profileRouter);
  router.use('/companies', options.companiesRouter);
  router.use('/received-invitations', options.receivedInvitationsRouter);
  router.use(options.companyArea);

  if (options.docsRouter) router.use('/docs', options.docsRouter);

  // The app has its own notFound too. This one makes sure an unknown /api address always gets
  // our JSON error, even if the server also answers page addresses one day.
  router.use(notFound);

  return router;
}
