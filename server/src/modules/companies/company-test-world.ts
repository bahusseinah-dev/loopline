import { COMPANY_ID_HEADER, USER_ID_HEADER } from '@loopline/shared';
import { eq, sql } from 'drizzle-orm';
import type { Router } from 'express';
import request, { type Response } from 'supertest';
import { expect } from 'vitest';
import type { Database } from '../../db/client.ts';
import { companies, memberships, type TenantId } from '../../db/schema.ts';
import type { InvitationLimits } from './invitation-limits.ts';
import { inAuthWorld, SARA, type World } from '../accounts/auth-test-world.ts';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** One person with their own browser. */
export type Person = {
  id: string;
  /** `company` is what the page writes in the header. Without it there is no header. */
  send: (method: Method, path: string, options?: SendOptions) => Promise<Response>;
};

type SendOptions = { company?: string; body?: object; headers?: Record<string, string> };

export type CompanyWorld = World & {
  nasaq: TenantId;
  /** The other company. */
  other: TenantId;
  /** CEO of Nasaq. */
  sara: Person;
  /** Employee of Nasaq. */
  omar: Person;
  /** Was an employee of Nasaq. */
  zain: Person;
  /** CEO of the other company. */
  lina: Person;
  /** Somebody new, `<name>@example.com`, without a company. */
  signedUp: (name: string) => Promise<Person>;
  addMembership: (values: typeof memberships.$inferInsert) => Promise<string>;
};

const STARTED = new Date('2029-01-01T00:00:00.000Z');
const ENDED = new Date('2029-12-01T00:00:00.000Z');

function idOf(rows: { id: string }[]): string {
  const [row] = rows;
  if (row === undefined) throw new Error('no row was returned');
  return row.id;
}

/** Two companies with real sessions, on an empty test database. For every test of company data. */
export async function inTwoCompanies(
  database: Database,
  run: (world: CompanyWorld) => Promise<void>,
  options: {
    companyRouters?: Record<`/${string}`, Router>;
    invitationLimits?: Partial<InvitationLimits>;
  } = {},
): Promise<void> {
  const { db } = database;
  await inAuthWorld(
    database,
    async (world) => {
      const signedUp = async (name: string): Promise<Person> => {
        const email = `${name.toLowerCase()}@example.com`;
        const { user, sessionToken } = await world.service.confirmSignUp(
          await world.signUp({ ...SARA, name, email }),
        );
        return {
          id: user.id,
          send: async (method, path, { company, body, headers } = {}) =>
            request(world.app)
              [method](path)
              .set({
                Cookie: `loopline_session=${sessionToken}`,
                [USER_ID_HEADER]: user.id,
                ...(company !== undefined && { [COMPANY_ID_HEADER]: company }),
                ...headers,
              })
              .send(body),
        };
      };
      const addCompany = async (name: string) =>
        idOf(
          await db.insert(companies).values({ name }).returning({ id: companies.id }),
        ) as TenantId;
      const addMembership = async (values: typeof memberships.$inferInsert) =>
        idOf(await db.insert(memberships).values(values).returning({ id: memberships.id }));

      const sara = await signedUp('Sara');
      const omar = await signedUp('Omar');
      const zain = await signedUp('Zain');
      const lina = await signedUp('Lina');
      const nasaq = await addCompany('Nasaq');
      const other = await addCompany('Other company');
      const startedAt = STARTED;
      await addMembership({ tenantId: nasaq, userId: sara.id, role: 'ceo', startedAt });
      await addMembership({ tenantId: nasaq, userId: omar.id, role: 'employee', startedAt });
      await addMembership({
        tenantId: nasaq,
        userId: zain.id,
        role: 'employee',
        startedAt,
        endedAt: ENDED,
      });
      await addMembership({ tenantId: other, userId: lina.id, role: 'ceo', startedAt });

      await run({ ...world, nasaq, other, sara, omar, zain, lina, signedUp, addMembership });
    },
    options,
  );
}

/** Everything that a company owns: each table with a tenant_id, also those that come later. */
async function rowsOf({ db }: Database, tenantId: TenantId) {
  const tables = await db.execute<{ name: string }>(
    sql`select table_name as name from information_schema.columns
      where table_schema = 'public' and column_name = 'tenant_id' order by table_name`,
  );
  const rows: Record<string, { id?: string }[]> = {
    companies: await db.select().from(companies).where(eq(companies.id, tenantId)),
  };
  for (const { name } of tables.rows) {
    const found = await db.execute<{ row: { id?: string } }>(
      sql`select to_jsonb(t) as row from ${sql.identifier(name)} t
        where tenant_id = ${tenantId} order by to_jsonb(t)::text`,
    );
    rows[name] = found.rows.map(({ row }) => row);
  }
  return rows;
}

export function errorCodeOf(res: Response): unknown {
  return (res.body as { error?: { code?: unknown } }).error?.code;
}

/** Waits for the lock that every change of a member or an invitation takes first. */
export const HOLD_COMPANIES = 'select 1 from companies for no key update';
export const COMPANY_LOCK = '%from "companies"%for no key update%';

/** Runs `send` while the activity log refuses every row with this action. */
export async function withoutLog<T>(
  { db }: Database,
  action: string,
  send: () => Promise<T>,
): Promise<T> {
  await db.execute(
    sql`alter table activity_log add constraint no_rows
      check (action <> ${sql.raw(`'${action}'`)}) not valid`,
  );
  try {
    return await send();
  } finally {
    await db.execute(sql`alter table activity_log drop constraint no_rows`);
  }
}

/**
 * Proves that nobody from outside Nasaq can use a route on it. Every route of a company needs this
 * test. `ofRow` is true when the path or body names a row of Nasaq by its id.
 *
 * No answer may hold the id of a Nasaq row, and no such row may change. At the end `allowed` sends
 * the same request and must succeed: with a wrong path every refusal would look correct.
 */
export async function expectIsolated(
  database: Database,
  world: CompanyWorld,
  route: { method: Method; path: string; body?: object; ofRow: boolean; allowed: Person },
): Promise<void> {
  const { app, nasaq, other, lina, zain } = world;
  const { method, path, body, ofRow, allowed } = route;
  const options = body === undefined ? {} : { body };
  const before = await rowsOf(database, nasaq);
  const ids = Object.values(before).flatMap((rows) => rows.flatMap(({ id }) => id ?? []));

  const check = async (who: string, res: Response, code: string | undefined) => {
    expect(errorCodeOf(res), who).toBe(code);
    for (const id of ids) expect(res.text, `${who}: a row of Nasaq`).not.toContain(id);
    expect(await rowsOf(database, nasaq), `${who}: Nasaq afterwards`).toEqual(before);
  };

  const visitor = await request(app)[method](path).set(COMPANY_ID_HEADER, nasaq).send(body);
  await check('a visitor', visitor, 'UNAUTHENTICATED');
  for (const [who, person] of Object.entries({ 'another CEO': lina, 'a former member': zain })) {
    const res = await person.send(method, path, { ...options, company: nasaq });
    await check(who, res, 'NOT_A_MEMBER');
  }
  // Without a row the request is about her own company, so it succeeds and must not show Nasaq.
  const own = await lina.send(method, path, { ...options, company: other });
  await check('another CEO in her company', own, ofRow ? 'NOT_FOUND' : undefined);

  const res = await allowed.send(method, path, { ...options, company: nasaq });
  expect(res.ok, `somebody allowed: ${res.text}`).toBe(true);
}
