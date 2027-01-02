import { and, eq, isNull } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  type TenantId,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import {
  COMPANY_LOCK,
  HOLD_COMPANIES,
  errorCodeOf,
  expectIsolated,
  withoutLog,
  type Person,
} from './company-test-world.ts';
import { inInviteWorld, INVITATIONS, tokenIn, type InviteWorld } from './invitation-test-world.ts';

// Promoting and demoting (UC16). The permission to invite is in members.test.ts.

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type Change = 'promote' | 'demote';
const CHANGES: Change[] = ['promote', 'demote'];
const pathOf = (change: string, id: string) => `/api/members/${id}/${change}`;
const codeOf = (res: Response) => errorCodeOf(res) ?? res.status;
const codesOf = (results: PromiseSettledResult<Response>[]) =>
  results.map((one) => (one.status === 'fulfilled' ? codeOf(one.value) : String(one.reason)));

type RoleWorld = InviteWorld & {
  /** A second CEO of Nasaq, with an id of her own there. */
  reem: Person;
  /** By the person who is changed, and not by their membership. */
  change: (who: Person, change: string, target: Person) => Promise<Response>;
  /** Of everybody who is in Nasaq now. */
  roles: () => Promise<Record<string, string>>;
};

const inWorld = (run: (world: RoleWorld) => Promise<void>) =>
  inInviteWorld(database, async (world) => {
    const { nasaq, sara, omar, signedUp, addMembership, membershipOf } = world;
    const reem = await signedUp('Reem');
    const startedAt = new Date('2029-02-01T00:00:00.000Z');
    await addMembership({ tenantId: nasaq, userId: reem.id, role: 'ceo', startedAt });
    const names = new Map([
      [sara.id, 'sara'],
      [omar.id, 'omar'],
      [reem.id, 'reem'],
    ]);
    await run({
      ...world,
      reem,
      change: async (who, change, target) =>
        who.send('post', pathOf(change, await membershipOf(target)), { company: nasaq }),
      roles: async () => {
        const rows = await database.db
          .select()
          .from(memberships)
          .where(and(eq(memberships.tenantId, nasaq), isNull(memberships.endedAt)));
        return Object.fromEntries(
          rows.map((row): [string, string] => [names.get(row.userId) ?? row.userId, row.role]),
        );
      },
    });
  });

/** What a refused request must leave as it was. */
const state = async () => ({
  memberships: await database.db.select().from(memberships).orderBy(memberships.id),
  grants: await database.db.select().from(permissionGrants).orderBy(permissionGrants.id),
  invitations: await database.db.select().from(invitations).orderBy(invitations.id),
  teams: await database.db.select().from(teamMembers).orderBy(teamMembers.id),
  activity: await database.db.select().from(activityLog).orderBy(activityLog.id),
});

const activityOf = async (...actions: string[]) =>
  (await state()).activity.filter(({ action }) => actions.includes(action));

const listOf = async (person: Person, company: TenantId) =>
  codeOf(await person.send('get', INVITATIONS, { company }));

