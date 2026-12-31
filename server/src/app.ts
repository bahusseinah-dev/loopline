import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { createApiRouter } from './api.ts';
import { createHealthRouter } from './health.ts';
import { serializers } from './logger.ts';
import { errorHandler } from './middleware/error-handler.ts';
import { notFound } from './middleware/not-found.ts';
import { requireSameOrigin } from './middleware/same-origin.ts';

// Builds the app without listening on a port, so tests can send requests to it directly.
// Order matters: Express runs middleware top to bottom.
// `extraRouter` lets a test add a route (for example one that throws) behind the same
// middleware and error handling as the real routes.
export function createApp(options: {
  logger: Logger;
  checkDatabase: () => Promise<void>;
  authRouter: Router;
  profileRouter: Router;
  companiesRouter: Router;
  companyArea: Router;
  /** The page that documents the API. Without it, its address is NOT_FOUND. */
  docsRouter?: Router | undefined;
  /** TRUST_PROXY_HOPS. With 0, req.ip is the connection's address and X-Forwarded-For is ignored. */
  trustProxyHops?: number;
  extraRouter?: Router;
}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxyHops ?? 0);
  app.use(helmet());

  app.use(
    pinoHttp({
      logger: options.logger,
      // A fresh id for every request. An id sent by the client is ignored, so it cannot be
      // used to make log lines look like they belong to another request.
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers,
      wrapSerializers: false,
      customLogLevel: (_req, res, err) => {
        if (err !== undefined || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  // Before the body is read: a request from another site is refused without any work.
  app.use(requireSameOrigin);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use(createHealthRouter(options.checkDatabase));
  const { authRouter, profileRouter, companiesRouter, companyArea, docsRouter } = options;
  app.use(
    '/api',
    createApiRouter({ authRouter, profileRouter, companiesRouter, companyArea, docsRouter }),
  );
  if (options.extraRouter) app.use(options.extraRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
