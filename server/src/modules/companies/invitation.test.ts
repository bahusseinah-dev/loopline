import { randomUUID } from 'node:crypto';
import { invitationResponseSchema, type CreateInvitationRequest } from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import {
  activityLog,
  companies,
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
import { APP_URL } from '../accounts/auth-test-world.ts';
import { hashToken } from '../accounts/token-crypto.ts';
import {
  errorCodeOf,
  expectIsolated,
  inTwoCompanies,
  type CompanyWorld,
  type Person,
} from './company-test-world.ts';
import { INVITATION_LIMITS, type InvitationLimits } from './invitation-limits.ts';

const INVITATIONS = '/api/invitations';
const NEW = 'new@example.com';
const DAY_MS = 24 * 60 * 60_000;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

type InviteWorld = CompanyWorld & {
  invite: (
    person: Person,
    input?: Partial<CreateInvitationRequest>,
    company?: string,
  ) => Promise<Response>;
  membershipOf: (person: Person, tenantId?: TenantId) => Promise<string>;
  /** Gives the permission to invite. */
  grantTo: (person: Person, changes?: { tenantId?: TenantId; revoked?: boolean }) => Promise<void>;
  addTeam: (options?: {
    tenantId?: TenantId;
    archived?: boolean;
    scrumMaster?: Person;
    developer?: Person;
  }) => Promise<string>;
  addCompanies: (count: number, ceo: Person) => Promise<TenantId[]>;
};

async function inWorld(
  run: (world: InviteWorld) => Promise<void>,
  invitationLimits: Partial<InvitationLimits> = {},
): Promise<void> {
  const { db } = database;
  await inTwoCompanies(
    database,
    async (world) => {
      const { nasaq } = world;
      const membershipOf: InviteWorld['membershipOf'] = async (person, tenantId = nasaq) => {
        const [row] = await db
          .select({ id: memberships.id })
          .from(memberships)
          .where(and(eq(memberships.userId, person.id), eq(memberships.tenantId, tenantId)));
        if (row === undefined) throw new Error('no membership was found');
        return row.id;
      };
      await run({
        ...world,
        membershipOf,
        invite: (person, input = {}, company = nasaq) =>
          person.send('post', INVITATIONS, {
            company,
            body: { email: NEW, role: 'employee', ...input },
          }),
        grantTo: async (person, { tenantId = nasaq, revoked = false } = {}) => {
          const membershipId = await membershipOf(person, tenantId);
          await db.insert(permissionGrants).values({
            tenantId,
            membershipId,
            permission: 'invite_members',
            grantedBy: membershipId,
            revokedAt: revoked ? new Date() : null,
          });
        },
        addTeam: async ({ tenantId = nasaq, archived, scrumMaster, developer } = {}) => {
          const [team] = await db
            .insert(teams)
            .values({ tenantId, name: randomUUID(), archivedAt: archived ? new Date() : null })
            .returning();
          if (team === undefined) throw new Error('no team was returned');
          const people = [
            [scrumMaster, 'scrum_master'],
            [developer, 'developer'],
          ] as const;
          for (const [person, role] of people) {
            if (person === undefined) continue;
            const membershipId = await membershipOf(person, tenantId);
            await db.insert(teamMembers).values({ tenantId, teamId: team.id, membershipId, role });
          }
          return team.id;
        },
        addCompanies: async (count, ceo) => {
          const rows = await db
            .insert(companies)
            .values(Array.from({ length: count }, (_, n) => ({ name: `Company ${String(n)}` })))
            .returning({ id: companies.id });
          await db
            .insert(memberships)
            .values(rows.map(({ id }) => ({ tenantId: id, userId: ceo.id, role: 'ceo' as const })));
          return rows.map(({ id }) => id);
        },
      });
    },
    { invitationLimits },
  );
}

const allInvitations = () => database.db.select().from(invitations).orderBy(invitations.id);
const allActivity = () => database.db.select().from(activityLog).orderBy(activityLog.id);

/** What a refusal must leave behind: nothing. */
async function expectNothingSaved(sent: { to: string }[]): Promise<void> {
  expect(await allInvitations()).toEqual([]);
  expect(await allActivity()).toEqual([]);
  expect(sent.filter(({ to }) => to === NEW)).toEqual([]);
}

function tokenIn(message: { text: string } | undefined): string {
  const token = /\/invitations#([\w-]{43})$/m.exec(message?.text ?? '')?.[1];
  if (token === undefined) throw new Error('there is no link in the email');
  return token;
}

describe('POST /api/invitations', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const body = { email: NEW, role: 'employee' };
      const route = { method: 'post', path: INVITATIONS, allowed: world.sara } as const;
      await expectIsolated(database, world, { ...route, body, ofRow: false });
    });
  });

  it('is isolated for a team of the company', async () => {
    await inWorld(async (world) => {
      const body = { email: NEW, role: 'employee', teamId: await world.addTeam() };
      const route = { method: 'post', path: INVITATIONS, allowed: world.sara } as const;
      await expectIsolated(database, world, { ...route, body, ofRow: true });
    });
  });

  it('saves the invitation, its log and its email, and only the hash of the token', async () => {
    await inWorld(async (world) => {
      const { sara, nasaq, sent, invite, membershipOf, addTeam, log } = world;
      const teamId = await addTeam();
      const saraId = await membershipOf(sara);

      const res = await invite(sara, { role: 'ceo', teamId, message: ' One\r\nTwo ' });

      expect(res.status, res.text).toBe(201);
      expect(invitationResponseSchema.parse(res.body)).toEqual(res.body);
      const expiresAt = '2030-01-08T00:00:00.000Z';
      const { id } = res.body as { id: string };
      expect(res.body).toEqual({ id, email: NEW, role: 'ceo', teamId, expiresAt });

      const token = tokenIn(sent.at(-1));
      expect(await allInvitations()).toEqual([
        {
          id,
          tenantId: nasaq,
          email: NEW,
          role: 'ceo',
          teamId,
          message: 'One\nTwo',
          tokenHash: hashToken(token),
          status: 'pending',
          invitedBy: saraId,
          expiresAt: new Date(expiresAt),
          respondedAt: null,
          createdAt: new Date('2030-01-01T00:00:00.000Z'),
        },
      ]);
      expect(await allActivity()).toMatchObject([
        {
          tenantId: nasaq,
          actorId: saraId,
          action: 'invitation_sent',
          targetType: 'invitation',
          targetId: id,
          teamId,
          details: { email: NEW, role: 'ceo' },
        },
      ]);
      const rows = await database.db.select().from(emails).where(eq(emails.toEmail, NEW));
      expect(rows).toMatchObject([{ template: 'invitation_new', status: 'sent' }]);
      // Only the email has it.
      expect(res.text + log() + JSON.stringify([await allActivity(), rows])).not.toContain(token);
    });
  });

  it('writes to somebody without an account in the language of the inviter', async () => {
    await inWorld(async ({ sara, sent, invite }) => {
      await database.db.update(users).set({ locale: 'ar' }).where(eq(users.id, sara.id));
      expect((await invite(sara, { message: 'Hello' })).status).toBe(201);
      const email = sent.at(-1);
      expect(email).toMatchObject({
        to: NEW,
        subject: 'دعوة للانضمام إلى Nasaq',
        fromName: 'Sara عبر Loopline',
        replyTo: 'sara@example.com',
      });
      expect(email?.html).toContain('Hello');
      expect(email?.html).toContain('إنشاء حساب وعرض الدعوة');
      expect(email?.html).toContain('invited you to join');
      expect(email?.html).toContain(`href="${APP_URL}/invitations#${tokenIn(email)}"`);
    });
  });

  it('writes to somebody with an account in their own language, and does not tell', async () => {
    await inWorld(async ({ sara, lina, sent, invite }) => {
      await database.db.update(users).set({ locale: 'ar' }).where(eq(users.id, lina.id));
      const res = await invite(sara, { email: 'LINA@example.com' });
      const other = await invite(sara);
      expect(Object.keys(res.body as object)).toEqual(Object.keys(other.body as object));

      const invitation = sent.findLast(({ to }) => to === 'lina@example.com');
      expect(invitation?.html).toContain('عرض الدعوة');
      expect(invitation?.html).not.toContain('invited you to join');
      const rows = await database.db
        .select({ template: emails.template })
        .from(emails)
        .where(
          and(eq(emails.toEmail, 'lina@example.com'), eq(emails.template, 'invitation_account')),
        );
      expect(rows).toHaveLength(1);
    });
  });

  it('sends only after everything is saved', async () => {
    await inWorld(async ({ sara, invite, beforeSend }) => {
      let seen = 0;
      beforeSend(async () => {
        // Another connection: it sees only what was committed, and must not find a lock.
        seen = (await database.db.select().from(invitations).for('update', { noWait: true }))
          .length;
      });
      expect((await invite(sara)).status).toBe(201);
      expect(seen).toBe(1);
    });
  });

  it('EMAIL_FAILED: the invitation stays', async () => {
    await inWorld(async ({ sara, invite, breakMail }) => {
      breakMail(true);
      const res = await invite(sara);
      expect([res.status, errorCodeOf(res)]).toEqual([503, 'EMAIL_FAILED']);
      expect(await allInvitations()).toMatchObject([{ email: NEW, status: 'pending' }]);
      expect(await allActivity()).toHaveLength(1);
      breakMail(false);
      expect(errorCodeOf(await invite(sara))).toBe('INVITATION_PENDING');
    });
  });

  it('saves nothing when the log cannot be written', async () => {
    await inWorld(async ({ sara, invite, sent }) => {
      await database.pool.query(
        'alter table activity_log add constraint test_refuse check (false) not valid',
      );
      try {
        expect((await invite(sara)).status).toBe(500);
      } finally {
        await database.pool.query('alter table activity_log drop constraint test_refuse');
      }
      await expectNothingSaved(sent);
      expect(await database.db.select().from(emails).where(eq(emails.toEmail, NEW))).toEqual([]);
    });
  });
});

