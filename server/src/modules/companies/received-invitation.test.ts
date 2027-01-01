import { randomUUID } from 'node:crypto';
import {
  acceptInvitationResponseSchema,
  openInvitationResponseSchema,
  receivedInvitationsResponseSchema,
  USER_ID_HEADER,
  type CreateInvitationRequest,
} from '@loopline/shared';
import { and, eq, sql } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  teams,
  users,
  type TenantId,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { errorCodeOf, type Person } from './company-test-world.ts';
import { INVITATION_LIMITS, type InvitationLimits } from './invitation-limits.ts';
import { inInviteWorld, tokenIn, type InviteWorld } from './invitation-test-world.ts';

const RECEIVED = '/api/received-invitations';
const NOOR = 'noor@example.com';
const DAY_MS = 24 * 60 * 60_000;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type Invited = { id: string; token: string };

type AnswerWorld = InviteWorld & {
  /** Sara, CEO of Nasaq, invites Noor, unless the test says something else. */
  invited: (
    input?: Partial<CreateInvitationRequest>,
    from?: { person: Person; company: TenantId },
  ) => Promise<Invited>;
  /** Without a person: nobody is signed in. */
  open: (token: string, person?: Person) => Promise<Response>;
};

const inWorld = (
  run: (world: AnswerWorld) => Promise<void>,
  limits?: Partial<InvitationLimits>,
): Promise<void> =>
  inInviteWorld(
    database,
    async (world) => {
      const { app, sent, sara, nasaq, invite } = world;
      await run({
        ...world,
        invited: async (input = {}, from = { person: sara, company: nasaq }) => {
          const res = await invite(from.person, { email: NOOR, ...input }, from.company);
          expect(res.status, res.text).toBe(201);
          return { id: (res.body as { id: string }).id, token: tokenIn(sent.at(-1)) };
        },
        open: async (token, person) =>
          person === undefined
            ? request(app).post(`${RECEIVED}/open`).send({ token })
            : person.send('post', `${RECEIVED}/open`, { body: { token } }),
      });
    },
    limits,
  );

const accept = (person: Person, id: string) => person.send('post', `${RECEIVED}/${id}/accept`);
const decline = (person: Person, id: string) => person.send('post', `${RECEIVED}/${id}/decline`);
const listOf = async (person: Person) =>
  receivedInvitationsResponseSchema.parse((await person.send('get', RECEIVED)).body).invitations;

const invitationRow = async (id: string) => {
  const [row] = await database.db.select().from(invitations).where(eq(invitations.id, id));
  if (row === undefined) throw new Error('the invitation is gone');
  return row;
};
const activityOf = (action: string) =>
  database.db.select().from(activityLog).where(eq(activityLog.action, action));
const membershipsOf = (person: Person, tenantId: TenantId) =>
  database.db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, person.id), eq(memberships.tenantId, tenantId)))
    .orderBy(memberships.startedAt);
const setStatus = (id: string, status: 'cancelled' | 'declined' | 'accepted') =>
  database.db.update(invitations).set({ status }).where(eq(invitations.id, id));

/** What must not have happened after a refusal. */
async function expectNotJoined(person: Person, tenantId: TenantId): Promise<void> {
  expect(await membershipsOf(person, tenantId)).toEqual([]);
  expect(await activityOf('invitation_accepted')).toEqual([]);
  expect(await activityOf('invitation_declined')).toEqual([]);
}

