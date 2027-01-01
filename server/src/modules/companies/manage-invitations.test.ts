import { randomUUID } from 'node:crypto';
import {
  invitationResponseSchema,
  sentInvitationsResponseSchema,
  type CreateInvitationRequest,
} from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  emails,
  invitations,
  memberships,
  permissionGrants,
  teamMembers,
  teams,
  users,
  type TenantId,
} from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import { hashToken } from '../accounts/token-crypto.ts';
import { errorCodeOf, expectIsolated, type Person } from './company-test-world.ts';
import type { InvitationLimits } from './invitation-limits.ts';
import {
  inInviteWorld,
  INVITATIONS,
  NEW,
  tokenIn,
  type InviteWorld,
} from './invitation-test-world.ts';

const RECEIVED = '/api/received-invitations';
const DAY_MS = 24 * 60 * 60_000;
const START = '2030-01-01T00:00:00.000Z';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type Invited = { id: string; token: string };

type ManageWorld = InviteWorld & {
  /** Sends an invitation that has to work. */
  invited: (
    person: Person,
    input?: Partial<CreateInvitationRequest>,
    company?: TenantId,
  ) => Promise<Invited>;
  list: (person: Person, company?: TenantId) => Promise<Response>;
  /** The emails in the list, in its order. */
  listed: (person: Person, company?: TenantId) => Promise<string[]>;
  cancel: (person: Person, id: string, company?: TenantId) => Promise<Response>;
  resend: (person: Person, id: string, company?: TenantId) => Promise<Response>;
  /** As a visitor who has the link. */
  open: (token: string) => Promise<Response>;
};

const inWorld = (
  run: (world: ManageWorld) => Promise<void>,
  limits?: Partial<InvitationLimits>,
): Promise<void> =>
  inInviteWorld(
    database,
    async (world) => {
      const { app, sent, nasaq, invite } = world;
      const list: ManageWorld['list'] = (person, company = nasaq) =>
        person.send('get', INVITATIONS, { company });
      await run({
        ...world,
        invited: async (person, input, company) => {
          const res = await invite(person, input, company);
          expect(res.status, res.text).toBe(201);
          return { id: (res.body as { id: string }).id, token: tokenIn(sent.at(-1)) };
        },
        list,
        listed: async (person, company) =>
          sentInvitationsResponseSchema
            .parse((await list(person, company)).body)
            .invitations.map(({ email }) => email),
        cancel: (person, id, company = nasaq) =>
          person.send('post', `${INVITATIONS}/${id}/cancel`, { company }),
        resend: (person, id, company = nasaq) =>
          person.send('post', `${INVITATIONS}/${id}/resend`, { company }),
        open: async (token) => request(app).post(`${RECEIVED}/open`).send({ token }),
      });
    },
    limits,
  );

const invitationRow = async (id: string) => {
  const [row] = await database.db.select().from(invitations).where(eq(invitations.id, id));
  if (row === undefined) throw new Error('the invitation is gone');
  return row;
};
const activityOf = (action: string) =>
  database.db.select().from(activityLog).where(eq(activityLog.action, action));
const setStatus = (id: string, status: 'accepted' | 'declined' | 'cancelled') =>
  database.db.update(invitations).set({ status }).where(eq(invitations.id, id));
const accept = (person: Person, id: string) => person.send('post', `${RECEIVED}/${id}/accept`);
const answerOf = (res: Response) => [res.status, errorCodeOf(res)];

/** Runs the request, which must be refused, and proves that it left nothing behind. */
async function expectRefused(
  { sent }: { sent: unknown[] },
  id: string,
  call: () => Promise<Response>,
  answer: [status: number, code: string],
): Promise<void> {
  const state = async () => ({
    invitation: await invitationRow(id),
    activity: await database.db.select().from(activityLog).orderBy(activityLog.id),
    emails: sent.length,
  });
  const before = await state();
  expect(answerOf(await call())).toEqual(answer);
  expect(await state()).toEqual(before);
}