describe('who may invite', () => {
  it('an employee: only with an active permission, and before the fields are checked', async () => {
    await inWorld(async ({ omar, other, sent, invite, grantTo, addMembership }) => {
      const refused = async () => {
        expect(errorCodeOf(await invite(omar))).toBe('FORBIDDEN');
        expect(errorCodeOf(await invite(omar, { email: 'not an email' }))).toBe('FORBIDDEN');
      };
      await refused();
      await grantTo(omar, { revoked: true });
      await refused();
      // The permission in another company says nothing about this one.
      await addMembership({ tenantId: other, userId: omar.id, role: 'employee' });
      await grantTo(omar, { tenantId: other });
      await refused();
      await expectNothingSaved(sent);

      await grantTo(omar);
      expect((await invite(omar)).status).toBe(201);
    });
  });

  it('only a ceo gives the role ceo (D40)', async () => {
    await inWorld(async ({ sara, omar, sent, invite, grantTo }) => {
      await grantTo(omar);
      expect(errorCodeOf(await invite(omar, { role: 'ceo' }))).toBe('FORBIDDEN');
      await expectNothingSaved(sent);
      expect((await invite(sara, { role: 'ceo' })).status).toBe(201);
    });
  });

  it('an employee chooses only a team where they are the Scrum Master (D158)', async () => {
    await inWorld(async ({ sara, omar, sent, invite, grantTo, addTeam }) => {
      const own = await addTeam({ scrumMaster: omar });
      const another = await addTeam({ scrumMaster: sara, developer: omar });
      const archived = await addTeam({ archived: true });
      // Being the Scrum Master is not a permission to invite.
      expect(errorCodeOf(await invite(omar, { teamId: own }))).toBe('FORBIDDEN');
      await grantTo(omar);
      for (const teamId of [another, archived]) {
        expect(errorCodeOf(await invite(omar, { teamId }))).toBe('FORBIDDEN');
      }
      await expectNothingSaved(sent);
      expect((await invite(omar, { teamId: own })).status).toBe(201);
    });
  });

  it('a former Scrum Master does not', async () => {
    await inWorld(async ({ omar, invite, grantTo, addTeam }) => {
      await grantTo(omar);
      const teamId = await addTeam({ scrumMaster: omar });
      await database.db.update(teamMembers).set({ leftAt: new Date() });
      expect(errorCodeOf(await invite(omar, { teamId }))).toBe('FORBIDDEN');
    });
  });

  it('a ceo chooses any active team of the company', async () => {
    await inWorld(async ({ sara, omar, other, sent, invite, addTeam }) => {
      const ofOther = await addTeam({ tenantId: other });
      for (const teamId of [ofOther, randomUUID()]) {
        expect(errorCodeOf(await invite(sara, { teamId }))).toBe('NOT_FOUND');
      }
      const res = await invite(sara, { teamId: await addTeam({ archived: true }) });
      expect(res.body).toMatchObject({
        error: { code: 'VALIDATION', fields: [{ path: 'teamId', rule: 'archived' }] },
      });
      await expectNothingSaved(sent);
      const teamId = await addTeam({ scrumMaster: omar });
      expect((await invite(sara, { teamId })).status).toBe(201);
    });
  });

  // The route asked before the transaction. These changed in between.
  it('what changed since the request began counts', async () => {
    await inWorld(async ({ sara, nasaq, sent, membershipOf, invitations: service }) => {
      const id = await membershipOf(sara);
      const stale = { id, tenantId: nasaq, role: 'ceo' as const };
      const create = () =>
        service.createInvitation(
          { userId: sara.id, membership: stale },
          { email: NEW, role: 'employee' },
        );
      const saras = eq(memberships.id, id);
      await database.db.update(memberships).set({ role: 'employee' }).where(saras);
      await expect(create()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await database.db.update(memberships).set({ endedAt: new Date() }).where(saras);
      await expect(create()).rejects.toMatchObject({ code: 'NOT_A_MEMBER' });
      await expectNothingSaved(sent);
    });
  });
});

describe('the fields', () => {
  it.each([
    [{ email: 'not an email' }, 'email', 'invalid_format'],
    [{ role: 'scrum_master' }, 'role', 'invalid_value'],
    [{ role: undefined }, 'role', 'invalid_value'],
    [{ teamId: 'not an id' }, 'teamId', 'invalid_format'],
    [{ message: 'x'.repeat(1_001) }, 'message', 'too_big'],
    [{ message: 'a\u0000b' }, 'message', 'invalid_format'],
  ])('VALIDATION for %j', async (input, path, rule) => {
    await inWorld(async ({ sara, sent, invite }) => {
      const res = await invite(sara, input as Partial<CreateInvitationRequest>);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: { code: 'VALIDATION', fields: [{ path, rule }] } });
      await expectNothingSaved(sent);
    });
  });

  it('a message of 1,000 characters is fine, and an empty one is none', async () => {
    await inWorld(async ({ sara, invite }) => {
      const message = 'x'.repeat(1_000);
      expect((await invite(sara, { message })).status).toBe(201);
      expect((await invite(sara, { email: 'b@example.com', message: ' \r\n ' })).status).toBe(201);
      expect((await allInvitations()).map((row) => row.message)).toEqual([message, null]);
    });
  });
});