describe('POST /api/received-invitations/open', () => {
  it('a visitor sees only what the two forms need', async () => {
    await inWorld(async ({ invited, open, signedUp, addTeam, sara, nasaq, log }) => {
      const teamId = await addTeam();
      const { id, token } = await invited({ teamId, message: 'A private hello' });

      const res = await open(token);
      expect(res.status).toBe(200);
      // toEqual, so one more field would fail.
      expect(res.body).toEqual({
        status: 'sign_in_first',
        companyName: 'Nasaq',
        email: NOOR,
        hasAccount: false,
      });
      for (const secret of [id, nasaq, teamId, sara.id, 'Sara', 'private hello', 'employee']) {
        expect(res.text).not.toContain(secret);
      }

      await signedUp('Noor');
      expect((await open(token)).body).toMatchObject({ hasAccount: true });
      expect(log()).not.toContain(token);
    });
  });

  it('a session that is over is a visitor', async () => {
    await inWorld(async ({ app, invited }) => {
      const { token } = await invited();
      const res = await request(app)
        .post(`${RECEIVED}/open`)
        .set('Cookie', 'loopline_session=over')
        .send({ token });
      expect(res.body).toMatchObject({ status: 'sign_in_first' });
    });
  });

  it('the invited person sees everything, in any letter case, and nothing changes', async () => {
    await inWorld(async ({ invited, open, signedUp, addTeam, nasaq }) => {
      const teamId = await addTeam();
      const message = 'Hello\n<b>Noor</b>';
      const { id, token } = await invited({ teamId, message, email: 'NOOR@Example.com' });
      const noor = await signedUp('Noor');
      const before = await invitationRow(id);
      const [team] = await database.db.select().from(teams).where(eq(teams.id, teamId));

      const res = await open(token, noor);
      expect(openInvitationResponseSchema.parse(res.body)).toEqual({
        status: 'ready',
        invitation: {
          id,
          companyName: 'Nasaq',
          inviterName: 'Sara',
          message,
          role: 'employee',
          teamName: team?.name,
          expiresAt: before.expiresAt.toISOString(),
        },
      });
      expect(res.text).not.toContain(nasaq);
      expect(await invitationRow(id)).toEqual(before);
    });
  });

  it('INVITATION_EMAIL_MISMATCH: names only the invited email', async () => {
    await inWorld(async ({ invited, open, lina }) => {
      const { token } = await invited({ message: 'A private hello' });
      const res = await open(token, lina);
      expect(res.status).toBe(403);
      expect((res.body as { error: object }).error).toEqual({
        code: 'INVITATION_EMAIL_MISMATCH',
        requestId: expect.any(String) as string,
        invitedEmail: NOOR,
      });
    });
  });

  it('the token is needed, and stays out of the log also when it opens nothing', async () => {
    await inWorld(async ({ app, open, log }) => {
      const missing = await request(app).post(`${RECEIVED}/open`).send({});
      expect(errorCodeOf(missing)).toBe('VALIDATION');
      for (const token of ['', 'half-a-token', 'x'.repeat(200)]) {
        const res = await open(token);
        expect([res.status, errorCodeOf(res)]).toEqual([404, 'NOT_FOUND']);
      }
      expect(log()).not.toContain('half-a-token');
    });
  });
});

describe('an email that nobody verified (D38)', () => {
  it('opens nothing', async () => {
    await inWorld(async ({ invited, open, signedUp, nasaq }) => {
      const { id, token } = await invited();
      const noor = await signedUp('Noor');
      await database.db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, noor.id));

      expect(errorCodeOf(await open(token, noor))).toBe('INVITATION_EMAIL_MISMATCH');
      expect(await listOf(noor)).toEqual([]);
      expect(errorCodeOf(await accept(noor, id))).toBe('NOT_FOUND');
      expect(errorCodeOf(await decline(noor, id))).toBe('NOT_FOUND');
      await expectNotJoined(noor, nasaq);
      expect((await invitationRow(id)).status).toBe('pending');
    });
  });
});

