import { randomUUID } from 'node:crypto';
import { eq, sql, type SQL } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from './client.ts';
import {
  companies,
  emails,
  memberships,
  passwordResetAttempts,
  sessions,
  signInAttempts,
  signUpAttempts,
  trustedDevices,
  users,
  userSpecialties,
  verificationCodes,
  type TenantId,
} from './schema.ts';
import { openTestDatabase, withRollback, type Tx } from './test-database.ts';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LATER = new Date('2030-01-01T00:00:00.000Z');

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

async function addUser(tx: Tx, email = 'sara@example.com'): Promise<string> {
  const [user] = await tx
    .insert(users)
    .values({ email, name: 'Sara', locale: 'ar' })
    .returning({ id: users.id });
  if (user === undefined) throw new Error('no user was returned');
  return user.id;
}

// Every test user gets one, so a verification code always has an email to point at.
async function addEmail(tx: Tx): Promise<string> {
  const [email] = await tx
    .insert(emails)
    .values({ toEmail: 'sara@example.com', template: 'sign_up_code' })
    .returning({ id: emails.id });
  if (email === undefined) throw new Error('no email was returned');
  return email.id;
}

async function addAttempt(tx: Tx): Promise<string> {
  const [attempt] = await tx
    .insert(signUpAttempts)
    .values({
      tokenHash: 'hash of another attempt',
      email: 'sara@example.com',
      name: 'Sara',
      passwordHash: 'hash',
      locale: 'ar',
      expiresAt: LATER,
    })
    .returning({ id: signUpAttempts.id });
  if (attempt === undefined) throw new Error('no attempt was returned');
  return attempt.id;
}

async function addResetAttempt(tx: Tx): Promise<string> {
  const [attempt] = await tx
    .insert(passwordResetAttempts)
    .values({
      tokenHash: 'hash of another attempt',
      email: 'sara@example.com',
      locale: 'ar',
      expiresAt: LATER,
    })
    .returning({ id: passwordResetAttempts.id });
  if (attempt === undefined) throw new Error('no attempt was returned');
  return attempt.id;
}

async function addCompany(tx: Tx, name = 'Nasaq'): Promise<TenantId> {
  const [company] = await tx.insert(companies).values({ name }).returning({ id: companies.id });
  if (company === undefined) throw new Error('no company was returned');
  return company.id;
}

type Refs = {
  userId: string;
  emailId: string;
  attemptId: string;
  resetAttemptId: string;
  companyId: string;
};

async function addRefs(tx: Tx): Promise<Refs> {
  return {
    userId: await addUser(tx),
    emailId: await addEmail(tx),
    attemptId: await addAttempt(tx),
    resetAttemptId: await addResetAttempt(tx),
    companyId: await addCompany(tx),
  };
}

type Row = Record<string, unknown>;

/** Plain SQL on purpose: it skips Drizzle's types and defaults, so only PostgreSQL can refuse. */
function insertRow(table: string, row: Row): SQL {
  const columns = Object.keys(row).map((name) => sql.identifier(name));
  const values = Object.values(row).map((value) => sql`${value}`);
  return sql`insert into ${sql.identifier(table)} (${sql.join(columns, sql`, `)})
    values (${sql.join(values, sql`, `)})`;
}

/** Runs a statement that must fail, and returns what PostgreSQL said about it. */
async function refusal(tx: Tx, statement: SQL): Promise<DatabaseError> {
  try {
    // A nested transaction, so the failure does not end the outer one.
    await tx.transaction((nested) => nested.execute(statement));
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DatabaseError) return cause;
    throw error;
  }
  throw new Error('PostgreSQL accepted a statement that it should refuse');
}

