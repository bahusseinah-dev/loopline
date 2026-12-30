import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createMemoryLogger } from '../test-utils.ts';
import type { Database } from './client.ts';
import { openTestDatabase, withCommits, withRollback, type Tx } from './test-database.ts';
import { NotATestDatabaseError, testDatabaseName } from './test-guard.ts';

// Lives only in this file, so it never reaches a migration.
const notes = pgTable('test_notes', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull().unique('test_notes_email_unique'),
});

// PostgreSQL can roll back CREATE TABLE too, so the table disappears with the test.
async function createNotes(tx: Tx): Promise<void> {
  await tx.execute(sql`
    create table test_notes (
      id uuid primary key,
      email text not null constraint test_notes_email_unique unique
    )`);
}

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

async function notesTableExists(): Promise<boolean> {
  const result = await database.pool.query<{ found: boolean }>(
    `select to_regclass('public.test_notes') is not null as found`,
  );
  return result.rows[0]?.found === true;
}

describe('test database name guard', () => {
  it('accepts a name that ends in _test', () => {
    expect(testDatabaseName('postgres://u:p@localhost:5433/loopline_test')).toBe('loopline_test');
  });

  it.each(['loopline', 'loopline_test_old', 'test', '', 'x";drop_test'])(
    'refuses %j without printing the URL',
    (name) => {
      const run = () => testDatabaseName(`postgres://u:hunter2@localhost:5433/${name}`);
      expect(run).toThrow(NotATestDatabaseError);
      expect(run).not.toThrow(/hunter2/);
    },
  );
});

describe('withRollback', () => {
  // Two identical tests: the second one only passes if the first left nothing behind.
  it.each(['first', 'second'])('writes and reads real rows (%s run)', async () => {
    await withRollback(database.db, async (tx) => {
      await createNotes(tx);
      const id = randomUUID();
      await tx.insert(notes).values({ id, email: 'a@example.com' });

      expect(await tx.select().from(notes).where(eq(notes.id, id))).toEqual([
        { id, email: 'a@example.com' },
      ]);
    });

    expect(await notesTableExists()).toBe(false);
  });

  it('passes a failure on, and still rolls back', async () => {
    const failing = withRollback(database.db, async (tx) => {
      await createNotes(tx);
      throw new Error('assertion failed');
    });

    await expect(failing).rejects.toThrow('assertion failed');
    expect(await notesTableExists()).toBe(false);
  });
});

describe('withCommits', () => {
  it('shows committed rows to a second connection, then leaves the tables empty', async () => {
    const other = openTestDatabase();
    try {
      await withCommits(database.pool, async () => {
        await database.pool.query('drop table if exists test_commits');
        await database.pool.query('create table test_commits (id int primary key)');
        await database.pool.query('insert into test_commits values (1), (2)');

        const seen = await other.pool.query('select id from test_commits order by id');
        expect(seen.rows).toEqual([{ id: 1 }, { id: 2 }]);
      });

      const left = await other.pool.query('select id from test_commits');
      expect(left.rows).toEqual([]);
    } finally {
      // Under the lock too: another test may be emptying every table, this one included.
      await withCommits(database.pool, async () => {
        await database.pool.query('drop table if exists test_commits');
      });
      await other.close();
    }
  });

  it('refuses a connection that is not on a test database', async () => {
    const url = new URL(inject('testDatabaseUrl'));
    url.pathname = '/postgres';
    const pool = new Pool({ connectionString: url.href });
    let ran = false;
    try {
      await expect(
        withCommits(pool, () => {
          ran = true;
          return Promise.resolve();
        }),
      ).rejects.toThrow(NotATestDatabaseError);
      expect(ran).toBe(false);
    } finally {
      await pool.end();
    }
  });
});

describe('database errors in the log', () => {
  async function logFailure(query: (tx: Tx) => Promise<unknown>): Promise<{
    raw: string;
    err: Record<string, unknown>;
    caught: unknown;
  }> {
    const { logger, lines } = createMemoryLogger();
    let caught: unknown;
    await withRollback(database.db, async (tx) => {
      await createNotes(tx);
      try {
        // A nested transaction, so the failure does not end the outer one.
        await tx.transaction(query);
      } catch (error) {
        caught = error;
      }
    });
    expect(caught).toBeInstanceOf(Error);
    // Wrapped once more, as a service might do.
    logger.error({ err: caught }, 'direct');
    logger.error({ err: new Error('outer', { cause: caught }) }, 'wrapped');
    return {
      raw: JSON.stringify(lines()),
      err: lines()[0]?.err as Record<string, unknown>,
      caught,
    };
  }

  it('unique violation: keeps code and constraint, drops the values', async () => {
    const email = 'private.person@example.com';
    const { raw, err, caught } = await logFailure(async (tx) => {
      await tx.insert(notes).values({ id: randomUUID(), email });
      await tx.insert(notes).values({ id: randomUUID(), email });
    });

    // The error itself does hold the email, so the checks below prove that it was removed.
    expect((caught as { cause: { detail: string } }).cause.detail).toContain(email);
    expect(raw).not.toContain(email);
    expect(raw).not.toContain('already exists'); // PostgreSQL's `detail`
    expect(err).toMatchObject({
      sqlState: '23505',
      constraint: 'test_notes_email_unique',
      table: 'test_notes',
    });
    expect(err.message).toContain('insert into "test_notes"');
    expect(err.stack).toContain('    at ');
  });

  it('invalid value: PostgreSQL quotes it in the message, so the message is hidden', async () => {
    const { raw, err } = await logFailure((tx) =>
      tx.select().from(notes).where(eq(notes.id, 'private-value')),
    );

    expect(raw).not.toContain('private-value');
    expect(err.sqlState).toBe('22P02');
  });
});

describe('database check', () => {
  it('passes on a real database and fails on one that does not answer', async () => {
    await expect(database.check()).resolves.toBeUndefined();

    const closed = openTestDatabase();
    await closed.close();
    await expect(closed.check()).rejects.toThrow();
  });
});