describe('an invitation that cannot be answered any more', () => {
  it.each([
    ['cancelled', 'INVITATION_CANCELLED'],
    ['declined', 'INVITATION_ALREADY_ANSWERED'],
    ['accepted', 'INVITATION_ALREADY_ANSWERED'],
  ] as const)('%s: %s, before a wrong email', async (status, code) => {
    await inWorld(async ({ invited, open, signedUp, lina, nasaq }) => {
      const { id, token } = await invited();
      const noor = await signedUp('Noor');
      await setStatus(id, status);

      for (const res of [
        await open(token),
        await open(token, noor),
        await open(token, lina),
        await accept(noor, id),
        await decline(noor, id),
      ]) {
        expect([res.status, errorCodeOf(res)]).toEqual([409, code]);
        expect(res.text).not.toContain(NOOR);
      }
      expect(await listOf(noor)).toEqual([]);
      await expectNotJoined(noor, nasaq);
    });
  });

  it('INVITATION_EXPIRED from the last moment of the 7 days on', async () => {
    await inWorld(async ({ invited, open, signedUp, advance, nasaq }) => {
      const { id, token } = await invited();
      const noor = await signedUp('Noor');
      advance(7 * DAY_MS - 1);
      expect((await open(token, noor)).status).toBe(200);
      expect(await listOf(noor)).toHaveLength(1);

      advance(1);
      for (const res of [
        await open(token),
        await open(token, noor),
        await accept(noor, id),
        await decline(noor, id),
      ]) {
        expect([res.status, errorCodeOf(res)]).toEqual([409, 'INVITATION_EXPIRED']);
      }
      expect(await listOf(noor)).toEqual([]);
      await expectNotJoined(noor, nasaq);
    });
  });

  it('a renewed one: the old link is NOT_FOUND, and the new one works', async () => {
    await inWorld(async ({ invited, open, advance }) => {
      const old = await invited();
      advance(7 * DAY_MS);
      const renewed = await invited();
      expect(renewed.id).toBe(old.id);
      expect(errorCodeOf(await open(old.token))).toBe('NOT_FOUND');
      expect((await open(renewed.token)).status).toBe(200);
    });
  });

  it('ALREADY_MEMBER comes first, with the company to open', async () => {
    await inWorld(async ({ invited, open, signedUp, nasaq }) => {
      const { id, token } = await invited();
      const noor = await signedUp('Noor');
      expect((await accept(noor, id)).status).toBe(200);

      for (const res of [
        await open(token, noor),
        await accept(noor, id),
        await decline(noor, id),
      ]) {
        expect(res.status).toBe(409);
        expect((res.body as { error: object }).error).toMatchObject({
          code: 'ALREADY_MEMBER',
          company: { id: nasaq, name: 'Nasaq' },
        });
      }
      // Nobody else learns that.
      const visitor = await open(token);
      expect(errorCodeOf(visitor)).toBe('INVITATION_ALREADY_ANSWERED');
      expect(visitor.text).not.toContain(nasaq);
      expect((await invitationRow(id)).status).toBe('accepted');
    });
  });
});

