import { createCompanyResponseSchema, USER_ID_HEADER } from '@loopline/shared';
import { eq, sql } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { companies, memberships, users, type TenantId } from '../../db/schema.ts';
import { meetAtLock, openTestDatabase } from '../../db/test-database.ts';
import {
  errorCodeOf,
  inTwoCompanies,
  type CompanyWorld,
  type Person,
} from './company-test-world.ts';

const COMPANIES = '/api/companies';
const START = new Date('2030-01-01T00:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: CompanyWorld) => Promise<void>) => inTwoCompanies(database, run);

const create = (person: Person, name: string) => person.send('post', COMPANIES, { body: { name } });

function companyOf(res: Response) {
  expect(res.status, res.text).toBe(201);
  return createCompanyResponseSchema.parse(res.body).company;
}

/** Every company and membership, and who opens what. Read without the code under test. */
async function saved() {
  const { db } = database;
  return {
    companies: await db.select().from(companies).orderBy(companies.id),
    memberships: await db.select().from(memberships).orderBy(memberships.id),
    lastCompanies: await db
      .select({ id: users.id, lastCompanyId: users.lastCompanyId })
      .from(users)
      .orderBy(users.id),
  };
}

async function lastCompanyOf(person: Person) {
  const [user] = await database.db.select().from(users).where(eq(users.id, person.id));
  return user?.lastCompanyId;
}

const membershipsIn = (tenantId: string) =>
  database.db
    .select()
    .from(memberships)
    .where(eq(memberships.tenantId, tenantId as TenantId));

describe('creating a company', () => {
  it('makes the creator its CEO, and it is the company to open', async () => {
    await inWorld(async ({ zain }) => {
      // Zain has no company now, and the request names none.
      const res = await create(zain, '  Zain Soft ');

      expect(res.status).toBe(201);
      const company = companyOf(res);
      expect(res.body).toMatchObject({
        user: { id: zain.id, name: 'Zain', companyId: company.id },
        company: { name: 'Zain Soft', role: 'ceo', canInvite: true },
      });
      expect(await membershipsIn(company.id)).toMatchObject([
        { userId: zain.id, role: 'ceo', startedAt: START, endedAt: null },
      ]);
      expect(await lastCompanyOf(zain)).toBe(company.id);
      const opened = await zain.send('get', '/api/company', { company: company.id });
      expect(opened.body).toEqual(company);
    });
  });

  it('is isolated from every other company, and changes none of them', async () => {
    await inWorld(async ({ sara, omar, lina, nasaq, other }) => {
      const before = [await membershipsIn(nasaq), await membershipsIn(other)];
      const { id } = companyOf(await create(omar, 'Omar Soft'));
      expect([await membershipsIn(nasaq), await membershipsIn(other)]).toEqual(before);
      for (const person of [sara, lina]) {
        const res = await person.send('get', '/api/company', { company: id });
        expect(errorCodeOf(res)).toBe('NOT_A_MEMBER');
      }
    });
  });

  it('two people can use the same name', async () => {
    await inWorld(async ({ sara, omar }) => {
      const ofSara = companyOf(await create(sara, 'Loop'));
      const ofOmar = companyOf(await create(omar, 'Loop'));
      expect(ofOmar.id).not.toBe(ofSara.id);
      expect(await membershipsIn(ofSara.id)).toHaveLength(1);
      expect(await membershipsIn(ofOmar.id)).toHaveLength(1);
    });
  });
});

describe('a refused request saves nothing', () => {
  it.each([
    ['an empty name', { name: '' }, 'too_small'],
    ['a name of spaces', { name: '   ' }, 'too_small'],
    ['a long name', { name: 'a'.repeat(101) }, 'too_big'],
    ['a name of two lines', { name: 'a\nb' }, 'invalid_format'],
    ['no name', {}, 'invalid_type'],
  ])('%s', async (_name, body, rule) => {
    await inWorld(async ({ sara }) => {
      const before = await saved();
      const res = await sara.send('post', COMPANIES, { body });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        error: { code: 'VALIDATION', fields: [{ path: 'name', rule }] },
      });
      expect(await saved()).toEqual(before);
    });
  });

  it('a visitor, another site, and a form of another person', async () => {
    await inWorld(async ({ app, sara, omar }) => {
      const before = await saved();
      const body = { name: 'New' };

      const visitor = await request(app).post(COMPANIES).send(body);
      expect([visitor.status, errorCodeOf(visitor)]).toEqual([401, 'UNAUTHENTICATED']);
      const crossSite = { 'Sec-Fetch-Site': 'cross-site' };
      const foreign = await sara.send('post', COMPANIES, { body, headers: crossSite });
      expect([foreign.status, errorCodeOf(foreign)]).toEqual([403, 'FORBIDDEN']);
      const openedForSara = { [USER_ID_HEADER]: sara.id };
      const changed = await omar.send('post', COMPANIES, { body, headers: openedForSara });
      expect([changed.status, errorCodeOf(changed)]).toEqual([409, 'USER_CHANGED']);

      expect(await saved()).toEqual(before);
    });
  });

  it.each([
    ['the membership', 'memberships', `role <> 'ceo'`],
    ['the last step', 'users', 'last_company_id is null'],
  ])('a failure at %s', async (_name, table, rule) => {
    await inWorld(async ({ omar }) => {
      const before = await saved();
      // `not valid` leaves the rows of the test world alone.
      const constraint = sql.raw(`add constraint test_only check (${rule}) not valid`);
      await database.db.execute(sql`alter table ${sql.identifier(table)} ${constraint}`);
      try {
        const res = await create(omar, 'New');
        expect([res.status, errorCodeOf(res)]).toEqual([500, 'INTERNAL']);
      } finally {
        await database.db.execute(
          sql`alter table ${sql.identifier(table)} drop constraint test_only`,
        );
      }
      expect(await saved()).toEqual(before);
      // The same request works once the problem is gone.
      companyOf(await create(omar, 'New'));
    });
  });
});

