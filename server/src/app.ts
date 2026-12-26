import { randomUUID } from 'node:crypto';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { createApiRouter } from './api.ts';
import { createHealthRouter } from './health.ts';
import { serializers } from './logger.ts';
import { errorHandler } from './middleware/error-handler.ts';
import { notFound } from './middleware/not-found.ts';

// Builds the app without listening on a port, so tests can send requests to it directly.
// Order matters: Express runs middleware top to bottom.
// `extraRouter` lets a test add a route (for example one that throws) behind the same
// middleware and error handling as the real routes.
export function createApp(options: {
  logger: Logger;
  checkDatabase: () => Promise<void>;
  extraRouter?: Router;
}): Express {
  const app = express();

  app.disable('x-powered-by');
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

  app.use(express.json({ limit: '100kb' }));

  app.use(createHealthRouter(options.checkDatabase));
  app.use('/api', createApiRouter());
  if (options.extraRouter) app.use(options.extraRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
