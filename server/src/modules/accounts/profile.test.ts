import { profileResponseSchema, USER_ID_HEADER } from '@loopline/shared';
import { eq, sql } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { users, userSpecialties } from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { inAuthWorld, OTHER, SARA, type World } from './auth-test-world.ts';

const PROFILE = '/api/profile';
const OMAR = { ...OTHER, name: 'Omar', email: 'omar@example.com' };
const START = new Date('2030-01-01T00:00:00.000Z');

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: World) => Promise<void>) => inAuthWorld(database, run);

/** Signs up, and returns what this person's browser can send. */
async function signedUp(world: World, input = SARA) {
  const { user, sessionToken } = await world.service.confirmSignUp(await world.signUp(input));
  const cookie = `loopline_session=${sessionToken}`;
  return {
    id: user.id,
    get: (headers: Record<string, string> = {}) =>
      request(world.app)
        .get(PROFILE)
        .set({ Cookie: cookie, ...headers }),
    put: (body: object, headers: Record<string, string> = {}) =>
      request(world.app)
        .put(PROFILE)
        .set({ Cookie: cookie, ...headers })
        .send(body),
    post: (path: string, headers: Record<string, string>) =>
      request(world.app)
        .post(path)
        .set({ Cookie: cookie, ...headers }),
  };
}

function errorOf(res: Response): unknown {
  const { requestId, ...error } = (res.body as { error: Record<string, unknown> }).error;
  expect(requestId).toBe(res.headers['x-request-id']);
  return { status: res.status, ...error };
}

/** What the database holds, read without the code under test. */
async function saved(userId: string) {
  const [user] = await database.db.select().from(users).where(eq(users.id, userId));
  const rows = await database.db
    .select()
    .from(userSpecialties)
    .where(eq(userSpecialties.userId, userId));
  return {
    name: user?.name,
    completedAt: user?.profileCompletedAt,
    specialties: rows.map((row) => row.specialty).sort(),
  };
}

const UNTOUCHED = { name: 'Sara', completedAt: null, specialties: [] };

describe('reading and saving the profile', () => {
  it('starts with the name from the sign-up, and is not completed', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.get();

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        user: {
          id: sara.id,
          name: 'Sara',
          email: 'sara@example.com',
          locale: 'en',
          profileCompleted: false,
          companyId: null,
        },
        specialties: [],
      });
      expect(profileResponseSchema.parse(res.body)).toEqual(res.body);
    });
  });

  it('saves, and a later save replaces everything except the time of the first', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);

      const first = await sara.put({ name: '  Sara Alahmad ', specialties: ['mobile', 'backend'] });
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({
        user: { id: sara.id, name: 'Sara Alahmad', profileCompleted: true },
        // Always in the same order, whatever was clicked first.
        specialties: ['backend', 'mobile'],
      });
      expect(profileResponseSchema.parse(first.body)).toEqual(first.body);
      expect((await sara.get()).body).toEqual(first.body);
      expect(await saved(sara.id)).toEqual({
        name: 'Sara Alahmad',
        completedAt: START,
        specialties: ['backend', 'mobile'],
      });

      world.advance(60_000);
      const second = await sara.put({ name: 'Sara', specialties: ['frontend', 'backend'] });
      expect(second.body).toMatchObject({ specialties: ['frontend', 'backend'] });
      expect(await saved(sara.id)).toEqual({
        name: 'Sara',
        completedAt: START,
        specialties: ['backend', 'frontend'],
      });
    });
  });

  it('an empty list means "I don’t code": completed, and no rows remain', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      await sara.put({ name: 'Sara', specialties: ['database'] });

      const res = await sara.put({ name: 'Sara', specialties: [] });

      expect(res.body).toMatchObject({ user: { profileCompleted: true }, specialties: [] });
      expect((await sara.get()).body).toEqual(res.body);
      expect(await saved(sara.id)).toEqual({ name: 'Sara', completedAt: START, specialties: [] });
    });
  });

  it('saves a repeated specialty once', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.put({ name: 'Sara', specialties: ['mobile', 'mobile'] });
      expect(res.body).toMatchObject({ specialties: ['mobile'] });
    });
  });

  it('changes only the person of the session, also when the body names another', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const omar = await signedUp(world, OMAR);
      await sara.put({ name: 'Sara', specialties: ['mobile'] });
      const before = await saved(sara.id);

      const body = { id: sara.id, userId: sara.id, name: 'Omar 2', specialties: ['backend'] };
      expect((await omar.put(body)).status).toBe(200);

      expect(await saved(sara.id)).toEqual(before);
      expect(await saved(omar.id)).toMatchObject({ name: 'Omar 2', specialties: ['backend'] });
    });
  });
});

