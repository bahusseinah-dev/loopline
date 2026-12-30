import { userResponseSchema } from '@loopline/shared';
import { and, eq } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client.ts';
import { memberships, users, type TenantId } from '../../db/schema.ts';
import { openTestDatabase } from '../../db/test-database.ts';
import { codeIn, SARA } from '../accounts/auth-test-world.ts';
import { inTwoCompanies, type CompanyWorld, type Person } from './company-test-world.ts';

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

const inWorld = (run: (world: CompanyWorld) => Promise<void>) => inTwoCompanies(database, run);

function companyIn(res: Response): string | null {
  expect(res.ok, res.text).toBe(true);
  return userResponseSchema.parse(res.body).user.companyId;
}

const openedBy = async (person: Person) => companyIn(await person.send('get', '/api/auth/me'));

const setLast = (person: Person, lastCompanyId: TenantId | null) =>
  database.db.update(users).set({ lastCompanyId }).where(eq(users.id, person.id));

const leave = (person: Person, tenantId: TenantId) =>
  database.db
    .update(memberships)
    .set({ endedAt: new Date() })
    .where(and(eq(memberships.userId, person.id), eq(memberships.tenantId, tenantId)));

describe('the company to open', () => {
  it('is the last one used, then the newest membership, then none', async () => {
    await inWorld(async ({ omar, nasaq, other, addMembership }) => {
      const startedAt = new Date('2029-06-01T00:00:00.000Z');
      await addMembership({ tenantId: other, userId: omar.id, role: 'employee', startedAt });

      expect(await openedBy(omar)).toBe(other);
      await setLast(omar, nasaq);
      expect(await openedBy(omar)).toBe(nasaq);
      await leave(omar, nasaq);
      expect(await openedBy(omar)).toBe(other);
      await leave(omar, other);
      expect(await openedBy(omar)).toBeNull();
    });
  });

  it('is never one that the person is not in, whatever was saved', async () => {
    await inWorld(async ({ sara, zain, nasaq, other }) => {
      // Zain left Nasaq, and Sara was never in the other company.
      await setLast(zain, nasaq);
      expect(await openedBy(zain)).toBeNull();
      await setLast(sara, other);
      expect(await openedBy(sara)).toBe(nasaq);
    });
  });

  it('is the same in every answer with the user', async () => {
    await inWorld(async ({ app, sara, nasaq, sent }) => {
      const profile = { name: 'Sara', specialties: [] };
      expect(companyIn(await sara.send('get', '/api/profile'))).toBe(nasaq);
      expect(companyIn(await sara.send('put', '/api/profile', { body: profile }))).toBe(nasaq);

      // A new device, and then a known one.
      const browser = request.agent(app);
      const { email, password } = SARA;
      const started = await browser.post('/api/auth/sign-in').send({ email, password });
      expect(started.body).toMatchObject({ status: 'code_required' });
      const code = codeIn(sent.at(-1));
      const confirmed = await browser.post('/api/auth/sign-in/verify').send({ code });
      expect(companyIn(confirmed)).toBe(nasaq);
      const again = await browser.post('/api/auth/sign-in').send({ email, password });
      expect(again.body).toMatchObject({ status: 'signed_in' });
      expect(companyIn(again)).toBe(nasaq);
    });
  });

  it('is null after signing up', async () => {
    await inWorld(async ({ app, signUp }) => {
      const { token, code } = await signUp({ ...SARA, email: 'new@example.com' });
      const res = await request(app)
        .post('/api/auth/sign-up/verify')
        .set('Cookie', `loopline_sign_up=${token}`)
        .send({ code });
      expect(companyIn(res)).toBeNull();
    });
  });
});