describe('accepting', () => {
  it('saves the membership, the team, the answer, the company to open and two log rows', async () => {
    await inWorld(async ({ invited, signedUp, addTeam, nasaq, sent }) => {
      const teamId = await addTeam();
      const { id } = await invited({ teamId });
      const noor = await signedUp('Noor');
      const emailsBefore = sent.length;

      const res = await accept(noor, id);
      expect(res.status).toBe(200);
      const answer = acceptInvitationResponseSchema.parse(res.body);
      expect(answer.company).toEqual({
        id: nasaq,
        name: 'Nasaq',
        role: 'employee',
        canInvite: false,
      });
      expect(answer.user).toMatchObject({
        id: noor.id,
        companyId: nasaq,
        profileCompleted: false,
      });

      const [membership, ...others] = await membershipsOf(noor, nasaq);
      if (membership === undefined) throw new Error('there is no membership');
      expect(others).toEqual([]);
      expect(membership).toMatchObject({ role: 'employee', endedAt: null });
      const now = membership.startedAt;
      expect(await invitationRow(id)).toMatchObject({ status: 'accepted', respondedAt: now });
      expect(await database.db.select().from(teamMembers)).toMatchObject([
        {
          tenantId: nasaq,
          teamId,
          membershipId: membership.id,
          role: 'developer',
          joinedAt: now,
          leftAt: null,
        },
      ]);
      expect(await activityOf('invitation_accepted')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: membership.id,
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email: NOOR, role: 'employee' },
          createdAt: now,
        },
      ]);
      expect(await activityOf('team_member_added')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: membership.id,
          targetType: 'membership',
          targetId: membership.id,
          teamId,
        },
      ]);
      expect(sent).toHaveLength(emailsBefore);

      // Works at once, and only with the invited role.
      const company = await noor.send('get', '/api/company', { company: nasaq });
      expect(company.body).toMatchObject({ role: 'employee' });
    });
  });

  it('without a team; and with the role ceo', async () => {
    await inWorld(async ({ invited, signedUp, nasaq }) => {
      const { id } = await invited({ role: 'ceo' });
      const noor = await signedUp('Noor');
      expect((await accept(noor, id)).body).toMatchObject({
        company: { role: 'ceo', canInvite: true },
      });
      expect(await membershipsOf(noor, nasaq)).toMatchObject([{ role: 'ceo' }]);
      expect(await database.db.select().from(teamMembers)).toEqual([]);
      expect(await activityOf('team_member_added')).toEqual([]);
    });
  });

  it('a team that was archived since: joins without it, and the log says why', async () => {
    await inWorld(async ({ invited, open, signedUp, addTeam, nasaq }) => {
      const teamId = await addTeam();
      const { id, token } = await invited({ teamId });
      const noor = await signedUp('Noor');
      await database.db.update(teams).set({ archivedAt: new Date() }).where(eq(teams.id, teamId));

      expect((await open(token, noor)).body).toMatchObject({ invitation: { teamName: null } });
      expect((await accept(noor, id)).status).toBe(200);
      expect(await membershipsOf(noor, nasaq)).toHaveLength(1);
      expect(await database.db.select().from(teamMembers)).toEqual([]);
      expect(await activityOf('team_member_added')).toEqual([]);
      expect(await activityOf('invitation_accepted')).toMatchObject([
        { teamId, details: { teamArchived: true } },
      ]);
    });
  });

  it('the inviter lost the permission and the team, and then left: still valid (D159)', async () => {
    await inWorld(async (world) => {
      const { invited, open, signedUp, addTeam, grantTo, membershipOf, omar, nasaq } = world;
      await grantTo(omar);
      const teamId = await addTeam({ scrumMaster: omar });
      const { id, token } = await invited({ teamId }, { person: omar, company: nasaq });
      const now = new Date();
      await database.db.update(permissionGrants).set({ revokedAt: now });
      await database.db.update(teamMembers).set({ leftAt: now });
      await database.db
        .update(memberships)
        .set({ endedAt: now })
        .where(eq(memberships.id, await membershipOf(omar)));

      const noor = await signedUp('Noor');
      expect((await open(token, noor)).body).toMatchObject({
        invitation: { inviterName: 'Omar' },
      });
      expect((await accept(noor, id)).status).toBe(200);
    });
  });

  it('somebody who was here before gets a new membership, and nothing of the old one', async () => {
    await inWorld(async ({ invited, addTeam, grantTo, invite, zain, nasaq }) => {
      await grantTo(zain);
      await addTeam({ scrumMaster: zain });
      await database.db.update(permissionGrants).set({ revokedAt: new Date() });
      await database.db.update(teamMembers).set({ leftAt: new Date() });
      const [old] = await membershipsOf(zain, nasaq);

      const { id } = await invited({ email: 'zain@example.com' });
      expect((await accept(zain, id)).status).toBe(200);

      const [first, second, ...others] = await membershipsOf(zain, nasaq);
      expect(others).toEqual([]);
      expect(first).toEqual(old);
      expect(second).toMatchObject({ role: 'employee', endedAt: null });
      expect((await invite(zain)).status).toBe(403);
      const active = sql`${teamMembers.leftAt} is null`;
      expect(await database.db.select().from(teamMembers).where(active)).toEqual([]);
    });
  });

  it('saves nothing when a log row cannot be written', async () => {
    await inWorld(async ({ invited, signedUp, addTeam, nasaq }) => {
      const { id } = await invited({ teamId: await addTeam() });
      const noor = await signedUp('Noor');
      // The second row of two, so that everything else was written before.
      await database.pool.query(
        `alter table activity_log add constraint test_refuse
          check (action not in ('team_member_added', 'invitation_declined')) not valid`,
      );
      try {
        expect((await accept(noor, id)).status).toBe(500);
        expect((await decline(noor, id)).status).toBe(500);
      } finally {
        await database.pool.query('alter table activity_log drop constraint test_refuse');
      }
      await expectNotJoined(noor, nasaq);
      expect(await database.db.select().from(teamMembers)).toEqual([]);
      expect(await invitationRow(id)).toMatchObject({ status: 'pending', respondedAt: null });
      const [user] = await database.db.select().from(users).where(eq(users.id, noor.id));
      expect(user?.lastCompanyId).toBeNull();
    });
  });
});