describe('an email that is known already', () => {
  it('ALREADY_MEMBER in any letter case, but not after leaving or in another company', async () => {
    await inWorld(async ({ sara, lina, other, invite }) => {
      const res = await invite(sara, { email: 'OMAR@Example.com' });
      expect([res.status, errorCodeOf(res)]).toEqual([409, 'ALREADY_MEMBER']);
      expect(await allInvitations()).toEqual([]);
      expect((await invite(sara, { email: 'zain@example.com' })).status).toBe(201);
      expect((await invite(lina, { email: 'omar@example.com' }, other)).status).toBe(201);
    });
  });

  it('INVITATION_PENDING in any letter case, until it is answered; other companies are free', async () => {
    await inWorld(async ({ sara, lina, other, invite }) => {
      expect((await invite(sara)).status).toBe(201);
      const again = await invite(sara, { email: NEW.toUpperCase() });
      expect([again.status, errorCodeOf(again)]).toEqual([409, 'INVITATION_PENDING']);
      expect(await allInvitations()).toHaveLength(1);
      expect((await invite(lina, {}, other)).status).toBe(201);

      await database.db.update(invitations).set({ status: 'declined' });
      expect((await invite(sara)).status).toBe(201);
      expect(await allInvitations()).toHaveLength(3);
    });
  });

  it('an expired one is replaced completely, also its role (D166)', async () => {
    await inWorld(async (world) => {
      const { sara, omar, sent, invite, grantTo, addTeam, advance, membershipOf } = world;
      await grantTo(omar);
      await invite(sara, { role: 'ceo', teamId: await addTeam(), message: 'From Sara' });
      const oldToken = tokenIn(sent.at(-1));
      const [old] = await allInvitations();

      advance(7 * DAY_MS - 1);
      expect(errorCodeOf(await invite(omar))).toBe('INVITATION_PENDING');
      advance(1);
      const res = await invite(omar, { email: 'New@example.com' });
      expect(res.status, res.text).toBe(201);

      const token = tokenIn(sent.at(-1));
      expect(token).not.toBe(oldToken);
      expect(await allInvitations()).toEqual([
        {
          ...old,
          email: 'New@example.com',
          role: 'employee',
          teamId: null,
          message: null,
          tokenHash: hashToken(token),
          invitedBy: await membershipOf(omar),
          expiresAt: new Date('2030-01-15T00:00:00.000Z'),
        },
      ]);
      expect((await allActivity()).map((row) => [row.action, row.details])).toEqual([
        ['invitation_sent', { email: NEW, role: 'ceo' }],
        ['invitation_sent', { email: 'New@example.com', role: 'employee', renewed: true }],
      ]);
    });
  });
});