describe('GET /api/invitations', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      await world.invited(world.sara);
      const route = { method: 'get', path: INVITATIONS, allowed: world.sara } as const;
      await expectIsolated(database, world, { ...route, ofRow: false });
    });
  });

  it('shows each company only its own', async () => {
    await inWorld(async ({ sara, lina, nasaq, other, invited, listed, addMembership }) => {
      // Sara is a CEO of both, so only the company in the header decides.
      await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
      await invited(sara, { email: 'a@example.com' }, nasaq);
      await invited(lina, { email: 'b@example.com' }, other);
      expect(await listed(sara, nasaq)).toEqual(['a@example.com']);
      expect(await listed(sara, other)).toEqual(['b@example.com']);
    });
  });

  it('says everything about each status, those without an answer first', async () => {
    await inWorld(async (world) => {
      const { sara, invited, list, cancel, signedUp, addTeam, advance } = world;
      const at = (days: number) => new Date(Date.parse(START) + days * DAY_MS).toISOString();
      const teamId = await addTeam();
      const [team] = await database.db.select().from(teams).where(eq(teams.id, teamId));
      const accepted = await invited(sara, { email: 'accepted@example.com', teamId });
      const declined = await invited(sara, { email: 'declined@example.com' });
      const cancelled = await invited(sara, { email: 'cancelled@example.com' });
      const expired = await invited(sara, { email: 'expired@example.com' });

      advance(DAY_MS);
      expect((await accept(await signedUp('Accepted'), accepted.id)).status).toBe(200);
      advance(DAY_MS);
      const decliner = await signedUp('Declined');
      const declining = `${RECEIVED}/${declined.id}/decline`;
      expect((await decliner.send('post', declining)).status).toBe(200);
      advance(DAY_MS);
      expect((await cancel(sara, cancelled.id)).status).toBe(200);
      const pending = await invited(sara, { email: 'pending@example.com', role: 'ceo' });
      // Exactly 7 days after the first ones.
      advance(4 * DAY_MS);

      const row = { role: 'employee', teamName: null, inviterName: 'Sara', expiresAt: at(7) };
      const res = await list(sara);
      expect(sentInvitationsResponseSchema.parse(res.body)).toEqual(res.body);
      expect(res.body).toEqual({
        invitations: [
          {
            ...row,
            id: pending.id,
            email: 'pending@example.com',
            role: 'ceo',
            status: 'pending',
            expiresAt: at(10),
            endedAt: null,
          },
          {
            ...row,
            id: expired.id,
            email: 'expired@example.com',
            status: 'expired',
            endedAt: null,
          },
          {
            ...row,
            id: cancelled.id,
            email: 'cancelled@example.com',
            status: 'cancelled',
            endedAt: at(3),
          },
          {
            ...row,
            id: declined.id,
            email: 'declined@example.com',
            status: 'declined',
            endedAt: at(2),
          },
          {
            ...row,
            id: accepted.id,
            email: 'accepted@example.com',
            teamName: team?.name,
            status: 'accepted',
            endedAt: at(1),
          },
        ],
      });
      for (const { token } of [pending, expired, cancelled]) {
        expect(res.text).not.toContain(token);
        expect(res.text).not.toContain(hashToken(token));
      }
    });
  });

  it('a CEO sees all, another inviter their own, and nobody else any (D159)', async () => {
    await inWorld(async ({ sara, omar, invited, list, listed, grantTo }) => {
      await invited(sara, { email: 'a@example.com' });
      expect(answerOf(await list(omar))).toEqual([403, 'FORBIDDEN']);
      await grantTo(omar);
      expect(await listed(omar)).toEqual([]);
      await invited(omar, { email: 'b@example.com' });
      expect(await listed(omar)).toEqual(['b@example.com']);
      expect((await listed(sara)).toSorted()).toEqual(['a@example.com', 'b@example.com']);

      await database.db.update(permissionGrants).set({ revokedAt: new Date() });
      expect(answerOf(await list(omar))).toEqual([403, 'FORBIDDEN']);
      expect(await listed(sara)).toHaveLength(2);
    });
  });

  it('keeps the name of an inviter who left, and of a team that was archived', async () => {
    await inWorld(async ({ sara, omar, invited, list, grantTo, addTeam, membershipOf }) => {
      await grantTo(omar);
      await invited(omar, { teamId: await addTeam({ scrumMaster: omar }) });
      await database.db.update(teams).set({ archivedAt: new Date(), name: 'Old team' });
      const omars = eq(memberships.id, await membershipOf(omar));
      await database.db.update(memberships).set({ endedAt: new Date() }).where(omars);
      expect((await list(sara)).body).toMatchObject({
        invitations: [{ inviterName: 'Omar', teamName: 'Old team', status: 'pending' }],
      });
    });
  });
});