describe('declining', () => {
  it('saves the answer and a log row without an actor, and nobody joins', async () => {
    await inWorld(async ({ invited, signedUp, addTeam, invite, sara, nasaq }) => {
      const teamId = await addTeam();
      const { id } = await invited({ teamId });
      const noor = await signedUp('Noor');

      const res = await decline(noor, id);
      expect([res.status, res.body]).toEqual([200, {}]);
      const { status, respondedAt } = await invitationRow(id);
      expect(status).toBe('declined');
      expect(await activityOf('invitation_declined')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: null,
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email: NOOR, role: 'employee' },
          createdAt: respondedAt,
        },
      ]);
      expect(await membershipsOf(noor, nasaq)).toEqual([]);
      expect(await database.db.select().from(teamMembers)).toEqual([]);
      // The company can ask again.
      expect((await invite(sara, { email: NOOR })).status).toBe(201);
    });
  });
});

describe('GET /api/received-invitations', () => {
  it('lists what this email can answer now, from every company, the newest first', async () => {
    await inWorld(async ({ invited, signedUp, advance, lina, other, nasaq }) => {
      const first = await invited({ email: 'Noor@example.com' });
      advance(1_000);
      const second = await invited({}, { person: lina, company: other });
      await invited({ email: 'somebody@example.com' });
      const noor = await signedUp('Noor');

      const list = await listOf(noor);
      expect(list.map(({ id }) => id)).toEqual([second.id, first.id]);
      expect(list.map(({ companyName }) => companyName)).toEqual(['Other company', 'Nasaq']);
      expect(JSON.stringify(list)).not.toContain(nasaq);
      expect(await listOf(lina)).toEqual([]);
    });
  });
});