describe('POST /api/members/:id/promote and /demote', () => {
  it.each(CHANGES)('%s is isolated', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, reem, membershipOf } = world;
      await expectIsolated(database, world, {
        method: 'post',
        path: pathOf(change, await membershipOf(change === 'promote' ? omar : reem)),
        ofRow: true,
        allowed: sara,
      });
    });
  });

  it('a promotion counts from the next request, and is logged', async () => {
    await inWorld(async ({ sara, omar, reem, nasaq, change, roles, membershipOf, invite }) => {
      expect(codeOf(await change(omar, 'demote', reem))).toBe('FORBIDDEN');
      const res = await change(sara, 'promote', omar);
      expect([res.status, res.body]).toEqual([200, {}]);
      expect(await roles()).toEqual({ sara: 'ceo', omar: 'ceo', reem: 'ceo' });
      expect((await state()).activity).toMatchObject([
        {
          tenantId: nasaq,
          actorId: await membershipOf(sara),
          action: 'member_promoted',
          targetType: 'membership',
          targetId: await membershipOf(omar),
          teamId: null,
          details: {},
        },
      ]);
      expect(codeOf(await invite(omar, { role: 'ceo' }))).toBe(201);
      // Also the one who promoted him.
      expect(codeOf(await change(omar, 'demote', sara))).toBe(200);
    });
  });

  it('a promotion ends the permission to invite, and a demotion does not bring it back (D162)', async () => {
    await inWorld(async ({ sara, omar, nasaq, change, grantTo, invite, membershipOf }) => {
      await grantTo(omar);
      expect(await listOf(omar, nasaq)).toBe(200);
      expect(codeOf(await change(sara, 'promote', omar))).toBe(200);
      const [boss, target] = [await membershipOf(sara), await membershipOf(omar)];
      expect((await state()).grants).toMatchObject([
        { membershipId: target, revokedBy: boss, revokedAt: expect.any(Date) as Date },
      ]);
      expect(await activityOf('permission_revoked')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: boss,
          targetType: 'membership',
          targetId: target,
          teamId: null,
          details: { permission: 'invite_members' },
        },
      ]);

      expect(codeOf(await change(sara, 'demote', omar))).toBe(200);
      expect(await listOf(omar, nasaq)).toBe('FORBIDDEN');
      expect(codeOf(await invite(omar))).toBe('FORBIDDEN');

      // Only a CEO brings it back.
      expect(codeOf(await change(sara, 'allow-inviting', omar))).toBe(200);
      expect(codeOf(await invite(omar))).toBe(201);
    });
  });

  it('without the permission to invite, a promotion revokes nothing', async () => {
    await inWorld(async ({ sara, omar, change, grantTo }) => {
      await grantTo(omar, { revoked: true });
      const { grants } = await state();
      expect(codeOf(await change(sara, 'promote', omar))).toBe(200);
      expect((await state()).grants).toEqual(grants);
      expect(await activityOf('permission_revoked')).toEqual([]);
    });
  });

  it('a demotion counts from the next request, keeps the teams, and is logged', async () => {
    await inWorld(async ({ sara, reem, nasaq, change, roles, membershipOf, invite, addTeam }) => {
      await addTeam({ scrumMaster: reem });
      const { teams } = await state();
      const res = await change(sara, 'demote', reem);
      expect([res.status, res.body]).toEqual([200, {}]);
      expect(await roles()).toEqual({ sara: 'ceo', omar: 'employee', reem: 'employee' });
      expect((await state()).teams).toEqual(teams);
      expect((await state()).activity).toMatchObject([
        {
          tenantId: nasaq,
          actorId: await membershipOf(sara),
          action: 'member_demoted',
          targetType: 'membership',
          targetId: await membershipOf(reem),
        },
      ]);
      expect(codeOf(await invite(reem))).toBe('FORBIDDEN');
      expect(codeOf(await change(reem, 'promote', reem))).toBe('FORBIDDEN');
    });
  });

  it('a demotion cancels what they sent for the role ceo, also expired ones, and nothing else (D173)', async () => {
    await inWorld(async (world) => {
      const { sara, reem, nasaq, other, sent, change, invite, membershipOf, advance } = world;
      const { addMembership } = world;
      await addMembership({ tenantId: other, userId: reem.id, role: 'ceo' });
      const send = async (
        who: Person,
        email: string,
        role: 'ceo' | 'employee',
        company?: string,
      ) => {
        expect((await invite(who, { email, role }, company)).status).toBe(201);
      };
      await send(reem, 'expired@example.com', 'ceo');
      advance(8 * 24 * 60 * 60_000);
      await send(reem, 'pending@example.com', 'ceo');
      const link = tokenIn(sent.at(-1));
      await send(reem, 'employee@example.com', 'employee');
      await send(sara, 'of-sara@example.com', 'ceo');
      await send(reem, 'elsewhere@example.com', 'ceo', other);
      await send(reem, 'declined@example.com', 'ceo');
      await database.db
        .update(invitations)
        .set({ status: 'declined' })
        .where(eq(invitations.email, 'declined@example.com'));

      expect(codeOf(await change(sara, 'demote', reem))).toBe(200);
      const rows = (await state()).invitations;
      expect(Object.fromEntries(rows.map((row) => [row.email, row.status]))).toEqual({
        'expired@example.com': 'cancelled',
        'pending@example.com': 'cancelled',
        'employee@example.com': 'pending',
        'of-sara@example.com': 'pending',
        'elsewhere@example.com': 'pending',
        'declined@example.com': 'declined',
      });
      const cancelled = rows.filter(({ status }) => status === 'cancelled');
      expect(cancelled.every(({ respondedAt }) => respondedAt !== null)).toBe(true);
      const logged = await activityOf('invitation_cancelled');
      const actorId = await membershipOf(sara);
      expect(logged).toHaveLength(2);
      for (const { id, email } of cancelled) {
        expect(logged).toContainEqual(
          expect.objectContaining({
            tenantId: nasaq,
            actorId,
            targetType: 'invitation',
            targetId: id,
            details: { email, role: 'ceo' },
          }),
        );
      }
      const opened = await sara.send('post', '/api/received-invitations/open', {
        body: { token: link },
      });
      expect(codeOf(opened)).toBe('INVITATION_CANCELLED');
    });
  });

  it('handing the company over: promote somebody, then demote yourself', async () => {
    await inWorld(async ({ sara, omar, reem, change, roles, membershipOf }) => {
      expect(codeOf(await change(sara, 'demote', reem))).toBe(200);
      const before = await state();
      // The only CEO now.
      expect(codeOf(await change(sara, 'demote', sara))).toBe('LAST_CEO');
      expect(await state()).toEqual(before);
      expect(codeOf(await change(sara, 'promote', omar))).toBe(200);
      expect(codeOf(await change(sara, 'demote', sara))).toBe(200);
      expect(await roles()).toEqual({ sara: 'employee', omar: 'ceo', reem: 'employee' });
      const own = await membershipOf(sara);
      expect((await activityOf('member_demoted')).at(-1)).toMatchObject({
        actorId: own,
        targetId: own,
      });
    });
  });

  it('a former CEO, and a CEO of another company, do not count as another CEO', async () => {
    await inWorld(async ({ sara, reem, change }) => {
      await database.db
        .update(memberships)
        .set({ endedAt: new Date() })
        .where(eq(memberships.userId, reem.id));
      expect(codeOf(await change(sara, 'demote', sara))).toBe('LAST_CEO');
    });
  });

  it.each(CHANGES)('%s: refused, and nothing is saved', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, lina, zain, reem, nasaq, other, membershipOf, addMembership } = world;
      const ofLina = await membershipOf(lina, other);
      // Sara is also in the other company, so only the header decides.
      await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
      const before = await state();
      const check = async (who: Person, id: string, code: string) => {
        const res = await who.send('post', pathOf(change, id), { company: nasaq });
        expect(codeOf(res), id).toBe(code);
      };
      for (const one of [sara, omar, zain, reem]) {
        await check(omar, await membershipOf(one), 'FORBIDDEN');
      }
      await check(omar, ofLina, 'NOT_FOUND');
      for (const id of [ofLina, 'nobody', nasaq]) await check(sara, id, 'NOT_FOUND');
      await check(sara, await membershipOf(zain), 'STALE_STATE');
      const already = change === 'promote' ? [sara, reem] : [omar];
      for (const one of already) await check(sara, await membershipOf(one), 'STALE_STATE');
      expect(await state()).toEqual(before);
    });
  });

  it.each(CHANGES)('%s: without its log rows nothing is saved', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, reem, grantTo, invite } = world;
      await grantTo(omar);
      await invite(reem, { role: 'ceo' });
      const before = await state();
      // The last row of the log that each one writes, so that everything else was saved by then.
      const last = change === 'promote' ? 'permission_revoked' : 'invitation_cancelled';
      const res = await withoutLog(database, last, () =>
        world.change(sara, change, change === 'promote' ? omar : reem),
      );
      expect(codeOf(res)).toBe('INTERNAL');
      expect(await state()).toEqual(before);
    });
  });
});