describe('POST /api/invitations/:id/cancel', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { id } = await world.invited(world.sara);
      const path = `${INVITATIONS}/${id}/cancel`;
      const route = { method: 'post', path, allowed: world.sara } as const;
      await expectIsolated(database, world, { ...route, ofRow: true });
    });
  });

  it('ends the link at once, and saves who did it', async () => {
    await inWorld(async ({ sara, omar, nasaq, sent, advance, ...world }) => {
      const { invited, cancel, open, invite, grantTo, addTeam, membershipOf, signedUp } = world;
      await grantTo(omar);
      const teamId = await addTeam({ scrumMaster: omar });
      const { id, token } = await invited(omar, { teamId });
      const noor = await signedUp('New');
      const before = await invitationRow(id);
      const emailsBefore = sent.length;
      advance(1_000);

      const res = await cancel(sara, id);
      expect([res.status, res.body]).toEqual([200, {}]);

      const now = new Date(Date.parse(START) + 1_000);
      expect(await invitationRow(id)).toEqual({ ...before, status: 'cancelled', respondedAt: now });
      expect(await activityOf('invitation_cancelled')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: await membershipOf(sara),
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email: NEW, role: 'employee' },
          createdAt: now,
        },
      ]);
      expect(errorCodeOf(await open(token))).toBe('INVITATION_CANCELLED');
      expect(errorCodeOf(await accept(noor, id))).toBe('INVITATION_CANCELLED');
      expect(sent).toHaveLength(emailsBefore);
      // The email is free for a new invitation.
      expect((await invite(sara)).status).toBe(201);
    });
  });

  it('works for an expired one', async () => {
    await inWorld(async ({ sara, invited, cancel, advance }) => {
      const { id } = await invited(sara);
      advance(8 * DAY_MS);
      expect((await cancel(sara, id)).status).toBe(200);
      expect((await invitationRow(id)).status).toBe('cancelled');
    });
  });

  it('is always allowed for an own one, also with a team that is not theirs any more', async () => {
    await inWorld(async ({ omar, invited, cancel, grantTo, addTeam }) => {
      await grantTo(omar);
      const { id } = await invited(omar, { teamId: await addTeam({ scrumMaster: omar }) });
      await database.db.update(teamMembers).set({ leftAt: new Date() });
      expect((await cancel(omar, id)).status).toBe(200);
    });
  });

  it('does not count in the limits', async () => {
    await inWorld(
      async ({ sara, invited, cancel, invite }) => {
        const { id } = await invited(sara);
        expect((await cancel(sara, id)).status).toBe(200);
        expect((await invite(sara, { email: 'b@example.com' })).status).toBe(201);
      },
      { perPerson: 2, perCompany: 2 },
    );
  });
});