describe('the same name again', () => {
  it('within a minute is the same company, and after a minute a new one', async () => {
    await inWorld(async ({ sara, advance }) => {
      const first = await create(sara, 'Loop');
      const after = await saved();

      advance(MINUTE - 1);
      const second = await create(sara, ' Loop ');
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(await saved()).toEqual(after);

      advance(1);
      const third = companyOf(await create(sara, 'Loop'));
      expect(third.id).not.toBe(companyOf(first).id);
      expect(await lastCompanyOf(sara)).toBe(third.id);
    });
  });

  it('another name is another company, and the repeated one opens again', async () => {
    await inWorld(async ({ sara }) => {
      const loop = companyOf(await create(sara, 'Loop'));
      const line = companyOf(await create(sara, 'Line'));
      expect(line.id).not.toBe(loop.id);
      expect(companyOf(await create(sara, 'Loop'))).toEqual(loop);
      expect(await lastCompanyOf(sara)).toBe(loop.id);
    });
  });

  it('never returns a company of somebody else, also when they are its CEO by now', async () => {
    await inWorld(async ({ sara, omar, addMembership, advance }) => {
      const ofOmar = companyOf(await create(omar, 'Loop'));
      advance(1);
      const startedAt = new Date(START.getTime() + 1);
      const tenantId = ofOmar.id as TenantId;
      await addMembership({ tenantId, userId: sara.id, role: 'ceo', startedAt });

      const ofSara = companyOf(await create(sara, 'Loop'));
      expect(ofSara.id).not.toBe(ofOmar.id);
    });
  });

  it('never returns a company that the creator has left', async () => {
    await inWorld(async ({ sara, advance }) => {
      const left = companyOf(await create(sara, 'Loop'));
      advance(1);
      await database.db
        .update(memberships)
        .set({ endedAt: new Date(START.getTime() + 1) })
        .where(eq(memberships.tenantId, left.id as TenantId));

      const next = companyOf(await create(sara, 'Loop'));
      expect(next.id).not.toBe(left.id);
    });
  });
});