describe('the limits in 24 hours (D167)', () => {
  const email = (n: number) => `person${String(n)}@example.com`;
  const expectLimit = (res: Response, retryAfterSeconds: number) => {
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ error: { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds } });
  };

  it('are the approved ones', () => {
    expect(INVITATION_LIMITS).toEqual({ perPerson: 30, perCompany: 100, perAddress: 5 });
  });

  it('per person, in all their companies; a refused one does not count', async () => {
    await inWorld(
      async ({ sara, omar, other, invite, grantTo, addMembership, advance }) => {
        await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
        await grantTo(omar);
        expect((await invite(sara, { email: email(1) })).status).toBe(201);
        expect(errorCodeOf(await invite(sara, { email: email(1) }))).toBe('INVITATION_PENDING');
        advance(60_000);
        expect((await invite(sara, { email: email(2) }, other)).status).toBe(201);
        expectLimit(await invite(sara, { email: email(3) }), DAY_MS / 1_000 - 60);
        expectLimit(await invite(sara, { email: email(3) }, other), DAY_MS / 1_000 - 60);
        // Somebody else in the same company is not stopped.
        expect((await invite(omar, { email: email(3) })).status).toBe(201);

        advance(DAY_MS - 60_000);
        expect((await invite(sara, { email: email(4) })).status).toBe(201);
        expectLimit(await invite(sara, { email: email(5) }), 60);
      },
      { perPerson: 2 },
    );
  });

  it('per company, whoever invites; another company is not stopped', async () => {
    await inWorld(
      async ({ sara, omar, lina, other, invite, grantTo }) => {
        await grantTo(omar);
        expect((await invite(sara, { email: email(1) })).status).toBe(201);
        expect((await invite(omar, { email: email(2) })).status).toBe(201);
        expectLimit(await invite(sara, { email: email(3) }), DAY_MS / 1_000);
        expect((await invite(lina, { email: email(3) }, other)).status).toBe(201);
      },
      { perCompany: 2 },
    );
  });

  it('per address in any letter case, from all companies; a failed email does not count', async () => {
    await inWorld(
      async ({ sara, lina, invite, addCompanies, breakMail }) => {
        const [first = '', second = '', third = ''] = await addCompanies(3, lina);
        breakMail(true);
        expect(errorCodeOf(await invite(lina, {}, first))).toBe('EMAIL_FAILED');
        breakMail(false);
        expect((await invite(lina, {}, second)).status).toBe(201);
        expect((await invite(lina, { email: NEW.toUpperCase() }, third)).status).toBe(201);
        expectLimit(await invite(sara), DAY_MS / 1_000);
        expect((await invite(sara, { email: email(1) })).status).toBe(201);
      },
      { perAddress: 2 },
    );
  });

  it('a renewed and a resent invitation count, although they reuse their row', async () => {
    await inWorld(
      async ({ sara, nasaq, invite, advance, membershipOf }) => {
        await invite(sara, { email: email(1) });
        advance(7 * DAY_MS);
        expect((await invite(sara, { email: email(1) })).status).toBe(201);
        // As "Resend" will write it.
        await database.db.insert(activityLog).values({
          tenantId: nasaq,
          actorId: await membershipOf(sara),
          action: 'invitation_resent',
          targetType: 'invitation',
          targetId: randomUUID(),
          createdAt: new Date('2030-01-08T00:00:00.000Z'),
        });
        expect(await allInvitations()).toHaveLength(1);
        expectLimit(await invite(sara, { email: email(2) }), DAY_MS / 1_000);
      },
      { perPerson: 2 },
    );
  });

  it('invitations do not use up the codes of the person', async () => {
    await inWorld(
      async ({ app, lina, addCompanies, invite }) => {
        // More than the 10 code emails that one address gets in a day (D141).
        for (const company of await addCompanies(11, lina)) {
          expect((await invite(lina, {}, company)).status).toBe(201);
          expect((await invite(lina, { email: 'sara@example.com' }, company)).status).toBe(201);
        }
        const post = (path: string, body: object) =>
          request(app).post(`/api/auth/${path}`).send(body);
        const password = 'camel under the moon';
        const locale = 'en';

        const signUp = await post('sign-up', { name: 'New', email: NEW, password, locale });
        expect(signUp.status, 'sign-up').toBe(200);
        const signIn = await post('sign-in', { email: 'sara@example.com', password });
        expect(signIn.body, 'new device').toMatchObject({ status: 'code_required' });
        const reset = await post('password-reset', { email: 'sara@example.com', locale });
        expect(reset.status, 'password reset').toBe(200);
      },
      { perPerson: 100, perAddress: 100 },
    );
  });

  it('codes do not use up the invitations of the address', async () => {
    await inWorld(async ({ app, sara, lina, nasaq, other, invite, sent }) => {
      const post = (path: string, body: object) =>
        request(app).post(`/api/auth/${path}`).send(body);
      const locale = 'en';
      const signUp = { name: 'New', email: NEW, password: 'camel under the moon', locale };
      const reset = { email: 'sara@example.com', locale };
      // Until the limit of the codes is reached, with 5 of each kind.
      for (const [path, body] of [
        ['sign-up', signUp],
        ['password-reset', reset],
      ] as const) {
        let last = await post(path, body);
        for (let n = 0; n < 5 && last.status === 200; n += 1) last = await post(path, body);
        expect(errorCodeOf(last), path).toBe('TOO_MANY_ATTEMPTS');
      }
      // New-device codes as well. Written here: the page sends one per minute at most.
      const template = 'new_device_code';
      const createdAt = new Date('2030-01-01T00:00:00.000Z');
      await database.db
        .insert(emails)
        .values(Array.from({ length: 10 }, () => ({ toEmail: reset.email, template, createdAt })));

      sent.length = 0;
      expect((await invite(sara, {}, nasaq)).status).toBe(201);
      expect((await invite(lina, { email: reset.email }, other)).status).toBe(201);
      expect(sent.map(({ to }) => to)).toEqual([NEW, reset.email]);
    });
  });
});

