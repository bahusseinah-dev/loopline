import { randomUUID } from 'node:crypto';
import { companyResponseSchema, USER_ID_HEADER } from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { memberships, permissionGrants, type TenantId } from '../../db/schema.ts';
import { openTestDatabase } from '../../db/test-database.ts';
import { AppError } from '../../errors.ts';
import {
  errorCodeOf,
  expectIsolated,
  inTwoCompanies,
  type CompanyWorld,
} from './company-test-world.ts';
import { INVITATIONS, inInviteWorld } from './invitation-test-world.ts';
import { currentMembership } from './require-membership.ts';

const COMPANY = '/api/company';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: CompanyWorld) => Promise<void>) => inTwoCompanies(database, run);

describe('GET /api/company', () => {
  it('is isolated', async () => {
    await inWorld(async (world) => {
      const { sara: allowed } = world;
      await expectIsolated(database, world, {
        method: 'get',
        path: COMPANY,
        ofRow: false,
        allowed,
      });
    });
  });

  it('answers with the company that the page names, and the role in it', async () => {
    await inWorld(async ({ sara, omar, lina, nasaq, other }) => {
      const ofSara = await sara.send('get', COMPANY, { company: nasaq });
      expect(ofSara.status).toBe(200);
      expect(ofSara.body).toEqual({ id: nasaq, name: 'Nasaq', role: 'ceo', canInvite: true });
      expect(companyResponseSchema.parse(ofSara.body)).toEqual(ofSara.body);
      const ofOmar = await omar.send('get', COMPANY, { company: nasaq });
      expect(ofOmar.body).toEqual({ id: nasaq, name: 'Nasaq', role: 'employee', canInvite: false });
      const ofLina = await lina.send('get', COMPANY, { company: other });
      expect(ofLina.body).toEqual({
        id: other,
        name: 'Other company',
        role: 'ceo',
        canInvite: true,
      });
    });
  });

  it('canInvite: an employee has the permission of this company, until it is taken away', async () => {
    await inInviteWorld(database, async ({ omar, nasaq, other, addMembership, ...world }) => {
      const canInvite = async (company = nasaq) =>
        companyResponseSchema.parse((await omar.send('get', COMPANY, { company })).body).canInvite;
      expect(await canInvite()).toBe(false);
      // One that was taken away, and one in another company, are none.
      await world.grantTo(omar, { revoked: true });
      await addMembership({ tenantId: other, userId: omar.id, role: 'employee' });
      await world.grantTo(omar, { tenantId: other });
      expect(await canInvite()).toBe(false);
      expect(await canInvite(other)).toBe(true);

      await world.grantTo(omar);
      expect(await canInvite()).toBe(true);
      // As for the list itself.
      const list = () => omar.send('get', INVITATIONS, { company: nasaq });
      expect((await list()).status).toBe(200);
      await database.db
        .update(permissionGrants)
        .set({ revokedAt: new Date() })
        .where(eq(permissionGrants.membershipId, await world.membershipOf(omar)));
      expect(await canInvite()).toBe(false);
      expect(errorCodeOf(await list())).toBe('FORBIDDEN');
    });
  });

  it('canInvite: does not come back with a new membership', async () => {
    await inInviteWorld(database, async ({ omar, nasaq, addMembership, grantTo }) => {
      await grantTo(omar);
      await database.db
        .update(memberships)
        .set({ endedAt: new Date() })
        .where(and(eq(memberships.userId, omar.id), eq(memberships.tenantId, nasaq)));
      await addMembership({ tenantId: nasaq, userId: omar.id, role: 'employee' });
      const res = await omar.send('get', COMPANY, { company: nasaq });
      expect(res.body).toMatchObject({ role: 'employee', canInvite: false });
    });
  });
});