describe('isolation', () => {
  it('needs a session, and the person that the page was opened for', async () => {
    await inWorld(async ({ app, invited, signedUp, nasaq, lina }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      for (const [method, path] of [
        ['get', RECEIVED],
        ['post', `${RECEIVED}/${id}/accept`],
        ['post', `${RECEIVED}/${id}/decline`],
      ] as const) {
        expect(errorCodeOf(await request(app)[method](path))).toBe('UNAUTHENTICATED');
        const changed = await noor.send(method, path, { headers: { [USER_ID_HEADER]: lina.id } });
        expect(errorCodeOf(changed)).toBe('USER_CHANGED');
      }
      await expectNotJoined(noor, nasaq);
    });
  });

  it('an invitation to somebody else is the same as none', async () => {
    await inWorld(async ({ invited, signedUp, sara, lina, zain, nasaq }) => {
      const { id } = await invited();
      await signedUp('Noor');
      const before = await invitationRow(id);
      // The CEO of the company too: only the invited person answers.
      for (const person of [sara, lina, zain]) {
        for (const one of [id, randomUUID(), 'not-an-id']) {
          for (const res of [await accept(person, one), await decline(person, one)]) {
            expect([res.status, errorCodeOf(res)]).toEqual([404, 'NOT_FOUND']);
          }
        }
      }
      expect(await invitationRow(id)).toEqual(before);
      expect(await membershipsOf(lina, nasaq)).toEqual([]);
    });
  });

  it('the CEO of another company joins the one of the invitation, and only as invited', async () => {
    await inWorld(async ({ invited, lina, nasaq, other }) => {
      const before = await membershipsOf(lina, other);
      const { id } = await invited({ email: 'lina@example.com' });

      const res = await accept(lina, id);
      expect(res.body).toMatchObject({
        user: { companyId: nasaq },
        company: { id: nasaq, name: 'Nasaq', role: 'employee', canInvite: false },
      });
      expect(await membershipsOf(lina, nasaq)).toMatchObject([{ role: 'employee' }]);
      expect(await membershipsOf(lina, other)).toEqual(before);
      const inOther = eq(activityLog.tenantId, other);
      expect(await database.db.select().from(activityLog).where(inOther)).toEqual([]);
    });
  });

  it('accepting in one company gives nothing in another', async () => {
    await inWorld(async ({ invited, signedUp, addTeam, lina, nasaq, other }) => {
      const mine = await invited({ teamId: await addTeam() });
      const theirs = await invited({ role: 'ceo' }, { person: lina, company: other });
      const noor = await signedUp('Noor');

      expect((await accept(noor, mine.id)).body).toMatchObject({ company: { id: nasaq } });
      expect(await membershipsOf(noor, other)).toEqual([]);
      expect((await invitationRow(theirs.id)).status).toBe('pending');
      const res = await noor.send('get', '/api/company', { company: other });
      expect(errorCodeOf(res)).toBe('NOT_A_MEMBER');
      const inOther = eq(activityLog.tenantId, other);
      expect(await database.db.select().from(activityLog).where(inOther)).toHaveLength(1);
    });
  });
});

describe('the limit of unknown links (D170)', () => {
  it('is the approved one', () => {
    expect(INVITATION_LIMITS.unknownLinksPerIp).toEqual({ max: 30, windowMs: 3_600_000 });
  });

  it('counts links that open nothing, and no others', async () => {
    await inWorld(
      async ({ invited, open, signedUp }) => {
        const { id, token } = await invited();
        const noor = await signedUp('Noor');
        for (let n = 0; n < 3; n += 1) expect((await open(token)).status).toBe(200);
        await setStatus(id, 'cancelled');
        for (let n = 0; n < 3; n += 1) expect((await open(token)).status).toBe(409);
        // Not a link, so it is not counted here.
        for (let n = 0; n < 3; n += 1) expect((await accept(noor, randomUUID())).status).toBe(404);

        expect((await open('wrong')).status).toBe(404);
        expect((await open('wrong')).status).toBe(404);
        const refused = await open('wrong');
        expect([refused.status, errorCodeOf(refused)]).toEqual([429, 'TOO_MANY_ATTEMPTS']);
        expect((await open(token)).status).toBe(429);
        expect(await listOf(noor)).toEqual([]);
      },
      { unknownLinksPerIp: { max: 2, windowMs: 60_000 } },
    );
  });
});