describe('two requests at the same time', () => {
  const statuses = (results: PromiseSettledResult<Response>[]) =>
    results
      .map((one) => (one.status === 'fulfilled' ? one.value.status : String(one.reason)))
      .toSorted();
  const holdCompanies = 'select 1 from companies for no key update';
  const WAITS_FOR_COMPANY = '%from "companies"%for no key update%';

  it('the same email: one invitation', async () => {
    await inWorld(async ({ sara, omar, invite, grantTo }) => {
      await grantTo(omar);
      const results = await meetAtLock(database.pool, {
        hold: (client) => client.query(holdCompanies),
        waiting: WAITS_FOR_COMPANY,
        calls: [() => invite(sara), () => invite(omar, { email: NEW.toUpperCase() })],
      });
      expect(statuses(results)).toEqual([201, 409]);
      expect(await allInvitations()).toHaveLength(1);
    });
  });

  it('the last place of the company', async () => {
    await inWorld(
      async ({ sara, omar, invite, grantTo }) => {
        await grantTo(omar);
        const results = await meetAtLock(database.pool, {
          hold: (client) => client.query(holdCompanies),
          waiting: WAITS_FOR_COMPANY,
          calls: [
            () => invite(sara, { email: 'a@example.com' }),
            () => invite(omar, { email: 'b@example.com' }),
          ],
        });
        expect(statuses(results)).toEqual([201, 429]);
      },
      { perCompany: 1 },
    );
  });

  it('the last place of the person, in two companies', async () => {
    await inWorld(
      async ({ sara, nasaq, other, invite, addMembership }) => {
        await addMembership({ tenantId: other, userId: sara.id, role: 'ceo' });
        const results = await meetAtLock(database.pool, {
          hold: (client) => client.query('select 1 from users for update'),
          waiting: '%from "users"%for update%',
          calls: [
            () => invite(sara, { email: 'a@example.com' }, nasaq),
            () => invite(sara, { email: 'b@example.com' }, other),
          ],
        });
        expect(statuses(results)).toEqual([201, 429]);
      },
      { perPerson: 1 },
    );
  });

  it('the last place of the address, from two companies', async () => {
    await inWorld(
      async ({ sara, lina, nasaq, other, invite }) => {
        const results = await meetAtLock(database.pool, {
          hold: (client) =>
            client.query('select pg_advisory_xact_lock(hashtextextended(lower($1), 0))', [NEW]),
          // Not the lock that test files wait for, which has a similar name.
          waiting: '%pg_advisory_xact_lock(hashtextextended%',
          calls: [
            () => invite(sara, {}, nasaq),
            () => invite(lina, { email: NEW.toUpperCase() }, other),
          ],
        });
        expect(statuses(results)).toEqual([201, 429]);
      },
      { perAddress: 1 },
    );
  });
});
