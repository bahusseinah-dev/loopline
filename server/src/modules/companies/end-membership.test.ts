import { randomUUID } from 'node:crypto';
import type { InvitationResponse, MembersResponse } from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  users,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import {
  COMPANY_LOCK,
  errorCodeOf,
  expectIsolated,
  HOLD_COMPANIES,
  withoutLog,
  type Person,
} from './company-test-world.ts';
import { inInviteWorld, INVITATIONS, type InviteWorld } from './invitation-test-world.ts';

// Ending the membership of somebody (UC15), and leaving (UC12).

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const codeOf = (res: Response) => errorCodeOf(res) ?? res.status;
const codesOf = (results: PromiseSettledResult<Response>[]) =>
  results.map((one) => (one.status === 'fulfilled' ? codeOf(one.value) : String(one.reason)));
const pathOf = (id: string) => `/api/members/${id}/end`;
const LEAVE = '/api/company/leave';

type EndWorld = InviteWorld & {
  /** A second CEO of Nasaq. */
  reem: Person;
  end: (who: Person, target: Person) => Promise<Response>;
  leave: (who: Person) => Promise<Response>;
};

const inWorld = (run: (world: EndWorld) => Promise<void>) =>
  inInviteWorld(database, async (world) => {
    const { nasaq, signedUp, addMembership, membershipOf } = world;
    const reem = await signedUp('Reem');
    await addMembership({ tenantId: nasaq, userId: reem.id, role: 'ceo' });
    await run({
      ...world,
      reem,
      end: async (who, target) =>
        who.send('post', pathOf(await membershipOf(target)), { company: nasaq }),
      leave: (who) => who.send('post', LEAVE, { company: nasaq }),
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
const userRow = async ({ id }: Person) =>
  (await database.db.select().from(users).where(eq(users.id, id)))[0];
const actionsOf = async () => (await state()).activity.map(({ action }) => action);

/** Everything that somebody can have, and a second company. */
async function withEverything(world: EndWorld, person: Person) {
  const { nasaq, other, sara, reem, membershipOf, grantTo, addTeam, addMembership } = world;
  await addMembership({ tenantId: other, userId: person.id, role: 'employee' });
  await grantTo(person, { tenantId: other });
  await grantTo(person);
  const first = await addTeam({ scrumMaster: person, developer: sara });
  const second = await addTeam({ developer: person });
  const elsewhere = await addTeam({ tenantId: other, scrumMaster: person });
  const membershipId = await membershipOf(person);
  await database.db.insert(permissionGrants).values({
    tenantId: nasaq,
    membershipId,
    permission: 'split_items',
    teamId: second,
    grantedBy: await membershipOf(reem),
  });
  return { first, second, elsewhere, membershipId };
}

describe('POST /api/members/:id/end', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { sara, omar, membershipOf } = world;
      await expectIsolated(database, world, {
        method: 'post',
        path: pathOf(await membershipOf(omar)),
        ofRow: true,
        allowed: sara,
      });
    });
  });

  it('ends the access at once, and the account and the other company stay', async () => {
    await inWorld(async (world) => {
      const { sara, omar, nasaq, other, end } = world;
      await withEverything(world, omar);
      await database.db.update(users).set({ lastCompanyId: nasaq }).where(eq(users.id, omar.id));
      const account = await userRow(omar);

      const res = await end(sara, omar);
      expect([res.status, res.body]).toEqual([200, {}]);
      for (const path of ['/api/company', '/api/members', INVITATIONS]) {
        expect(codeOf(await omar.send('get', path, { company: nasaq })), path).toBe('NOT_A_MEMBER');
      }
      // Still signed in, in the same account, and the other company is the one to open now.
      expect(await userRow(omar)).toEqual(account);
      const me = await omar.send('get', '/api/auth/me');
      expect(me.body).toMatchObject({ user: { id: omar.id, companyId: other } });
      expect(codeOf(await omar.send('get', INVITATIONS, { company: other }))).toBe(200);
    });
  });

  it('ends everything that belongs to the membership, with a log row for each, and nothing else', async () => {
    await inWorld(async (world) => {
      const { sara, omar, nasaq, other, end, membershipOf } = world;
      const { first, second, elsewhere, membershipId } = await withEverything(world, omar);
      const boss = await membershipOf(sara);
      expect((await end(sara, omar)).status).toBe(200);

      const after = await state();
      expect(after.memberships.find(({ id }) => id === membershipId)).toMatchObject({
        role: 'employee',
        endedAt: expect.any(Date) as Date,
      });
      const open = after.grants.filter(({ revokedAt }) => revokedAt === null);
      expect(open.map(({ tenantId }) => tenantId)).toEqual([other]);
      expect(after.grants.filter(({ tenantId }) => tenantId === nasaq)).toMatchObject([
        { revokedBy: boss },
        { revokedBy: boss },
      ]);
      const stillIn = after.teams.filter(({ leftAt }) => leftAt === null);
      expect(stillIn.map((one) => [one.teamId, one.membershipId])).toEqual([
        [first, boss],
        [elsewhere, await membershipOf(omar, other)],
      ]);

      const common = { tenantId: nasaq, actorId: boss };
      const person = { ...common, targetType: 'membership', targetId: membershipId };
      expect(after.activity).toHaveLength(6);
      for (const row of [
        { ...person, action: 'membership_ended', teamId: null, details: { role: 'employee' } },
        {
          ...person,
          action: 'permission_revoked',
          teamId: null,
          details: { permission: 'invite_members' },
        },
        {
          ...person,
          action: 'permission_revoked',
          teamId: second,
          details: { permission: 'split_items' },
        },
        {
          ...person,
          action: 'team_member_removed',
          teamId: first,
          details: { role: 'scrum_master' },
        },
        {
          ...person,
          action: 'team_member_removed',
          teamId: second,
          details: { role: 'developer' },
        },
        {
          ...common,
          action: 'scrum_master_changed',
          targetType: 'team',
          targetId: first,
          teamId: first,
          details: { from: membershipId, to: null },
        },
      ]) {
        expect(after.activity).toContainEqual(expect.objectContaining(row));
      }
    });
  });

  it('of a CEO: cancels what they sent for the role ceo, and keeps the other ones (D173)', async () => {
    await inWorld(async ({ sara, reem, invite, end, signedUp, membershipOf }) => {
      const send = async (email: string, role: 'ceo' | 'employee') =>
        ((await invite(reem, { email, role })).body as InvitationResponse).id;
      const boss = await send('reem2@example.com', 'ceo');
      const worker = await send('reem3@example.com', 'employee');
      expect((await end(sara, reem)).status).toBe(200);
      expect((await state()).activity).toContainEqual(
        expect.objectContaining({
          action: 'invitation_cancelled',
          actorId: await membershipOf(sara),
          targetId: boss,
          details: { email: 'reem2@example.com', role: 'ceo' },
        }),
      );
      const answer = async (name: string, id: string) =>
        codeOf(await (await signedUp(name)).send('post', `/api/received-invitations/${id}/accept`));
      // Nobody comes back as a CEO with an invitation of their own.
      expect(await answer('Reem2', boss)).toBe('INVITATION_CANCELLED');
      expect(await answer('Reem3', worker)).toBe(200);
    });
  });

  it('first of the former members, and back with a new invitation, without the old rights', async () => {
    await inWorld(async (world) => {
      const { sara, omar, nasaq, invite, end } = world;
      const { membershipId } = await withEverything(world, omar);
      expect((await invite(omar)).status).toBe(201);
      expect((await end(sara, omar)).status).toBe(200);
      const list = async () =>
        (await sara.send('get', '/api/members', { company: nasaq })).body as MembersResponse;
      const left = await list();
      expect(left.active.map(({ name }) => name)).not.toContain('Omar');
      expect(left.former).toMatchObject([
        { name: 'Omar', id: membershipId, role: 'employee' },
        { name: 'Zain' },
      ]);

      const again = await invite(sara, { email: 'omar@example.com' });
      expect(again.status).toBe(201);
      const { id } = again.body as InvitationResponse;
      const joined = await omar.send('post', `/api/received-invitations/${id}/accept`);
      expect(joined.status).toBe(200);
      const back = await list();
      expect(back.former.map(({ name }) => name)).not.toContain('Omar');
      const now = back.active.find(({ name }) => name === 'Omar');
      expect(now).toMatchObject({ role: 'employee', hasInvitePermission: false });
      expect(now?.id).not.toBe(membershipId);
      expect(codeOf(await omar.send('get', INVITATIONS, { company: nasaq }))).toBe('FORBIDDEN');
      const teams = (await state()).teams.filter((one) => one.membershipId === now?.id);
      expect(teams).toEqual([]);
    });
  });

  it('yourself: you leave, and the only CEO cannot (D193)', async () => {
    await inWorld(async ({ sara, reem, end, membershipOf }) => {
      const own = await membershipOf(reem);
      expect((await end(reem, reem)).status).toBe(200);
      expect((await state()).activity).toMatchObject([
        { action: 'membership_left', actorId: own, targetId: own },
      ]);
      const before = await state();
      expect(codeOf(await end(sara, sara))).toBe('LAST_CEO');
      expect(await state()).toEqual(before);
    });
  });

  it('refused, and nothing is saved', async () => {
    await inWorld(async (world) => {
      const { sara, omar, lina, zain, reem, nasaq, other } = world;
      const { membershipOf, addMembership } = world;
      const ofLina = await membershipOf(lina, other);
      // Sara is also in the other company, so only the header decides.
      await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
      const before = await state();
      const check = async (who: Person, id: string, code: string) => {
        expect(codeOf(await who.send('post', pathOf(id), { company: nasaq })), id).toBe(code);
      };
      // Also himself: leaving has an address of its own.
      for (const one of [sara, omar, zain, reem]) {
        await check(omar, await membershipOf(one), 'FORBIDDEN');
      }
      await check(omar, ofLina, 'NOT_FOUND');
      for (const id of [ofLina, 'nobody', randomUUID()]) await check(sara, id, 'NOT_FOUND');
      await check(sara, await membershipOf(zain), 'STALE_STATE');
      expect(await state()).toEqual(before);
    });
  });

  it('without one of its log rows nothing is saved', async () => {
    await inWorld(async (world) => {
      const { sara, reem, invite, end } = world;
      await withEverything(world, reem);
      await invite(reem, { role: 'ceo' });
      const before = await state();
      // The last one of all.
      const res = await withoutLog(database, 'invitation_cancelled', () => end(sara, reem));
      expect(codeOf(res)).toBe('INTERNAL');
      expect(await state()).toEqual(before);
    });
  });
});

