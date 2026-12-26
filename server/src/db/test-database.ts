import { sql } from 'drizzle-orm';
import type { Pool, PoolClient } from 'pg';
import { inject } from 'vitest';
import { createDatabase, type Database, type Db } from './client.ts';
import { assertConnectedToTestDatabase } from './test-guard.ts';

// The transaction object Drizzle hands to a callback. It has the same query methods as `db`.
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Test files run at the same time against one database. Rollback tests share this lock; a test
// that commits takes it alone, so its rows and its cleaning never meet another test.
const TEST_LOCK = 4_040_404;

class Rollback extends Error {}

export function openTestDatabase(): Database {
  return createDatabase({
    url: inject('testDatabaseUrl'),
    onIdleError: (error) => {
      throw error;
    },
  });
}

/** The default for database tests: everything `run` writes is undone, pass or fail. */
export async function withRollback(db: Db, run: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const result = await tx.execute<{ name: string }>(sql`select current_database() as name`);
      assertConnectedToTestDatabase(result.rows[0]?.name);
      await tx.execute(sql`select pg_advisory_xact_lock_shared(${TEST_LOCK})`);
      await run(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

/** Empties every table in `public`. Refuses unless the open connection is on a test database. */
async function cleanTestDatabase(client: PoolClient): Promise<void> {
  // The migrations table lives in the `drizzle` schema, so it is not touched.
  const tables = await client.query<{ name: string }>(
    `select format('%I.%I', schemaname, tablename) as name
       from pg_tables where schemaname = 'public'`,
  );
  if (tables.rows.length === 0) return;
  const names = tables.rows.map((row) => row.name).join(', ');
  await client.query(`truncate table ${names} restart identity cascade`);
}

/**
 * For tests that need real commits, such as two connections racing for one row (G13).
 * Cleans the database before and after `run`, and keeps other database tests out meanwhile.
 *
 * Cleaning also empties rows added by migrations. When `task_statuses` arrives, its rows must be
 * kept or put back here.
 */
export async function withCommits(pool: Pool, run: () => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ name: string }>('select current_database() as name');
    assertConnectedToTestDatabase(result.rows[0]?.name);

    await client.query('select pg_advisory_lock($1)', [TEST_LOCK]);
    try {
      await cleanTestDatabase(client);
      try {
        await run();
      } finally {
        await cleanTestDatabase(client);
      }
    } finally {
      await client.query('select pg_advisory_unlock($1)', [TEST_LOCK]);
    }
  } finally {
    client.release();
  }
}
