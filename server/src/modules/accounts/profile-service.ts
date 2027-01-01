import { SPECIALTIES, type SaveProfileRequest, type Specialty } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import { findProfile, replaceSpecialties, updateProfile } from './profile-repository.ts';
import type { SignedInUser } from './session-service.ts';

/** No specialties, and `user.profileCompletedAt` set: the person does not code (D134). */
export type Profile = { user: SignedInUser; specialties: Specialty[] };

export type ProfileService = {
  getProfile: (userId: string) => Promise<Profile>;
  /** Replaces the name and all specialties (UC06). */
  saveProfile: (userId: string, input: SaveProfileRequest) => Promise<Profile>;
};

/** Each one once, always in the same order. */
export function inOrder(specialties: Specialty[]): Specialty[] {
  return SPECIALTIES.filter((specialty) => specialties.includes(specialty));
}

export function createProfileService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): ProfileService {
  const { db, now: clock = () => new Date() } = options;

  return {
    getProfile: async (userId) => {
      const profile = await findProfile(db, userId);
      // The id comes from a session, and a user with a session cannot be deleted (D136).
      if (profile === undefined) throw new Error('the user of the session was not found');
      return { ...profile, specialties: inOrder(profile.specialties) };
    },

    saveProfile: async (userId, { name, specialties: chosen }) => {
      const specialties = inOrder(chosen);
      return db.transaction(async (tx) => {
        const user = await updateProfile(tx, userId, { name, now: clock() });
        if (user === undefined) throw new Error('the user of the session was not found');
        await replaceSpecialties(tx, userId, specialties);
        return { user, specialties };
      });
    },
  };
}