describe('POST /api/invitations/:id/resend', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { id } = await world.invited(world.sara);
      const path = `${INVITATIONS}/${id}/resend`;
      const route = { method: 'post', path, allowed: world.sara } as const;
      await expectIsolated(database, world, { ...route, ofRow: true });
    });
  });

  it('sends a new link for 7 days, ends the old one, and changes nothing else', async () => {
    await inWorld(async ({ sara, omar, nasaq, sent, advance, log, ...world }) => {
      const { invited, resend, open, grantTo, addTeam, membershipOf } = world;
      await grantTo(omar);
      const teamId = await addTeam({ scrumMaster: omar });
      const old = await invited(omar, { teamId, message: 'Hello from Omar' });
      const before = await invitationRow(old.id);
      advance(2 * DAY_MS);

      const res = await resend(sara, old.id);
      expect(res.status, res.text).toBe(200);
      const expiresAt = '2030-01-10T00:00:00.000Z';
      expect(invitationResponseSchema.parse(res.body)).toEqual(res.body);
      expect(res.body).toEqual({ id: old.id, email: NEW, role: 'employee', teamId, expiresAt });

      const email = sent.at(-1);
      const token = tokenIn(email);
      expect(token).not.toBe(old.token);
      expect(await invitationRow(old.id)).toEqual({
        ...before,
        tokenHash: hashToken(token),
        expiresAt: new Date(expiresAt),
      });
      expect(answerOf(await open(old.token))).toEqual([404, 'NOT_FOUND']);
      expect((await open(token)).status).toBe(200);
      // Omar stays the inviter, also when Sara sends it again (D178).
      expect(email).toMatchObject({
        to: NEW,
        fromName: 'Omar via Loopline',
        replyTo: 'omar@example.com',
      });
      expect(email?.text).toContain('Hello from Omar');
      expect(await activityOf('invitation_resent')).toMatchObject([
        {
          tenantId: nasaq,
          actorId: await membershipOf(sara),
          targetType: 'invitation',
          targetId: old.id,
          teamId,
          details: { email: NEW, role: 'employee' },
        },
      ]);
      expect(res.text + log()).not.toContain(token);
    });
  });

  it('an expired one works again', async () => {
    await inWorld(async ({ sara, sent, invited, resend, open, advance }) => {
      const { id, token } = await invited(sara);
      advance(8 * DAY_MS);
      expect(errorCodeOf(await open(token))).toBe('INVITATION_EXPIRED');
      expect((await resend(sara, id)).status).toBe(200);
      expect((await open(tokenIn(sent.at(-1)))).status).toBe(200);
    });
  });

  it('writes to somebody who has an account by now in their own language', async () => {
    await inWorld(async ({ sara, sent, invited, resend, signedUp }) => {
      const { id } = await invited(sara);
      const noor = await signedUp('New');
      await database.db.update(users).set({ locale: 'ar' }).where(eq(users.id, noor.id));
      expect((await resend(sara, id)).status).toBe(200);
      expect(sent.at(-1)?.subject).toBe('دعوة للانضمام إلى Nasaq');
      const rows = await database.db.select().from(emails).where(eq(emails.toEmail, NEW));
      expect(rows.map(({ template }) => template)).toContain('invitation_account');
    });
  });

  it('when the inviter left, the CEO who sends it again becomes the inviter', async () => {
    await inWorld(async ({ sara, omar, sent, invited, resend, grantTo, membershipOf }) => {
      await grantTo(omar);
      const { id } = await invited(omar);
      const omars = eq(memberships.id, await membershipOf(omar));
      await database.db.update(memberships).set({ endedAt: new Date() }).where(omars);
      expect((await resend(sara, id)).status).toBe(200);
      expect((await invitationRow(id)).invitedBy).toBe(await membershipOf(sara));
      expect(sent.at(-1)).toMatchObject({
        fromName: 'Sara via Loopline',
        replyTo: 'sara@example.com',
      });
    });
  });

  it('EMAIL_FAILED: the old link is dead, and sending again works', async () => {
    await inWorld(async ({ sara, sent, invited, resend, open, breakMail }) => {
      const { id, token } = await invited(sara);
      breakMail(true);
      expect(answerOf(await resend(sara, id))).toEqual([503, 'EMAIL_FAILED']);
      expect(answerOf(await open(token))).toEqual([404, 'NOT_FOUND']);
      expect(await activityOf('invitation_resent')).toHaveLength(1);
      breakMail(false);
      expect((await resend(sara, id)).status).toBe(200);
      expect((await open(tokenIn(sent.at(-1)))).status).toBe(200);
    });
  });

  it('sends only after everything is saved', async () => {
    await inWorld(async ({ sara, invited, resend, beforeSend }) => {
      const { id } = await invited(sara);
      let logged = 0;
      beforeSend(async () => {
        // Another connection: it sees only what was committed, and must not find a lock.
        await database.db.select().from(invitations).for('update', { noWait: true });
        logged = (await activityOf('invitation_resent')).length;
      });
      expect((await resend(sara, id)).status).toBe(200);
      expect(logged).toBe(1);
    });
  });
});