describe('requests at the same time', () => {
  const meet = (calls: (() => Promise<Response>)[]) =>
    meetAtLock(database.pool, {
      hold: (client) => client.query(HOLD_COMPANIES),
      waiting: COMPANY_LOCK,
      calls,
    }).then(codesOf);

  it.each([
    ['two CEOs demote each other', ['reem', 'sara'], 'FORBIDDEN'],
    ['two CEOs demote themselves', ['sara', 'reem'], 'LAST_CEO'],
  ] as const)('%s: one CEO stays', async (_name, [first, second], refused) => {
    await inWorld(async ({ sara, reem, change, roles }) => {
      const people = { sara, reem };
      const codes = await meet([
        () => change(sara, 'demote', people[first]),
        () => change(reem, 'demote', people[second]),
      ]);
      expect(codes.map(String).toSorted()).toEqual(['200', refused]);
      const left = Object.values(await roles()).filter((role) => role === 'ceo');
      expect(left).toHaveLength(1);
      expect(await activityOf('member_demoted')).toHaveLength(1);
    });
  });

  it.each(CHANGES)('%s by two CEOs at once: one works, and one log row', async (change) => {
    await inWorld(async (world) => {
      const { sara, omar, lina, reem, nasaq, addMembership } = world;
      await addMembership({ tenantId: nasaq, userId: lina.id, role: 'ceo' });
      const target = change === 'promote' ? omar : reem;
      const codes = await meet([sara, lina].map((ceo) => () => world.change(ceo, change, target)));
      expect(codes.map(String).toSorted()).toEqual(['200', 'STALE_STATE']);
      expect(await activityOf('member_promoted', 'member_demoted')).toHaveLength(1);
    });
  });

  it.each([
    ['the CEO is an employee now', 'sara', "role = 'employee'", 'FORBIDDEN'],
    ['the CEO left', 'sara', 'ended_at = now()', 'NOT_A_MEMBER'],
    ['the other person left', 'omar', 'ended_at = now()', 'STALE_STATE'],
  ] as const)('%s, since a moment before', async (_name, who, values, code) => {
    await inWorld(async (world) => {
      const { sara, omar, change, membershipOf } = world;
      const changed = await membershipOf(world[who]);
      const results = await meetAtLock(database.pool, {
        hold: async (client) => {
          await client.query(HOLD_COMPANIES);
          await client.query(`update memberships set ${values} where id = $1`, [changed]);
        },
        waiting: COMPANY_LOCK,
        calls: [() => change(sara, 'promote', omar)],
        keep: true,
      });
      expect(codesOf(results)).toEqual([code]);
      expect((await state()).activity).toEqual([]);
    });
  });

  it('an employee is refused without waiting for the company', async () => {
    await inWorld(async ({ omar, reem, change }) => {
      const holder = await database.pool.connect();
      try {
        await holder.query('begin');
        await holder.query(HOLD_COMPANIES);
        const late = new Promise((resolve) => setTimeout(resolve, 2_000, 'it waited'));
        const answer = change(omar, 'demote', reem).then(codeOf);
        expect(await Promise.race([answer, late])).toBe('FORBIDDEN');
      } finally {
        await holder.query('rollback');
        holder.release();
      }
    });
  });

  it('accepting an invitation for the role ceo while its sender is demoted', async () => {
    await inWorld(async ({ sara, reem, nasaq, change, invite, signedUp }) => {
      const { id } = (await invite(reem, { role: 'ceo' })).body as { id: string };
      const noor = await signedUp('New');
      const [demoted, accepted] = await meet([
        () => change(sara, 'demote', reem),
        () => noor.send('post', `/api/received-invitations/${id}/accept`),
      ]);
      expect(demoted).toBe(200);
      const [invitation] = (await state()).invitations;
      const joined = (await state()).memberships.filter(
        ({ userId, tenantId }) => userId === noor.id && tenantId === nasaq,
      );
      // Whoever was first decides, and never both.
      expect([accepted, invitation?.status, joined.map(({ role }) => role)]).toEqual(
        accepted === 200 ? [200, 'accepted', ['ceo']] : ['INVITATION_CANCELLED', 'cancelled', []],
      );
    });
  });

  it('a CEO who invites or resends while they are demoted leaves nothing for the role ceo', async () => {
    await inWorld(async ({ sara, reem, nasaq, change, invite }) => {
      const { id } = (await invite(reem, { role: 'ceo' })).body as { id: string };
      const demotion = () => change(sara, 'demote', reem);
      const [demoted, resent] = await meet([
        demotion,
        () => reem.send('post', `${INVITATIONS}/${id}/resend`, { company: nasaq }),
      ]);
      expect(demoted).toBe(200);
      expect([200, 'FORBIDDEN']).toContain(resent);

      expect(codeOf(await change(sara, 'promote', reem))).toBe(200);
      const [again, invited] = await meet([
        demotion,
        () => invite(reem, { role: 'ceo', email: 'two@example.com' }),
      ]);
      expect(again).toBe(200);
      expect([201, 'FORBIDDEN']).toContain(invited);
      const open = (await state()).invitations.filter(({ status }) => status === 'pending');
      expect(open).toEqual([]);
    });
  });

  it('the permission to invite, given while the person is promoted, does not stay', async () => {
    await inWorld(async ({ sara, omar, reem, change }) => {
      const [promoted, given] = await meet([
        () => change(sara, 'promote', omar),
        () => change(reem, 'allow-inviting', omar),
      ]);
      expect(promoted).toBe(200);
      expect([200, 'STALE_STATE']).toContain(given);
      expect((await state()).grants.filter(({ revokedAt }) => revokedAt === null)).toEqual([]);
    });
  });
});
