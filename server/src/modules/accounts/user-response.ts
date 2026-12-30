import type { UserResponse } from '@loopline/shared';
import type { SignedInUser } from './session-service.ts';

/** The signed-in user as every route sends them. */
export function userResponse(user: SignedInUser): UserResponse {
  const { id, name, email, locale, profileCompletedAt, companyId } = user;
  const profileCompleted = profileCompletedAt !== null;
  return { user: { id, name, email, locale, profileCompleted, companyId } };
}