describe('POST /api/company/leave', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { other, reem, omar, addMembership } = world;
      // So that Lina is not the only CEO of her company, and can leave it.
      await addMembership({ tenantId: other, userId: reem.id, role: 'ceo' });
      await expectIsolated(database, world, {
        method: 'post',
        path: LEAVE,
        ofRow: false,
        allowed: omar,
      });
    });
  });

  it('an employee: the same ends as above, with the person as the actor', async () => {
    await inWorld(async (world) => {
      const { omar, nasaq, other, leave } = world;
      const { first, second, membershipId } = await withEverything(world, omar);
      await database.db.update(users).set({ lastCompanyId: nasaq }).where(eq(users.id, omar.id));
      const account = await userRow(omar);
      const res = await leave(omar);
      expect([res.status, res.body]).toEqual([200, {}]);

      const after = await state();
      const ofNasaq = <Row extends { tenantId: string }>(rows: Row[]) =>
        rows.filter(({ tenantId }) => tenantId === nasaq);
      expect(after.memberships.find(({ id }) => id === membershipId)?.endedAt).not.toBeNull();
      expect(ofNasaq(after.grants).map(({ revokedBy }) => revokedBy)).toEqual([
        membershipId,
        membershipId,
      ]);
      const own = after.teams.filter((one) => one.membershipId === membershipId);
      expect(own.map(({ teamId, leftAt }) => [teamId, leftAt !== null])).toEqual([
        [first, true],
        [second, true],
      ]);
      expect(after.activity.map(({ action }) => action).toSorted()).toEqual([
        'membership_left',
        'permission_revoked',
        'permission_revoked',
        'scrum_master_changed',
        'team_member_removed',
        'team_member_removed',
      ]);
      expect(new Set(after.activity.map(({ actorId }) => actorId))).toEqual(
        new Set([membershipId]),
      );

      // Still signed in, in the same account, and the other company opens.
      expect(await userRow(omar)).toEqual(account);
      const me = await omar.send('get', '/api/auth/me');
      expect(me.body).toMatchObject({ user: { companyId: other } });
      expect(codeOf(await leave(omar))).toBe('NOT_A_MEMBER');
    });
  });

  it('without another company: none to open', async () => {
    await inWorld(async ({ omar, leave }) => {
      expect((await leave(omar)).status).toBe(200);
      const me = await omar.send('get', '/api/auth/me');
      expect(me.body).toMatchObject({ user: { companyId: null } });
    });
  });

  it('a CEO: cancels what they sent for the role ceo (D173)', async () => {
    await inWorld(async ({ reem, invite, leave }) => {
      await invite(reem, { email: 'reem2@example.com', role: 'ceo' });
      await invite(reem, { email: 'reem3@example.com' });
      expect((await leave(reem)).status).toBe(200);
      const after = await state();
      expect(after.invitations.map(({ role, status }) => [role, status]).toSorted()).toEqual([
        ['ceo', 'cancelled'],
        ['employee', 'pending'],
      ]);
      expect(await actionsOf()).toContain('invitation_cancelled');
    });
  });

  it('the only CEO cannot, before somebody else is one (D37)', async () => {
    await inWorld(async ({ sara, omar, reem, nasaq, leave, membershipOf }) => {
      expect((await leave(reem)).status).toBe(200);
      const before = await state();
      expect(codeOf(await leave(sara))).toBe('LAST_CEO');
      expect(await state()).toEqual(before);
      const promote = `/api/members/${await membershipOf(omar)}/promote`;
      expect((await sara.send('post', promote, { company: nasaq })).status).toBe(200);
      expect((await leave(sara)).status).toBe(200);
    });
  });

  it('without its log row nothing is saved', async () => {
    await inWorld(async ({ omar, leave }) => {
      const before = await state();
      const res = await withoutLog(database, 'membership_left', () => leave(omar));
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
  const ceos = async (tenantId: InviteWorld['nasaq']) =>
    (
      await database.db
        .select()
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'ceo')))
    ).filter(({ endedAt }) => endedAt === null);

  it('two CEOs remove each other: one stays', async () => {
    await inWorld(async ({ sara, reem, nasaq, end }) => {
      const codes = await meet([() => end(sara, reem), () => end(reem, sara)]);
      expect(codes.map(String).toSorted()).toEqual(['200', 'NOT_A_MEMBER']);
      expect(await ceos(nasaq)).toHaveLength(1);
      expect(await actionsOf()).toEqual(['membership_ended']);
    });
  });

  it('both CEOs leave: one stays', async () => {
    await inWorld(async ({ sara, reem, nasaq, leave }) => {
      const codes = await meet([sara, reem].map((ceo) => () => leave(ceo)));
      expect(codes.map(String).toSorted()).toEqual(['200', 'LAST_CEO']);
      expect(await ceos(nasaq)).toHaveLength(1);
    });
  });

  it('one CEO leaves, the other one demotes themselves: one stays', async () => {
    await inWorld(async ({ sara, reem, nasaq, leave, membershipOf }) => {
      const own = await membershipOf(reem);
      const codes = await meet([
        () => leave(sara),
        () => reem.send('post', `/api/members/${own}/demote`, { company: nasaq }),
      ]);
      expect(codes.map(String).toSorted()).toEqual(['200', 'LAST_CEO']);
      expect(await ceos(nasaq)).toHaveLength(1);
    });
  });

  it('leaving twice, or while a CEO removes them: once, and one log row', async () => {
    await inWorld(async ({ sara, omar, leave, end }) => {
      const codes = await meet([() => leave(omar), () => leave(omar), () => end(sara, omar)]);
      expect(codes.filter((code) => code === 200)).toHaveLength(1);
      expect(await actionsOf()).toHaveLength(1);
    });
  });

  it('two CEOs remove the same person: one works, and one log row', async () => {
    await inWorld(async ({ sara, reem, omar, end }) => {
      const codes = await meet([sara, reem].map((ceo) => () => end(ceo, omar)));
      expect(codes.map(String).toSorted()).toEqual(['200', 'STALE_STATE']);
      expect(await actionsOf()).toEqual(['membership_ended']);
    });
  });

  it('a CEO removes the other one, who demotes themselves: one stays', async () => {
    await inWorld(async ({ sara, reem, nasaq, end, membershipOf }) => {
      const own = await membershipOf(reem);
      const codes = await meet([
        () => end(sara, reem),
        () => reem.send('post', `/api/members/${own}/demote`, { company: nasaq }),
      ]);
      expect(codes[0]).toBe(200);
      expect([200, 'NOT_A_MEMBER']).toContain(codes[1]);
      expect(await ceos(nasaq)).toHaveLength(1);
    });
  });

  it('a request of the person that already runs is saved before the end, or refused', async () => {
    await inWorld(async ({ sara, omar, grantTo, invite, end }) => {
      await grantTo(omar);
      const [ended, invited] = await meet([() => end(sara, omar), () => invite(omar)]);
      expect(ended).toBe(200);
      const actions = await actionsOf();
      // Never anything of theirs after the end.
      expect([invited, actions]).toEqual(
        invited === 201
          ? [201, ['invitation_sent', 'membership_ended', 'permission_revoked']]
          : ['NOT_A_MEMBER', ['membership_ended', 'permission_revoked']],
      );
    });
  });

  it('accepting, cancelling and resending their ceo invitation while they are removed', async () => {
    await inWorld(async ({ sara, reem, nasaq, invite, end, signedUp }) => {
      const { id } = (await invite(reem, { role: 'ceo' })).body as InvitationResponse;
      const noor = await signedUp('New');
      const [ended, accepted, resent] = await meet([
        () => end(sara, reem),
        () => noor.send('post', `/api/received-invitations/${id}/accept`),
        () => sara.send('post', `${INVITATIONS}/${id}/resend`, { company: nasaq }),
      ]);
      expect(ended).toBe(200);
      expect([200, 'STALE_STATE']).toContain(resent);
      const [invitation] = (await state()).invitations;
      expect([accepted, invitation?.status]).toEqual(
        accepted === 200 ? [200, 'accepted'] : ['INVITATION_CANCELLED', 'cancelled'],
      );
    });
  });
});
