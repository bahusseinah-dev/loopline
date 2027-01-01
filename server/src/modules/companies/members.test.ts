import { membersResponseSchema, type Member, type MembersResponse } from '@loopline/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { users, userSpecialties } from '../../db/schema.ts';
import { openTestDatabase } from '../../db/test-database.ts';
import { expectIsolated, type Person } from './company-test-world.ts';
import { inInviteWorld, type InviteWorld } from './invitation-test-world.ts';

const MEMBERS = '/api/members';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: InviteWorld) => Promise<void>) => inInviteWorld(database, run);

async function listOf(person: Person, company: string): Promise<MembersResponse> {
  const res = await person.send('get', MEMBERS, { company });
  expect(res.status).toBe(200);
  // Nothing more than what is documented.
  expect(membersResponseSchema.strict().parse(res.body)).toEqual(res.body);
  return res.body as MembersResponse;
}

const day = (n: number) => new Date(Date.UTC(2029, 0, n));
const names = (people: { name: string }[]) => people.map(({ name }) => name);

describe('GET /api/members', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { omar: allowed } = world;
      await expectIsolated(database, world, {
        method: 'get',
        path: MEMBERS,
        ofRow: false,
        allowed,
      });
    });
  });

  it('shows each company only its own people', async () => {
    await inWorld(async ({ sara, lina, nasaq, other, addMembership }) => {
      // Later than Lina.
      const startedAt = new Date('2029-06-01T00:00:00.000Z');
      await addMembership({ tenantId: other, userId: sara.id, role: 'employee', startedAt });
      expect(names((await listOf(sara, nasaq)).active)).toEqual(['Sara', 'Omar']);
      const ofOther = await listOf(lina, other);
      expect(names(ofOther.active)).toEqual(['Lina', 'Sara']);
      expect(ofOther.active[1]).toMatchObject({ role: 'employee' });
      expect(ofOther.former).toEqual([]);
    });
  });

  it('says everything about the active and the former members', async () => {
    await inWorld(async ({ sara, omar, nasaq, membershipOf, zain }) => {
      await database.db
        .update(users)
        .set({ profileCompletedAt: new Date() })
        .where(eq(users.id, sara.id));
      // Not in the order of the answer.
      await database.db.insert(userSpecialties).values([
        { userId: sara.id, specialty: 'mobile' },
        { userId: sara.id, specialty: 'frontend' },
      ]);
      expect(await listOf(sara, nasaq)).toEqual({
        active: [
          {
            id: await membershipOf(sara),
            name: 'Sara',
            email: 'sara@example.com',
            role: 'ceo',
            specialties: ['frontend', 'mobile'],
            profileCompleted: true,
            hasInvitePermission: false,
            isYou: true,
          },
          {
            id: await membershipOf(omar),
            name: 'Omar',
            email: 'omar@example.com',
            role: 'employee',
            specialties: [],
            profileCompleted: false,
            hasInvitePermission: false,
            isYou: false,
          },
        ],
        former: [
          {
            id: await membershipOf(zain),
            name: 'Zain',
            email: 'zain@example.com',
            role: 'employee',
            endedAt: '2029-12-01T00:00:00.000Z',
          },
        ],
      });
    });
  });

  it('an employee sees the same as a CEO', async () => {
    await inWorld(async ({ sara, omar, nasaq }) => {
      const withoutYou = ({ active, former }: MembersResponse) => ({
        active: active.map((one: Member) => ({ ...one, isYou: undefined })),
        former,
      });
      const ofOmar = await listOf(omar, nasaq);
      expect(ofOmar.active.map(({ isYou }) => isYou)).toEqual([false, true]);
      expect(withoutYou(ofOmar)).toEqual(withoutYou(await listOf(sara, nasaq)));
    });
  });

  it('the permission to invite: only while it is active, and only in its company', async () => {
    await inWorld(async ({ sara, omar, nasaq, other, grantTo, addMembership }) => {
      const mayInvite = async () =>
        (await listOf(sara, nasaq)).active.map(({ hasInvitePermission }) => hasInvitePermission);
      await addMembership({ tenantId: other, userId: omar.id, role: 'employee' });
      await grantTo(omar, { tenantId: other });
      await grantTo(omar, { revoked: true });
      expect(await mayInvite()).toEqual([false, false]);
      await grantTo(omar);
      expect(await mayInvite()).toEqual([false, true]);
    });
  });

  it('active: the first who joined first. Former: the last who left first', async () => {
    await inWorld(async ({ sara, nasaq, signedUp, addMembership }) => {
      const add = async (name: string, startedAt: Date, endedAt?: Date) => {
        const { id: userId } = await signedUp(name);
        await addMembership({
          tenantId: nasaq,
          userId,
          role: 'employee',
          startedAt,
          endedAt: endedAt ?? null,
        });
      };
      await add('Third', day(30));
      await add('Second', day(20));
      await add('LeftFirst', day(3), day(4));
      await add('LeftLast', day(2), new Date('2029-12-30T00:00:00.000Z'));
      const { active, former } = await listOf(sara, nasaq);
      expect(names(active)).toEqual(['Sara', 'Omar', 'Second', 'Third']);
      expect(names(former)).toEqual(['LeftLast', 'Zain', 'LeftFirst']);
    });
  });

  it('left twice: one entry, the latest. Came back: only active', async () => {
    await inWorld(async ({ sara, zain, nasaq, addMembership }) => {
      const again = { tenantId: nasaq, userId: zain.id };
      const endedAt = new Date('2029-12-24T00:00:00.000Z');
      const startedAt = new Date('2029-12-20T00:00:00.000Z');
      const second = await addMembership({ ...again, role: 'ceo', startedAt, endedAt });
      const left = await listOf(sara, nasaq);
      expect(left.former).toEqual([
        expect.objectContaining({ id: second, role: 'ceo', endedAt: endedAt.toISOString() }),
      ]);

      const third = await addMembership({
        ...again,
        role: 'employee',
        startedAt: new Date('2029-12-27T00:00:00.000Z'),
      });
      const back = await listOf(zain, nasaq);
      expect(back.former).toEqual([]);
      expect(back.active.at(-1)).toMatchObject({ id: third, name: 'Zain', isYou: true });
    });
  });
});
