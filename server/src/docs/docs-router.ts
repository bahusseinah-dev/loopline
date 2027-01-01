import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { healthDocs } from '../health-docs.ts';
import { authDocs } from '../modules/accounts/auth-docs.ts';
import { profileDocs } from '../modules/accounts/profile-docs.ts';
import { companyDocs } from '../modules/companies/company-docs.ts';
import { invitationDocs } from '../modules/companies/invitation-docs.ts';
import { memberDocs } from '../modules/companies/member-docs.ts';
import { receivedInvitationDocs } from '../modules/companies/received-invitation-docs.ts';
import { buildDocument, type RouteDoc } from './document.ts';

/** The documentation of every route, one list per area. In the order of the page. */
export const ROUTE_DOCS: readonly RouteDoc[] = [
  ...authDocs,
  ...profileDocs,
  ...companyDocs,
  ...memberDocs,
  ...invitationDocs,
  ...receivedInvitationDocs,
  ...healthDocs,
];

/** The bar of Swagger's own logo. */
const CSS = '.swagger-ui .topbar { display: none }';

/** Everything under /api/docs. Only for development and trying the app: see index.ts (D156). */
export function createDocsRouter(): Router {
  const document = buildDocument(ROUTE_DOCS);
  const router = Router();

  // The rules of the whole app, without one: Safari would ask for the page's files over https,
  // which a computer of a developer does not have.
  router.use(
    helmet.contentSecurityPolicy({ directives: { 'upgrade-insecure-requests': null } }),
  );
  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.use(
    swaggerUi.serve,
    swaggerUi.setup(document, {
      customSiteTitle: 'Loopline API',
      customCss: CSS,
      swaggerOptions: { tryItOutEnabled: true, deepLinking: true, defaultModelsExpandDepth: -1 },
    }),
  );
  return router;
}
