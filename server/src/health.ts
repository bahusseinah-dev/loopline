import { Router } from 'express';

export const healthRouter = Router();

// Says the process is up and answering. A database check joins it in task 4.
healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});