describe('the company of a request', () => {
  it('one person in two companies: each request has its own', async () => {
    await inWorld(async ({ omar, nasaq, other, addMembership }) => {
      await addMembership({ tenantId: other, userId: omar.id, role: 'ceo' });
      const [first, second] = await Promise.all([
        omar.send('get', COMPANY, { company: nasaq }),
        omar.send('get', COMPANY, { company: other }),
      ]);
      expect(first.body).toMatchObject({ id: nasaq, role: 'employee' });
      expect(second.body).toMatchObject({ id: other, role: 'ceo' });
    });
  });

  it('the same refusal for every company that is not yours, also one that does not exist', async () => {
    await inWorld(async ({ sara, other }) => {
      const answers = [];
      for (const company of [
        other,
        randomUUID(),
        undefined,
        '',
        'not an id',
        `${other}, ${other}`,
      ]) {
        const res = await sara.send('get', COMPANY, company === undefined ? {} : { company });
        const { error } = res.body as { error: { requestId?: string } };
        delete error.requestId;
        answers.push({ status: res.status, error });
      }
      expect(answers).toEqual(Array(6).fill({ status: 403, error: { code: 'NOT_A_MEMBER' } }));
    });
  });

  it('an ended membership and a new role count from the next request', async () => {
    await inWorld(async ({ omar, nasaq, addMembership }) => {
      const ofOmar = and(eq(memberships.userId, omar.id), eq(memberships.tenantId, nasaq));
      const get = () => omar.send('get', COMPANY, { company: nasaq });

      await database.db.update(memberships).set({ role: 'ceo' }).where(ofOmar);
      expect((await get()).body).toMatchObject({ role: 'ceo' });
      await database.db.update(memberships).set({ endedAt: new Date() }).where(ofOmar);
      expect(errorCodeOf(await get())).toBe('NOT_A_MEMBER');
      // Somebody who comes back has a second row (D116).
      await addMembership({ tenantId: nasaq, userId: omar.id, role: 'employee' });
      expect((await get()).body).toMatchObject({ role: 'employee' });
    });
  });

  it('USER_CHANGED comes first: the page belongs to another person', async () => {
    await inWorld(async ({ sara, lina, nasaq }) => {
      const headers = { [USER_ID_HEADER]: sara.id };
      const res = await lina.send('get', COMPANY, { company: nasaq, headers });
      expect(errorCodeOf(res)).toBe('USER_CHANGED');
    });
  });

  it('an unknown address stays NOT_FOUND, also for a visitor', async () => {
    await inWorld(async ({ app }) => {
      expect(errorCodeOf(await request(app).get('/api/no-such-route'))).toBe('NOT_FOUND');
    });
  });
});

// No real route names a row of a company yet. These show that expectIsolated notices each mistake
// that a later route could make.
describe('expectIsolated', () => {
  const PATH = '/api/test-members';

  /** Lists, reads and ends memberships. `tenantOf` decides which company the queries look in. */
  function membersRouter(tenantOf: (tenantId: TenantId) => TenantId | undefined): Router {
    const router = Router();
    const { db } = database;
    const within = (tenantId: TenantId, id?: string) => {
      const tenant = tenantOf(tenantId);
      return and(
        tenant === undefined ? undefined : eq(memberships.tenantId, tenant),
        id === undefined ? undefined : eq(memberships.id, id),
      );
    };
    router.get('/', async (req, res) => {
      const { tenantId } = currentMembership(req);
      res.json(await db.select().from(memberships).where(within(tenantId)));
    });
    router.get('/:id', async (req, res) => {
      const { tenantId } = currentMembership(req);
      const [row] = await db.select().from(memberships).where(within(tenantId, req.params.id));
      if (row === undefined) throw new AppError('NOT_FOUND');
      res.json({ role: row.role });
    });
    router.delete('/:id', async (req, res) => {
      const { tenantId } = currentMembership(req);
      const ended = await db
        .update(memberships)
        .set({ endedAt: new Date() })
        .where(within(tenantId, req.params.id))
        .returning();
      if (ended.length === 0) throw new AppError('NOT_FOUND');
      res.json({});
    });
    return router;
  }

  async function check(router: Router, method: 'get' | 'delete', ofRow: boolean): Promise<void> {
    await inTwoCompanies(
      database,
      async (world) => {
        const [omars] = await database.db
          .select()
          .from(memberships)
          .where(eq(memberships.userId, world.omar.id));
        const path = ofRow ? `${PATH}/${omars?.id ?? ''}` : PATH;
        await expectIsolated(database, world, { method, path, ofRow, allowed: world.sara });
      },
      { companyRouters: { '/test-members': router } },
    );
  }

  const cases = [
    ['a list', 'get', false],
    ['reading a row', 'get', true],
    ['changing a row', 'delete', true],
  ] as const;

  it.each(cases)('%s: accepts a query with the tenant filter', async (_name, method, ofRow) => {
    await check(
      membersRouter((tenantId) => tenantId),
      method,
      ofRow,
    );
  });

  it.each(cases)('%s: fails without the tenant filter', async (_name, method, ofRow) => {
    const leaky = membersRouter(() => undefined);
    await expect(check(leaky, method, ofRow)).rejects.toThrow('another CEO in her company');
  });

  it('fails for a path that does not exist', async () => {
    await expect(check(Router(), 'get', true)).rejects.toThrow('somebody allowed');
  });
});
