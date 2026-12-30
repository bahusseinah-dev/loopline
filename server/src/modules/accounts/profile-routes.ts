import { saveProfileRequestSchema, type ProfileResponse } from '@loopline/shared';
import { Router } from 'express';
import { parseBody } from '../../parse-body.ts';
import type { Profile, ProfileService } from './profile-service.ts';
import { createRequireUser, currentUser } from './require-user.ts';
import type { SessionService } from './session-service.ts';
import { userResponse } from './user-response.ts';

function profileResponse({ user, specialties }: Profile): ProfileResponse {
  return { ...userResponse(user), specialties };
}

/** Everything under /api/profile: the signed-in user's own profile, and nobody else's. */
export function createProfileRouter(options: {
  profiles: ProfileService;
  sessions: SessionService;
}): Router {
  const { profiles, sessions } = options;
  const router = Router();
  router.use(createRequireUser(sessions));

  router.get('/', async (req, res) => {
    res.json(profileResponse(await profiles.getProfile(currentUser(req).id)));
  });

  router.put('/', async (req, res) => {
    const input = parseBody(saveProfileRequestSchema, req.body);
    res.json(profileResponse(await profiles.saveProfile(currentUser(req).id, input)));
  });

  return router;
}