describe.each(['cancel', 'resend'] as const)('%s: who may, and when', (action) => {
  it('an employee: only with the permission, and only their own', async () => {
    await inWorld(async (world) => {
      const { sara, omar, invited, grantTo } = world;
      const saras = await invited(sara, { email: 'a@example.com' });
      const refused = (id: string) =>
        expectRefused(world, id, () => world[action](omar, id), [403, 'FORBIDDEN']);
      await refused(saras.id);
      await grantTo(omar);
      await refused(saras.id);
      const own = await invited(omar);
      await database.db.update(permissionGrants).set({ revokedAt: new Date() });
      await refused(own.id);
      await grantTo(omar);
      expect((await world[action](omar, own.id)).status).toBe(200);
    });
  });

  it('somebody who left and came back does not manage their old ones', async () => {
    await inWorld(async (world) => {
      const { zain, nasaq, invited, listed, addMembership, membershipOf } = world;
      const former = await membershipOf(zain);
      const { id } = await invited(world.sara);
      await database.db.update(invitations).set({ invitedBy: former });
      const again = await addMembership({ tenantId: nasaq, userId: zain.id, role: 'employee' });
      await database.db.insert(permissionGrants).values({
        tenantId: nasaq,
        membershipId: again,
        permission: 'invite_members',
        grantedBy: again,
      });
      expect(await listed(zain)).toEqual([]);
      await expectRefused(world, id, () => world[action](zain, id), [403, 'FORBIDDEN']);
    });
  });

  it('NOT_FOUND for no invitation, also for somebody who may not invite', async () => {
    await inWorld(async (world) => {
      for (const person of [world.sara, world.omar]) {
        for (const id of [randomUUID(), 'not-an-id']) {
          expect(answerOf(await world[action](person, id))).toEqual([404, 'NOT_FOUND']);
        }
      }
    });
  });

  it.each(['accepted', 'declined', 'cancelled'] as const)(
    'STALE_STATE when it is %s',
    async (status) => {
      await inWorld(async (world) => {
        const { sara, invited } = world;
        const { id } = await invited(sara);
        await setStatus(id, status);
        await expectRefused(world, id, () => world[action](sara, id), [409, 'STALE_STATE']);
      });
    },
  );

  it('saves nothing when the log cannot be written', async () => {
    await inWorld(async (world) => {
      const { sara, invited, open } = world;
      const { id, token } = await invited(sara);
      await database.pool.query(
        'alter table activity_log add constraint test_refuse check (false) not valid',
      );
      try {
        await expectRefused(world, id, () => world[action](sara, id), [500, 'INTERNAL']);
      } finally {
        await database.pool.query('alter table activity_log drop constraint test_refuse');
      }
      expect((await open(token)).status).toBe(200);
    });
  });
});

describe('sending again what one could not send today (D179)', () => {
  it('the role ceo, by somebody who is no CEO any more', async () => {
    await inWorld(async (world) => {
      const { sara, invited, resend, cancel, grantTo, membershipOf } = world;
      const { id } = await invited(sara, { role: 'ceo' });
      const saras = eq(memberships.id, await membershipOf(sara));
      await database.db.update(memberships).set({ role: 'employee' }).where(saras);
      await grantTo(sara);
      await expectRefused(world, id, () => resend(sara, id), [403, 'FORBIDDEN']);
      expect((await cancel(sara, id)).status).toBe(200);
    });
  });

  it('a team, by somebody who is not its Scrum Master any more', async () => {
    await inWorld(async (world) => {
      const { sara, omar, invited, resend, grantTo, addTeam } = world;
      await grantTo(omar);
      const { id } = await invited(omar, { teamId: await addTeam({ scrumMaster: omar }) });
      await database.db.update(teamMembers).set({ leftAt: new Date() });
      await expectRefused(world, id, () => resend(omar, id), [403, 'FORBIDDEN']);
      expect((await resend(sara, id)).status).toBe(200);
    });
  });

  it('an archived team does not stop it', async () => {
    await inWorld(async ({ sara, omar, invited, resend, grantTo, addTeam }) => {
      await grantTo(omar);
      const { id } = await invited(omar, { teamId: await addTeam({ scrumMaster: omar }) });
      await database.db.update(teams).set({ archivedAt: new Date() });
      expect((await resend(omar, id)).status).toBe(200);
      expect((await resend(sara, id)).status).toBe(200);
    });
  });
});

