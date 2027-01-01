import { membersResponseSchema, type Member, type MembersResponse } from '@loopline/shared';
import { eq, sql } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  invitations,
  memberships,
  permissionGrants,
  users,
  userSpecialties,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { errorCodeOf, expectIsolated, type Person } from './company-test-world.ts';
import { inInviteWorld, INVITATIONS, type InviteWorld } from './invitation-test-world.ts';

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

type Change = 'allow-inviting' | 'stop-inviting';
const CHANGES: Change[] = ['allow-inviting', 'stop-inviting'];
const pathOf = (change: Change, id: string) => `${MEMBERS}/${id}/${change}`;
const codeOf = (res: Response) => errorCodeOf(res) ?? res.status;

/** Waits for the lock that every change takes first. */
const HOLD_COMPANIES = 'select 1 from companies for no key update';
const COMPANY_LOCK = '%from "companies"%for no key update%';

/** What a refused request must leave as it was. */
const state = async () => ({
  grants: await database.db.select().from(permissionGrants).orderBy(permissionGrants.id),
  activity: await database.db.select().from(activityLog).orderBy(activityLog.id),
});

describe('POST /api/members/:id/allow-inviting and /stop-inviting', () => {
  /** A request of a CEO, or of somebody else, about a person of Nasaq. */
  const sender =
    ({ nasaq }: InviteWorld) =>
    (person: Person, change: Change, id: string, company: string = nasaq) =>
      person.send('post', pathOf(change, id), { company });

  it.each(CHANGES)('%s is isolated', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, membershipOf, grantTo } = world;
      if (change === 'stop-inviting') await grantTo(omar);
      await expectIsolated(database, world, {
        method: 'post',
        path: pathOf(change, await membershipOf(omar)),
        ofRow: true,
        allowed: sara,
      });
    });
  });

  it('gives it, takes it away and gives it again: every time counts from the next request', async () => {
    await inWorld(async (world) => {
      const { sara, omar, nasaq, membershipOf, invite, advance } = world;
      const send = sender(world);
      const [boss, target] = [await membershipOf(sara), await membershipOf(omar)];
      const canInvite = async () => {
        const list = await omar.send('get', INVITATIONS, { company: nasaq });
        const { active } = await listOf(omar, nasaq);
        const shown = active.find(({ id }) => id === target)?.hasInvitePermission;
        expect(shown).toBe(list.status === 200);
        return shown;
      };
      expect(await canInvite()).toBe(false);

      const given = await send(sara, 'allow-inviting', target);
      expect([given.status, given.body]).toEqual([200, {}]);
      expect(await canInvite()).toBe(true);
      expect((await invite(omar)).status).toBe(201);

      advance(60_000);
      const taken = await send(sara, 'stop-inviting', target);
      expect([taken.status, taken.body]).toEqual([200, {}]);
      expect(await canInvite()).toBe(false);
      expect(codeOf(await invite(omar, { email: 'two@example.com' }))).toBe('FORBIDDEN');
      // What Omar sent stays, and a CEO manages it.
      expect(await database.db.select().from(invitations)).toMatchObject([{ status: 'pending' }]);

      advance(60_000);
      expect((await send(sara, 'allow-inviting', target)).status).toBe(200);
      const again = await omar.send('get', INVITATIONS, { company: nasaq });
      expect((again.body as { invitations: unknown[] }).invitations).toHaveLength(1);

      const { grants, activity } = await state();
      const common = { tenantId: nasaq, membershipId: target, permission: 'invite_members' };
      expect(grants).toMatchObject([
        { ...common, teamId: null, grantedBy: boss, revokedBy: boss },
        { ...common, teamId: null, grantedBy: boss, revokedBy: null, revokedAt: null },
      ]);
      const [first, second] = grants;
      expect((first?.revokedAt?.getTime() ?? 0) - (first?.grantedAt.getTime() ?? 0)).toBe(60_000);
      expect(second?.grantedAt.getTime()).toBe((first?.revokedAt?.getTime() ?? 0) + 60_000);
      expect(activity.filter(({ targetType }) => targetType === 'membership')).toMatchObject(
        ['permission_granted', 'permission_revoked', 'permission_granted'].map((action) => ({
          tenantId: nasaq,
          actorId: boss,
          action,
          targetId: target,
          teamId: null,
          details: { permission: 'invite_members' },
        })),
      );
    });
  });

  it.each(CHANGES)('%s: refused, and nothing is saved', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, lina, zain, nasaq, other, membershipOf, grantTo, addMembership } = world;
      const send = sender(world);
      const ofSara = await membershipOf(sara);
      const ofOmar = await membershipOf(omar);
      const ofLina = await membershipOf(lina, other);
      const ofZain = await membershipOf(zain);
      // Sara is also in the other company, so only the header decides.
      await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });

      const check = async (who: Person, id: string, code: string) => {
        const before = await state();
        expect(codeOf(await send(who, change, id)), id).toBe(code);
        expect(await state()).toEqual(before);
      };
      for (const granted of [false, true]) {
        // Also an employee who may invite cannot give it to others.
        if (granted) await grantTo(omar);
        for (const id of [ofSara, ofOmar, ofZain]) await check(omar, id, 'FORBIDDEN');
        await check(omar, ofLina, 'NOT_FOUND');
        for (const id of [ofSara, ofZain]) await check(sara, id, 'STALE_STATE');
        for (const id of [ofLina, 'nobody', nasaq]) await check(sara, id, 'NOT_FOUND');
        if (granted) {
          if (change === 'allow-inviting') await check(sara, ofOmar, 'ALREADY_GRANTED');
        } else if (change === 'stop-inviting') await check(sara, ofOmar, 'STALE_STATE');
      }
    });
  });

  it.each(CHANGES)('%s: without its log row nothing is saved', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, membershipOf, grantTo } = world;
      if (change === 'stop-inviting') await grantTo(omar);
      const before = await state();
      await database.db.execute(
        sql`alter table activity_log add constraint no_rows check (false) not valid`,
      );
      try {
        const res = await sender(world)(sara, change, await membershipOf(omar));
        expect(codeOf(res)).toBe('INTERNAL');
      } finally {
        await database.db.execute(sql`alter table activity_log drop constraint no_rows`);
      }
      expect(await state()).toEqual(before);
    });
  });

  it('an employee is refused without waiting for the company', async () => {
    await inWorld(async (world) => {
      const { omar, membershipOf } = world;
      const id = await membershipOf(omar);
      const holder = await database.pool.connect();
      try {
        await holder.query('begin');
        await holder.query(HOLD_COMPANIES);
        const late = new Promise((resolve) => setTimeout(resolve, 2_000, 'it waited'));
        const answer = sender(world)(omar, 'allow-inviting', id).then(codeOf);
        expect(await Promise.race([answer, late])).toBe('FORBIDDEN');
      } finally {
        await holder.query('rollback');
        holder.release();
      }
    });
  });

  it.each([
    ['allow-inviting', 'ALREADY_GRANTED'],
    ['stop-inviting', 'STALE_STATE'],
  ] as const)('%s by two CEOs at once: one works, and one log row', async (change, code) => {
    await inWorld(async (world) => {
      const { sara, omar, lina, nasaq, membershipOf, grantTo, addMembership } = world;
      await addMembership({ tenantId: nasaq, userId: lina.id, role: 'ceo' });
      if (change === 'stop-inviting') await grantTo(omar);
      const id = await membershipOf(omar);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(HOLD_COMPANIES),
        waiting: COMPANY_LOCK,
        calls: [sara, lina].map((ceo) => () => sender(world)(ceo, change, id)),
      });
      const codes = results.map((one) => (one.status === 'fulfilled' ? codeOf(one.value) : one));
      expect(codes.toSorted()).toEqual([200, code]);
      const { grants, activity } = await state();
      expect(grants).toHaveLength(1);
      expect(activity).toHaveLength(1);
    });
  });

  it.each([
    ['the CEO is an employee now', 'sara', { role: 'employee' as const }, 'FORBIDDEN'],
    ['the CEO left', 'sara', { endedAt: new Date() }, 'NOT_A_MEMBER'],
    ['the employee is a CEO now', 'omar', { role: 'ceo' as const }, 'STALE_STATE'],
    ['the employee left', 'omar', { endedAt: new Date() }, 'STALE_STATE'],
  ] as const)('%s, since a moment before', async (_name, who, values, code) => {
    for (const change of CHANGES) {
      await inWorld(async (world) => {
        const { sara, omar, membershipOf, grantTo } = world;
        if (change === 'stop-inviting') await grantTo(omar);
        const id = await membershipOf(omar);
        const changed = await membershipOf(world[who]);
        const before = await state();
        const column = 'role' in values ? 'role' : 'ended_at';
        const results = await meetAtLock(database.pool, {
          hold: async (client) => {
            await client.query(HOLD_COMPANIES);
            await client.query(`update memberships set ${column} = $1 where id = $2`, [
              Object.values(values)[0],
              changed,
            ]);
          },
          waiting: COMPANY_LOCK,
          calls: [() => sender(world)(sara, change, id)],
          keep: true,
        });
        expect(results.map((one) => one.status === 'fulfilled' && codeOf(one.value))).toEqual([
          code,
        ]);
        expect(await state()).toEqual(before);
      });
    }
  });

  it('an invitation at the same moment: sent before it is taken away, or refused', async () => {
    await inWorld(async (world) => {
      const { sara, omar, membershipOf, grantTo, invite } = world;
      await grantTo(omar);
      const id = await membershipOf(omar);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(HOLD_COMPANIES),
        waiting: COMPANY_LOCK,
        calls: [() => sender(world)(sara, 'stop-inviting', id), () => invite(omar)],
      });
      const [taken, invited] = results.map(
        (one) => one.status === 'fulfilled' && codeOf(one.value),
      );
      expect(taken).toBe(200);
      const sent = await database.db.select().from(invitations);
      expect([invited, sent.length]).toEqual(invited === 201 ? [201, 1] : ['FORBIDDEN', 0]);
      const actions = (await state()).activity.map(({ action }) => action);
      // Never an invitation after the permission was gone.
      expect(actions).toEqual(
        invited === 201 ? ['invitation_sent', 'permission_revoked'] : ['permission_revoked'],
      );
    });
  });

  it('only the permission of this person changes', async () => {
    await inWorld(async (world) => {
      const { sara, omar, lina, nasaq, other, membershipOf, grantTo, addMembership } = world;
      await addMembership({ tenantId: nasaq, userId: lina.id, role: 'employee' });
      await addMembership({ tenantId: other, userId: omar.id, role: 'employee' });
      await grantTo(omar);
      await grantTo(lina);
      await grantTo(omar, { tenantId: other });
      expect((await sender(world)(sara, 'stop-inviting', await membershipOf(omar))).status).toBe(
        200,
      );
      const open = await database.db
        .select({ membershipId: permissionGrants.membershipId })
        .from(permissionGrants)
        .innerJoin(memberships, eq(memberships.id, permissionGrants.membershipId))
        .where(sql`${permissionGrants.revokedAt} is null`);
      expect(open.map(({ membershipId }) => membershipId).toSorted()).toEqual(
        [await membershipOf(lina), await membershipOf(omar, other)].toSorted(),
      );
    });
  });
});