// One valid row per table, with only the columns that have no default. Each test below breaks
// exactly one value, so nothing else can be the reason for the refusal.
const validRows: Record<string, (refs: Refs) => Row> = {
  users: () => ({ id: randomUUID(), email: 'other@example.com', name: 'Omar', locale: 'en' }),
  companies: () => ({ id: randomUUID(), name: 'Nasaq' }),
  memberships: ({ userId, companyId }) => ({
    id: randomUUID(),
    tenant_id: companyId,
    user_id: userId,
    role: 'employee',
  }),
  sessions: ({ userId }) => ({
    id: randomUUID(),
    user_id: userId,
    token_hash: 'hash',
    expires_at: LATER.toISOString(),
  }),
  trusted_devices: ({ userId }) => ({ id: randomUUID(), user_id: userId, token_hash: 'hash' }),
  user_specialties: ({ userId }) => ({ user_id: userId, specialty: 'backend' }),
  sign_up_attempts: () => ({
    id: randomUUID(),
    token_hash: 'hash',
    email: 'sara@example.com',
    name: 'Sara',
    password_hash: 'hash',
    locale: 'ar',
    expires_at: LATER.toISOString(),
  }),
  sign_in_attempts: ({ userId }) => ({
    id: randomUUID(),
    user_id: userId,
    token_hash: 'hash',
    expires_at: LATER.toISOString(),
  }),
  password_reset_attempts: () => ({
    id: randomUUID(),
    token_hash: 'hash',
    email: 'sara@example.com',
    locale: 'ar',
    expires_at: LATER.toISOString(),
  }),
  verification_codes: ({ userId, emailId }) => ({
    id: randomUUID(),
    user_id: userId,
    email_id: emailId,
    purpose: 'new_device',
    code_hash: 'hash',
    expires_at: LATER.toISOString(),
  }),
  emails: () => ({ id: randomUUID(), to_email: 'sara@example.com', template: 'sign_up_code' }),
};

// For tables without references, and for reading only the column names.
const NO_REFS: Refs = {
  userId: '',
  emailId: '',
  attemptId: '',
  resetAttemptId: '',
  companyId: '',
};

function validRow(table: string, refs: Refs): Row {
  const make = validRows[table];
  if (make === undefined) throw new Error(`no valid row for ${table}`);
  return make(refs);
}