describe('a refused save changes nothing', () => {
  it.each([
    ['an empty name', { name: '', specialties: [] }, 'name', 'too_small'],
    ['a name of spaces', { name: '   ', specialties: [] }, 'name', 'too_small'],
    ['a long name', { name: 'a'.repeat(101), specialties: [] }, 'name', 'too_big'],
    ['a name of two lines', { name: 'a\nb', specialties: [] }, 'name', 'invalid_format'],
    ['no name', { specialties: [] }, 'name', 'invalid_type'],
    ['no specialties', { name: 'New' }, 'specialties', 'invalid_type'],
    ['null as specialties', { name: 'New', specialties: null }, 'specialties', 'invalid_type'],
    ['general', { name: 'New', specialties: ['general'] }, 'specialties.0', 'invalid_value'],
    [
      'an unknown one after a good one',
      { name: 'New', specialties: ['mobile', 'fullstack'] },
      'specialties.1',
      'invalid_value',
    ],
  ])('%s', async (_name, body, path, rule) => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      expect(errorOf(await sara.put(body))).toEqual({
        status: 400,
        code: 'VALIDATION',
        fields: [{ path, rule }],
      });
      expect(await saved(sara.id)).toEqual(UNTOUCHED);
    });
  });

  it('nobody signed in, before the input is looked at', async () => {
    await inWorld(async ({ app }) => {
      const nobody = { status: 401, code: 'UNAUTHENTICATED' };
      expect(errorOf(await request(app).get(PROFILE))).toEqual(nobody);
      expect(errorOf(await request(app).put(PROFILE).send({}))).toEqual(nobody);
    });
  });

  it('a request from another site', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.put(
        { name: 'New', specialties: ['mobile'] },
        { 'Sec-Fetch-Site': 'cross-site' },
      );
      expect(errorOf(res)).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(await saved(sara.id)).toEqual(UNTOUCHED);
    });
  });

  it('a failure in the middle: also the name and the old specialties stay', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      await sara.put({ name: 'Sara', specialties: ['backend'] });
      const before = await saved(sara.id);

      // The name is updated and the old rows are deleted before PostgreSQL refuses the new one.
      await database.db.execute(
        sql`alter table user_specialties add constraint test_only check (specialty <> 'mobile')`,
      );
      try {
        const res = await sara.put({ name: 'New', specialties: ['mobile'] });
        expect(errorOf(res)).toEqual({ status: 500, code: 'INTERNAL' });
      } finally {
        await database.db.execute(sql`alter table user_specialties drop constraint test_only`);
      }

      expect(await saved(sara.id)).toEqual(before);
    });
  });
});

describe('the person that the page was opened for', () => {
  it('saves for the same person', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.put(
        { name: 'New', specialties: ['mobile'] },
        { [USER_ID_HEADER]: sara.id },
      );
      expect(res.status).toBe(200);
      expect(await saved(sara.id)).toMatchObject({ name: 'New', specialties: ['mobile'] });
    });
  });

  it('refuses Sara’s form when Omar is signed in by now, and changes neither', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const omar = await signedUp(world, OMAR);

      // Omar's session, as the shared cookie would be, and the form that Sara had open.
      const res = await omar.put(
        { name: 'Sara Alahmad', specialties: ['mobile'] },
        { [USER_ID_HEADER]: sara.id },
      );

      expect(errorOf(res)).toEqual({ status: 409, code: 'USER_CHANGED' });
      expect(await saved(sara.id)).toEqual(UNTOUCHED);
      expect(await saved(omar.id)).toEqual({ ...UNTOUCHED, name: 'Omar' });
    });
  });

  it.each(['', 'not an id'])('refuses the header %j, before the input is looked at', async (id) => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.put({}, { [USER_ID_HEADER]: id });
      expect(errorOf(res)).toEqual({ status: 409, code: 'USER_CHANGED' });
    });
  });

  it('is no proof of identity: without a session the header opens nothing', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await request(world.app).get(PROFILE).set(USER_ID_HEADER, sara.id);
      expect(errorOf(res)).toEqual({ status: 401, code: 'UNAUTHENTICATED' });
    });
  });

  it('does not stop signing out', async () => {
    await inWorld(async (world) => {
      const sara = await signedUp(world);
      const res = await sara.post('/api/auth/sign-out', { [USER_ID_HEADER]: 'somebody else' });
      expect(res.status).toBe(200);
      expect((await sara.get()).status).toBe(401);
    });
  });
});

it('two saves at the same time never mix, and the last one wins completely', async () => {
  await inWorld(async (world) => {
    const sara = await signedUp(world);
    const inputs = [
      { name: 'First', specialties: ['frontend' as const, 'backend' as const] },
      { name: 'Second', specialties: ['backend' as const, 'mobile' as const] },
    ];
    const results = await meetAtLock(database.pool, {
      hold: (client) => client.query('select 1 from users for update'),
      waiting: 'update "users"%',
      calls: inputs.map((input) => () => world.profiles.saveProfile(sara.id, input)),
    });

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    const { name, specialties } = await saved(sara.id);
    // Which one is last is up to PostgreSQL.
    expect(inputs).toContainEqual({ name, specialties: expect.any(Array) as unknown });
    const winner = inputs.find((input) => input.name === name);
    expect(specialties).toEqual([...(winner?.specialties ?? [])].sort());
  });
});
