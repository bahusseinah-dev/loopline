import type { HealthResponse } from '@loopline/shared';
import { Router } from 'express';
import { databaseErrorReason } from './db/errors.ts';

// Takes the check as a function, so a test can make the database "fail" without stopping it.
export function createHealthRouter(checkDatabase: () => Promise<void>): Router {
  const router = Router();

  router.get('/health', async (req, res) => {
    try {
      await checkDatabase();
      res.json({ status: 'ok', database: 'ok' } satisfies HealthResponse);
    } catch (error) {
      // Only a short reason: a connection error's message holds the host, port or user name.
      req.log.error({ reason: databaseErrorReason(error) }, 'database check failed');
      res.status(503).json({ status: 'error', database: 'error' } satisfies HealthResponse);
    }
  });

  return router;
}