describe('valid rows', () => {
  it('users: fills in the id and the defaults', async () => {
    await withRollback(database.db, async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email: 'Sara@Example.com', name: 'Sara', locale: 'ar' })
        .returning();

      expect(user).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        email: 'Sara@Example.com',
        emailVerifiedAt: null,
        passwordHash: null,
        name: 'Sara',
        avatarUrl: null,
        locale: 'ar',
        isSystemAdmin: false,
        lastCompanyId: null,
        profileCompletedAt: null,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('companies, and as the last company of a user', async () => {
    await withRollback(database.db, async (tx) => {
      const [company] = await tx.insert(companies).values({ name: 'Nasaq' }).returning();
      expect(company).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        name: 'Nasaq',
        createdAt: expect.any(Date) as Date,
      });

      const userId = await addUser(tx);
      await tx.update(users).set({ lastCompanyId: company?.id ?? null });
      const [user] = await tx.select().from(users).where(eq(users.id, userId));
      expect(user?.lastCompanyId).toBe(company?.id);
    });
  });

  it('memberships: one person in two companies, and back again after leaving', async () => {
    await withRollback(database.db, async (tx) => {
      const userId = await addUser(tx);
      const tenantId = await addCompany(tx);
      const add = (values: { tenantId: TenantId; endedAt?: Date }) =>
        tx
          .insert(memberships)
          .values({ userId, role: 'employee', ...values })
          .returning();

      await add({ tenantId: await addCompany(tx, 'Another') });
      // Two old periods and the one now.
      await add({ tenantId, endedAt: LATER });
      await add({ tenantId, endedAt: LATER });
      expect(await add({ tenantId })).toEqual([
        {
          id: expect.stringMatching(UUID_V7) as string,
          tenantId,
          userId,
          role: 'employee',
          startedAt: expect.any(Date) as Date,
          endedAt: null,
        },
      ]);
    });
  });

  it('sessions', async () => {
    await withRollback(database.db, async (tx) => {
      const userId = await addUser(tx);
      const [session] = await tx
        .insert(sessions)
        .values({ userId, tokenHash: 'hash', expiresAt: LATER })
        .returning();

      expect(session).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        userId,
        tokenHash: 'hash',
        expiresAt: LATER,
        revokedAt: null,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('trusted_devices', async () => {
    await withRollback(database.db, async (tx) => {
      const userId = await addUser(tx);
      const [device] = await tx
        .insert(trustedDevices)
        .values({ userId, tokenHash: 'hash' })
        .returning();

      expect(device).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        userId,
        tokenHash: 'hash',
        lastUsedAt: expect.any(Date) as Date,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('user_specialties: one person may have several, and two people the same one', async () => {
    await withRollback(database.db, async (tx) => {
      const sara = await addUser(tx);
      const omar = await addUser(tx, 'omar@example.com');
      const rows = [
        { userId: sara, specialty: 'frontend' as const },
        { userId: sara, specialty: 'backend' as const },
        { userId: omar, specialty: 'backend' as const },
      ];

      expect(await tx.insert(userSpecialties).values(rows).returning()).toEqual(rows);
    });
  });

  it('sign_up_attempts: two people may try the same email', async () => {
    await withRollback(database.db, async (tx) => {
      await addAttempt(tx);
      const values = {
        tokenHash: 'hash',
        email: 'sara@example.com',
        name: 'Somebody',
        passwordHash: 'password hash',
        locale: 'en' as const,
        expiresAt: LATER,
      };
      const [attempt] = await tx.insert(signUpAttempts).values(values).returning();

      expect(attempt).toEqual({
        ...values,
        id: expect.stringMatching(UUID_V7) as string,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('sign_in_attempts: one person may have several', async () => {
    await withRollback(database.db, async (tx) => {
      const userId = await addUser(tx);
      const add = (tokenHash: string) =>
        tx.insert(signInAttempts).values({ userId, tokenHash, expiresAt: LATER }).returning();
      await add('hash of another attempt');
      const [attempt] = await add('hash');

      expect(attempt).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        userId,
        tokenHash: 'hash',
        expiresAt: LATER,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('password_reset_attempts: the same email may have several', async () => {
    await withRollback(database.db, async (tx) => {
      await addResetAttempt(tx);
      const values = {
        tokenHash: 'hash',
        email: 'sara@example.com',
        locale: 'en' as const,
        expiresAt: LATER,
      };
      const [attempt] = await tx.insert(passwordResetAttempts).values(values).returning();

      expect(attempt).toEqual({
        ...values,
        id: expect.stringMatching(UUID_V7) as string,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('verification_codes', async () => {
    await withRollback(database.db, async (tx) => {
      const { attemptId, emailId } = await addRefs(tx);
      const [code] = await tx
        .insert(verificationCodes)
        .values({
          signUpAttemptId: attemptId,
          emailId,
          purpose: 'sign_up',
          codeHash: 'hash',
          expiresAt: LATER,
        })
        .returning();

      expect(code).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        userId: null,
        signUpAttemptId: attemptId,
        passwordResetAttemptId: null,
        emailId,
        purpose: 'sign_up',
        codeHash: 'hash',
        failedAttempts: 0,
        expiresAt: LATER,
        usedAt: null,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  it('emails', async () => {
    await withRollback(database.db, async (tx) => {
      const [email] = await tx
        .insert(emails)
        .values({ toEmail: 'sara@example.com', template: 'sign_up_code' })
        .returning();

      expect(email).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        toEmail: 'sara@example.com',
        template: 'sign_up_code',
        status: 'pending',
        attempts: 0,
        lastError: null,
        sentAt: null,
        createdAt: expect.any(Date) as Date,
      });
    });
  });

  // Proves that the rows the tests below start from are fine before one value is broken.
  it.each(Object.keys(validRows))('%s: the plain SQL row is accepted', async (table) => {
    await withRollback(database.db, async (tx) => {
      const result = await tx.execute(insertRow(table, validRow(table, await addRefs(tx))));
      expect(result.rowCount).toBe(1);
    });
  });

  it.each([
    ['users', 'locale', ['ar', 'en']],
    ['sign_up_attempts', 'locale', ['ar', 'en']],
    ['password_reset_attempts', 'locale', ['ar', 'en']],
    ['verification_codes', 'purpose', ['new_device', 'password_reset', 'sign_up']],
    ['emails', 'status', ['pending', 'sent', 'failed']],
    ['user_specialties', 'specialty', ['frontend', 'backend', 'database', 'mobile']],
    ['memberships', 'role', ['ceo', 'employee']],
  ])('%s.%s accepts every value in the ERD', async (table, column, values) => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      for (const [n, value] of values.entries()) {
        const row = { ...validRow(table, refs), [column]: value };
        if (table === 'users') Object.assign(row, { email: `user${String(n)}@example.com` });
        if (table.endsWith('_attempts')) Object.assign(row, { token_hash: `hash ${String(n)}` });
        // One person can be an active member only once, so each value gets its own company.
        if (table === 'memberships') Object.assign(row, { tenant_id: await addCompany(tx) });
        if (value === 'sign_up') {
          Object.assign(row, { user_id: null, sign_up_attempt_id: refs.attemptId });
        }
        if (value === 'password_reset') {
          Object.assign(row, { user_id: null, password_reset_attempt_id: refs.resetAttemptId });
        }
        const result = await tx.execute(insertRow(table, row));
        expect(result.rowCount).toBe(1);
      }
    });
  });
});

describe('PostgreSQL refuses', () => {
  it('the same email in another letter case', async () => {
    await withRollback(database.db, async (tx) => {
      await addUser(tx, 'sara@example.com');
      const row = { ...validRow('users', NO_REFS), email: 'SARA@Example.com' };

      expect(await refusal(tx, insertRow('users', row))).toMatchObject({
        code: '23505',
        constraint: 'users_email_lower_unique',
      });
    });
  });

  it.each([
    'sessions',
    'trusted_devices',
    'sign_up_attempts',
    'sign_in_attempts',
    'password_reset_attempts',
  ])('%s: a repeated token_hash', async (table) => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      await tx.execute(insertRow(table, validRow(table, refs)));

      expect(await refusal(tx, insertRow(table, validRow(table, refs)))).toMatchObject({
        code: '23505',
        constraint: `${table}_token_hash_unique`,
      });
    });
  });

  it('user_specialties: the same specialty twice for one person', async () => {
    await withRollback(database.db, async (tx) => {
      const statement = insertRow(
        'user_specialties',
        validRow('user_specialties', await addRefs(tx)),
      );
      await tx.execute(statement);

      expect(await refusal(tx, statement)).toMatchObject({
        code: '23505',
        constraint: 'user_specialties_pk',
      });
    });
  });

  it('memberships: a second active one in the same company', async () => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      await tx.execute(insertRow('memberships', validRow('memberships', refs)));
      const again = { ...validRow('memberships', refs), role: 'ceo' };

      expect(await refusal(tx, insertRow('memberships', again))).toMatchObject({
        code: '23505',
        constraint: 'memberships_tenant_id_user_id_active_unique',
      });
    });
  });

  it('an unknown company, and deleting one that is still used', async () => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      const unknown = { ...refs, companyId: randomUUID() };
      const member = { code: '23503', constraint: 'memberships_tenant_id_companies_id_fk' };
      const last = { code: '23503', constraint: 'users_last_company_id_companies_id_fk' };
      const insert = (from: Refs) => insertRow('memberships', validRow('memberships', from));
      const open = (from: Refs) => sql`update users set last_company_id = ${from.companyId}`;
      const deletion = sql`delete from companies where id = ${refs.companyId}`;

      expect(await refusal(tx, insert(unknown))).toMatchObject(member);
      expect(await refusal(tx, open(unknown))).toMatchObject(last);

      await tx.execute(open(refs));
      expect(await refusal(tx, deletion)).toMatchObject(last);
      await tx.execute(sql`update users set last_company_id = null`);
      await tx.execute(insert(refs));
      expect(await refusal(tx, deletion)).toMatchObject(member);
    });
  });

  it.each([
    ['users', 'locale', 'fr'],
    ['sign_up_attempts', 'locale', 'fr'],
    ['password_reset_attempts', 'locale', 'fr'],
    ['verification_codes', 'purpose', 'other'],
    ['emails', 'status', 'lost'],
    // A role in a team, not in the company.
    ['memberships', 'role', 'scrum_master'],
    // A task can be general (D36), a person cannot.
    ['user_specialties', 'specialty', 'general'],
    // Only a shortcut in the page (D35).
    ['user_specialties', 'specialty', 'fullstack'],
  ])('%s.%s = %j', async (table, column, value) => {
    await withRollback(database.db, async (tx) => {
      const row: Row = { ...validRow(table, await addRefs(tx)), [column]: value };
      // An unknown purpose has no owner. With one, the owner check would refuse the row first.
      if (column === 'purpose') row.user_id = null;

      expect(await refusal(tx, insertRow(table, row))).toMatchObject({
        code: '23514',
        constraint: `${table}_${column}_check`,
      });
    });
  });

  it.each([
    // The owner that each purpose must have is left out, so every other combination is here.
    ['sign_up', []],
    ['sign_up', ['user']],
    ['sign_up', ['reset']],
    ['sign_up', ['signUp', 'user']],
    ['sign_up', ['signUp', 'reset']],
    ['new_device', []],
    ['new_device', ['signUp']],
    ['new_device', ['reset']],
    ['new_device', ['user', 'signUp']],
    ['new_device', ['user', 'reset']],
    ['password_reset', []],
    ['password_reset', ['user']],
    ['password_reset', ['signUp']],
    ['password_reset', ['reset', 'user']],
    ['password_reset', ['reset', 'signUp']],
  ] as const)('verification_codes: a %s code that belongs to %j', async (purpose, owners) => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      const has = (owner: string) => owners.some((one) => one === owner);
      const row: Row = {
        ...validRow('verification_codes', refs),
        purpose,
        user_id: has('user') ? refs.userId : null,
        sign_up_attempt_id: has('signUp') ? refs.attemptId : null,
        password_reset_attempt_id: has('reset') ? refs.resetAttemptId : null,
      };

      expect(await refusal(tx, insertRow('verification_codes', row))).toMatchObject({
        code: '23514',
        constraint: 'verification_codes_owner_check',
      });
    });
  });

  // The columns of a valid row are exactly the required ones without a default. `id` is among
  // them, which also shows that the database does not create ids itself.
  // Except verification_codes.user_id, which the owner check above covers.
  const required = Object.entries(validRows)
    .flatMap(([table, make]) =>
      Object.keys(make(NO_REFS)).map((column) => [table, column] as const),
    )
    .filter(([table, column]) => table !== 'verification_codes' || column !== 'user_id');
  it.each(required)('%s without %s', async (table, column) => {
    await withRollback(database.db, async (tx) => {
      const row = validRow(table, await addRefs(tx));
      const others = Object.fromEntries(Object.entries(row).filter(([name]) => name !== column));

      expect(await refusal(tx, insertRow(table, others))).toMatchObject({
        code: '23502',
        table,
        column,
      });
    });
  });

  const children = [
    'memberships',
    'user_specialties',
    'sessions',
    'trusted_devices',
    'sign_in_attempts',
    'verification_codes',
  ];

  it.each(children)('%s: an unknown user_id', async (table) => {
    await withRollback(database.db, async (tx) => {
      const refs = { ...(await addRefs(tx)), userId: randomUUID() };
      expect(await refusal(tx, insertRow(table, validRow(table, refs)))).toMatchObject({
        code: '23503',
        constraint: `${table}_user_id_users_id_fk`,
      });
    });
  });

  it('verification_codes: an unknown email_id', async () => {
    await withRollback(database.db, async (tx) => {
      const refs = { ...(await addRefs(tx)), emailId: randomUUID() };
      const statement = insertRow('verification_codes', validRow('verification_codes', refs));

      expect(await refusal(tx, statement)).toMatchObject({
        code: '23503',
        constraint: 'verification_codes_email_id_emails_id_fk',
      });
    });
  });

  it.each([
    ['sign_up', 'sign_up_attempts', 'verification_codes_sign_up_attempt_id_sign_up_attempts_id_fk'],
    [
      'password_reset',
      'password_reset_attempts',
      'verification_codes_password_reset_attempt_id_fk',
    ],
  ])(
    'verification_codes: an unknown %s attempt, and deleting one with a code',
    async (...names) => {
      const [purpose, table, constraint] = names;
      await withRollback(database.db, async (tx) => {
        const refs = await addRefs(tx);
        const attemptId = purpose === 'sign_up' ? refs.attemptId : refs.resetAttemptId;
        const column = `${purpose}_attempt_id`;
        const row = {
          ...validRow('verification_codes', refs),
          purpose,
          user_id: null,
          [column]: attemptId,
        };
        const expected = { code: '23503', constraint };

        const unknown = { ...row, [column]: randomUUID() };
        expect(await refusal(tx, insertRow('verification_codes', unknown))).toMatchObject(expected);

        await tx.execute(insertRow('verification_codes', row));
        const deletion = sql`delete from ${sql.identifier(table)} where id = ${attemptId}`;
        expect(await refusal(tx, deletion)).toMatchObject(expected);
      });
    },
  );

  it.each(children)('deleting a user who still has a row in %s', async (table) => {
    await withRollback(database.db, async (tx) => {
      const refs = await addRefs(tx);
      const { userId } = refs;
      await tx.execute(insertRow(table, validRow(table, refs)));

      expect(await refusal(tx, sql`delete from users where id = ${userId}`)).toMatchObject({
        code: '23503',
        constraint: `${table}_user_id_users_id_fk`,
      });
      expect(await tx.select().from(users).where(eq(users.id, userId))).toHaveLength(1);
    });
  });
});

describe('tenant isolation (D9)', () => {
  // Tables that belong to a person or to the platform, as in docs/diagrams/erd.md. Every other
  // table belongs to a company. Add a table here only when the ERD says that it has no tenant_id.
  const WITHOUT_TENANT = [
    'companies',
    'emails',
    'password_reset_attempts',
    'sessions',
    'sign_in_attempts',
    'sign_up_attempts',
    'trusted_devices',
    'user_specialties',
    'users',
    'verification_codes',
  ];

  it('every other table has a required tenant_id that points to companies', async () => {
    await withRollback(database.db, async (tx) => {
      // Asks PostgreSQL and not schema.ts, so nothing can be missing from the list.
      const { rows } = await tx.execute<{ table: string; protected: boolean }>(sql`
        select c.relname as "table", exists (
          select 1 from pg_attribute a
          join pg_constraint f on f.conrelid = c.oid and f.contype = 'f'
            and f.conkey = array[a.attnum] and f.confrelid = 'public.companies'::regclass
          where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnotnull
        ) as "protected"
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        order by c.relname`);

      const unprotected = rows.filter((row) => !row.protected).map((row) => row.table);
      expect(unprotected).toEqual(WITHOUT_TENANT);
      expect(rows.map((row) => row.table)).toContain('memberships');
    });
  });
});