describe('the limit of 10 in 24 hours', () => {
  async function createMany(person: Person, count: number): Promise<void> {
    for (let i = 1; i <= count; i += 1) companyOf(await create(person, `Company ${String(i)}`));
  }

  it('refuses the next one until the oldest is a day old, and only for this person', async () => {
    await inWorld(async ({ sara, omar, advance }) => {
      await createMany(sara, 1);
      advance(2 * MINUTE);
      for (let i = 2; i <= 10; i += 1) companyOf(await create(sara, `Company ${String(i)}`));
      const before = await saved();

      const refused = await create(sara, 'One more');
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({
        error: { code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: (DAY - 2 * MINUTE) / 1_000 },
      });
      expect(await saved()).toEqual(before);
      // The answer to the tenth can still be repeated.
      companyOf(await create(sara, 'Company 10'));
      companyOf(await create(omar, 'One more'));

      advance(DAY - 2 * MINUTE - 1);
      expect(errorCodeOf(await create(sara, 'One more'))).toBe('TOO_MANY_ATTEMPTS');
      advance(1);
      companyOf(await create(sara, 'One more'));
      expect(errorCodeOf(await create(sara, 'And one more'))).toBe('TOO_MANY_ATTEMPTS');
    });
  });

  it('counts the companies that the person left, and not those they only joined', async () => {
    await inWorld(async ({ sara, addMembership }) => {
      for (let i = 0; i < 10; i += 1) {
        const [joined] = await database.db
          .insert(companies)
          .values({ name: 'Joined', createdAt: START })
          .returning({ id: companies.id });
        if (joined === undefined) throw new Error('no company was returned');
        const startedAt = new Date(START.getTime() + 1);
        await addMembership({ tenantId: joined.id, userId: sara.id, role: 'ceo', startedAt });
      }
      await createMany(sara, 10);
      await database.db
        .update(memberships)
        .set({ endedAt: START })
        .where(eq(memberships.userId, sara.id));
      expect(errorCodeOf(await create(sara, 'One more'))).toBe('TOO_MANY_ATTEMPTS');
    });
  });
});

describe('two requests at the same time', () => {
  const bothOf = async (person: Person, names: [string, string]) => {
    const results = await meetAtLock(database.pool, {
      hold: (client) => client.query('select 1 from users for update'),
      waiting: 'select%from "users"%for update',
      calls: names.map((name) => async () => create(person, name)),
    });
    return results.map((result) => {
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    });
  };

  it('a double click creates one company, and both get the same answer', async () => {
    await inWorld(async ({ sara }) => {
      const before = (await saved()).companies.length;
      const [first, second] = await bothOf(sara, ['Loop', 'Loop']);
      expect(first?.status).toBe(201);
      expect(second?.body).toEqual(first?.body);
      expect((await saved()).companies).toHaveLength(before + 1);
    });
  });

  it('two names create two companies', async () => {
    await inWorld(async ({ sara }) => {
      const ids = (await bothOf(sara, ['Loop', 'Line'])).map((res) => companyOf(res).id);
      expect(new Set(ids).size).toBe(2);
      // Whichever was last.
      expect(ids).toContain(await lastCompanyOf(sara));
    });
  });

  it('only one of them gets the last place under the limit', async () => {
    await inWorld(async ({ sara }) => {
      for (let i = 1; i <= 9; i += 1) companyOf(await create(sara, `Company ${String(i)}`));
      const answers = await bothOf(sara, ['Loop', 'Line']);
      expect(answers.map((res) => res.status).sort()).toEqual([201, 429]);
    });
  });
});