describe('the limits count sending again (D167)', () => {
  it.each([
    ['person', { perPerson: 2 }],
    ['company', { perCompany: 2 }],
    ['address', { perAddress: 2 }],
  ] as const)('per %s: then nothing changes, and the old link works', async (_name, limits) => {
    await inWorld(async (world) => {
      const { sara, sent, invited, resend, open, advance } = world;
      const { id } = await invited(sara);
      expect((await resend(sara, id)).status).toBe(200);
      const token = tokenIn(sent.at(-1));
      await expectRefused(world, id, () => resend(sara, id), [429, 'TOO_MANY_ATTEMPTS']);
      expect((await open(token)).status).toBe(200);
      advance(DAY_MS);
      expect((await resend(sara, id)).status).toBe(200);
    }, limits);
  });

  it('for the person who sends it again, and not for the one who invited', async () => {
    await inWorld(
      async ({ sara, omar, invited, invite, resend, grantTo }) => {
        await grantTo(omar);
        const { id } = await invited(omar);
        expect((await resend(sara, id)).status).toBe(200);
        expect((await resend(sara, id)).status).toBe(200);
        expect(answerOf(await resend(sara, id))).toEqual([429, 'TOO_MANY_ATTEMPTS']);
        expect((await invite(omar, { email: 'b@example.com' })).status).toBe(201);
      },
      { perPerson: 2 },
    );
  });
});

