import type { RequestHandler } from 'express';
import { requestIdOf, sendError } from './error-handler.ts';

// Registered after every route, so it only runs when no route matched.
export const notFound: RequestHandler = (req, res) => {
  sendError(res, 404, 'NOT_FOUND', requestIdOf(req));
};