describe('requests at the same time', () => {
  /** The error code of each answer, or its status when it worked. */
  const codes = (results: PromiseSettledResult<Response>[]) =>
    results
      .map((one) => {
        if (one.status === 'rejected') return String(one.reason);
        const code = errorCodeOf(one.value);
        return typeof code === 'string' ? code : String(one.value.status);
      })
      .toSorted();
  const USER_LOCK = '%from "users"%for update%';
  const COMPANY_LOCK = '%from "companies"%for no key update%';
  const TEAM_LOCK = '%from "teams"%for update%';
  const INVITATION_LOCK = '%from "invitations"%for update%';

  it('accepting in two tabs: one membership', async () => {
    await inWorld(async ({ invited, signedUp, nasaq }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from users for update'),
        waiting: USER_LOCK,
        calls: [() => accept(noor, id), () => accept(noor, id)],
      });
      expect(codes(results)).toEqual(['200', 'ALREADY_MEMBER']);
      expect(await membershipsOf(noor, nasaq)).toHaveLength(1);
      expect(await activityOf('invitation_accepted')).toHaveLength(1);
    });
  });

  it('accepting and declining: one answer', async () => {
    await inWorld(async ({ invited, signedUp, nasaq }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from users for update'),
        waiting: USER_LOCK,
        calls: [() => accept(noor, id), () => decline(noor, id)],
      });
      const joined = (await membershipsOf(noor, nasaq)).length === 1;
      expect(codes(results)).toEqual([
        '200',
        joined ? 'ALREADY_MEMBER' : 'INVITATION_ALREADY_ANSWERED',
      ]);
      expect((await invitationRow(id)).status).toBe(joined ? 'accepted' : 'declined');
      const answers = [
        ...(await activityOf('invitation_accepted')),
        ...(await activityOf('invitation_declined')),
      ];
      expect(answers).toHaveLength(1);
    });
  });

  it('accepting, and a second invitation to the same email: one membership and no more', async () => {
    await inWorld(async ({ invited, invite, signedUp, sara, nasaq }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from companies for no key update'),
        waiting: COMPANY_LOCK,
        calls: [() => accept(noor, id), () => invite(sara, { email: NOOR })],
      });
      expect(['ALREADY_MEMBER', 'INVITATION_PENDING']).toContain(codes(results)[1]);
      expect(codes(results)[0]).toBe('200');
      expect(await membershipsOf(noor, nasaq)).toHaveLength(1);
      expect(await database.db.select().from(invitations)).toHaveLength(1);
    });
  });

  it.each([
    ['the company', 'select 1 from companies for no key update', COMPANY_LOCK],
    // Whoever forgets the lock of the company must still not be overtaken.
    ['only the invitation', 'select 1', INVITATION_LOCK],
  ])('cancelled a moment before, holding %s', async (_name, lock, waiting) => {
    await inWorld(async ({ invited, signedUp, nasaq }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: async (client) => {
          await client.query(lock);
          await client.query("update invitations set status = 'cancelled'");
        },
        waiting,
        calls: [() => accept(noor, id)],
        keep: true,
      });
      expect(codes(results)).toEqual(['INVITATION_CANCELLED']);
      await expectNotJoined(noor, nasaq);
    });
  });

  it('renewed with another team a moment before: joins the new team', async () => {
    await inWorld(async ({ invited, signedUp, addTeam }) => {
      const { id } = await invited({ teamId: await addTeam() });
      const newTeam = await addTeam();
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: async (client) => {
          await client.query('select 1 from companies for no key update');
          await client.query('update invitations set team_id = $1', [newTeam]);
        },
        waiting: COMPANY_LOCK,
        calls: [() => accept(noor, id)],
        keep: true,
      });
      expect(codes(results)).toEqual(['200']);
      expect(await database.db.select().from(teamMembers)).toMatchObject([{ teamId: newTeam }]);
    });
  });

  it('the team is archived a moment before: joins without it', async () => {
    await inWorld(async ({ invited, signedUp, addTeam, nasaq }) => {
      const { id } = await invited({ teamId: await addTeam() });
      const noor = await signedUp('Noor');
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('update teams set archived_at = now()'),
        waiting: TEAM_LOCK,
        calls: [() => accept(noor, id)],
        keep: true,
      });
      expect(codes(results)).toEqual(['200']);
      expect(await membershipsOf(noor, nasaq)).toHaveLength(1);
      expect(await database.db.select().from(teamMembers)).toEqual([]);
    });
  });

  it('expires while it waits: the time after the locks counts', async () => {
    await inWorld(async ({ invited, signedUp, advance, nasaq }) => {
      const { id } = await invited();
      const noor = await signedUp('Noor');
      advance(7 * DAY_MS - 1);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from invitations for update'),
        waiting: INVITATION_LOCK,
        calls: [() => accept(noor, id)],
        whileWaiting: () => {
          advance(1);
        },
      });
      expect(codes(results)).toEqual(['INVITATION_EXPIRED']);
      await expectNotJoined(noor, nasaq);
    });
  });
});