describe('requests at the same time', () => {
  const codes = (results: PromiseSettledResult<Response>[]) =>
    results.map((one) => {
      if (one.status === 'rejected') return String(one.reason);
      const code = errorCodeOf(one.value);
      return typeof code === 'string' ? code : String(one.value.status);
    });
  const COMPANY_LOCK = '%from "companies"%for no key update%';
  const HOLD_COMPANIES = 'select 1 from companies for no key update';

  describe.each([
    ['the company', HOLD_COMPANIES, COMPANY_LOCK],
    // Whoever forgets the lock of the company must still not be overtaken.
    ['only the invitation', 'select 1', '%from "invitations"%for update%'],
  ])('changed a moment before, holding %s', (_name, lock, waiting) => {
    it.each([
      ['cancel', 'accepted'],
      ['cancel', 'declined'],
      ['resend', 'accepted'],
      ['resend', 'cancelled'],
    ] as const)('%s after it was %s: STALE_STATE, and no email', async (action, status) => {
      await inWorld(async (world) => {
        const { sara, sent, invited } = world;
        const { id } = await invited(sara);
        const before = await invitationRow(id);
        const emailsBefore = sent.length;
        const results = await meetAtLock(database.pool, {
          hold: async (client) => {
            await client.query(lock);
            await client.query('update invitations set status = $1', [status]);
          },
          waiting,
          calls: [() => world[action](sara, id)],
          keep: true,
        });
        expect(codes(results)).toEqual(['STALE_STATE']);
        expect(await invitationRow(id)).toEqual({ ...before, status });
        expect(sent).toHaveLength(emailsBefore);
        expect(await activityOf('invitation_resent')).toEqual([]);
        expect(await activityOf('invitation_cancelled')).toEqual([]);
      });
    });
  });

  it.each([
    [
      'the permission is revoked',
      'update permission_grants set revoked_at = now()',
      '%from "permission_grants"%for update%',
      ['cancel', 'resend'],
      'FORBIDDEN',
    ],
    [
      'the membership ends',
      'update memberships set ended_at = now()',
      '%from "memberships"%for update%',
      ['cancel', 'resend'],
      'NOT_A_MEMBER',
    ],
    [
      'the Scrum Master changes',
      'update team_members set left_at = now()',
      '%from "team_members"%for update%',
      ['resend'],
      'FORBIDDEN',
    ],
  ] as const)('%s a moment before', async (_name, change, waiting, actions, code) => {
    for (const action of actions) {
      await inWorld(async (world) => {
        const { omar, invited, grantTo, addTeam } = world;
        await grantTo(omar);
        const { id } = await invited(omar, { teamId: await addTeam({ scrumMaster: omar }) });
        const before = await invitationRow(id);
        const results = await meetAtLock(database.pool, {
          hold: (client) => client.query(change),
          waiting,
          calls: [() => world[action](omar, id)],
          keep: true,
        });
        expect(codes(results), action).toEqual([code]);
        expect(await invitationRow(id)).toEqual(before);
      });
    }
  });

  it('after sending again, an open page still accepts, and cancelling ends the new link', async () => {
    await inWorld(async ({ sara, nasaq, sent, invited, resend, cancel, open, signedUp }) => {
      const first = await invited(sara);
      const noor = await signedUp('New');
      expect((await resend(sara, first.id)).status).toBe(200);
      expect((await accept(noor, first.id)).status).toBe(200);
      const joined = and(eq(memberships.userId, noor.id), eq(memberships.tenantId, nasaq));
      expect(await database.db.select().from(memberships).where(joined)).toHaveLength(1);

      const second = await invited(sara, { email: 'b@example.com' });
      expect((await resend(sara, second.id)).status).toBe(200);
      const token = tokenIn(sent.at(-1));
      expect((await cancel(sara, second.id)).status).toBe(200);
      expect(errorCodeOf(await open(token))).toBe('INVITATION_CANCELLED');
    });
  });

  it('accept, cancel and resend all together: one end, whatever the order', async () => {
    await inWorld(async ({ sara, nasaq, invited, cancel, resend, signedUp }) => {
      const { id } = await invited(sara);
      const noor = await signedUp('New');
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(HOLD_COMPANIES),
        waiting: COMPANY_LOCK,
        // Sara's two requests are of one person, and resending locks the person first.
        calls: [() => accept(noor, id), () => cancel(sara, id), () => resend(sara, id)],
      });
      const [accepted, cancelled, resent] = codes(results);
      const { status } = await invitationRow(id);
      const joined = and(eq(memberships.userId, noor.id), eq(memberships.tenantId, nasaq));
      const members = await database.db.select().from(memberships).where(joined);
      if (status === 'accepted') {
        expect([accepted, cancelled, members.length]).toEqual(['200', 'STALE_STATE', 1]);
      } else {
        expect(status).toBe('cancelled');
        expect([accepted, cancelled, members.length]).toEqual(['INVITATION_CANCELLED', '200', 0]);
      }
      expect(['200', 'STALE_STATE']).toContain(resent);
      const logged = await activityOf('invitation_resent');
      expect(logged).toHaveLength(resent === '200' ? 1 : 0);
    });
  });

  it('cancelling twice: one log row', async () => {
    await inWorld(async ({ sara, invited, cancel }) => {
      const { id } = await invited(sara);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(HOLD_COMPANIES),
        waiting: COMPANY_LOCK,
        calls: [() => cancel(sara, id), () => cancel(sara, id)],
      });
      expect(codes(results).toSorted()).toEqual(['200', 'STALE_STATE']);
      expect(await activityOf('invitation_cancelled')).toHaveLength(1);
    });
  });

  it.each([
    ['company', { perCompany: 3 }],
    ['person', { perPerson: 1 }],
    ['address', { perAddress: 3 }],
  ] as const)('the last place of the %s', async (kind, limits) => {
    await inWorld(async ({ sara, omar, lina, nasaq, other, ...world }) => {
      const { invited, resend, grantTo, addMembership } = world;
      await grantTo(omar);
      await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
      // Two invitations are sent, so one place is left. For the person: they sent none yet.
      const byOmar = await invited(omar, { email: 'a@example.com' });
      const setup = {
        company: async () => {
          const own = await invited(sara, { email: 'b@example.com' });
          return [() => resend(omar, byOmar.id), () => resend(sara, own.id)];
        },
        person: async () => {
          const byLina = await invited(lina, { email: 'b@example.com' }, other);
          return [() => resend(sara, byOmar.id), () => resend(sara, byLina.id, other)];
        },
        address: async () => {
          const byLina = await invited(lina, { email: 'A@example.com' }, other);
          return [() => resend(sara, byOmar.id, nasaq), () => resend(lina, byLina.id, other)];
        },
      };
      const locks = {
        company: [HOLD_COMPANIES, COMPANY_LOCK],
        person: ['select 1 from users for update', '%from "users"%for update%'],
        address: [
          "select pg_advisory_xact_lock(hashtextextended('a@example.com', 0))",
          '%pg_advisory_xact_lock(hashtextextended%',
        ],
      } as const;
      const [hold, waiting] = locks[kind];
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(hold),
        waiting,
        calls: await setup[kind](),
      });
      expect(codes(results).toSorted()).toEqual(['200', 'TOO_MANY_ATTEMPTS']);
    }, limits);
  });

  it('the 7 days start after the locks', async () => {
    await inWorld(async ({ sara, invited, resend, advance }) => {
      const { id } = await invited(sara);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query('select 1 from invitations for update'),
        waiting: '%from "invitations"%for update%',
        calls: [() => resend(sara, id)],
        whileWaiting: () => {
          advance(DAY_MS);
        },
      });
      expect(codes(results)).toEqual(['200']);
      expect((await invitationRow(id)).expiresAt).toEqual(new Date('2030-01-09T00:00:00.000Z'));
    });
  });
});
