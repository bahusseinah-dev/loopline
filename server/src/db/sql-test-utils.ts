import { sql, type SQL } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import type { Tx } from './test-database.ts';

export type Row = Record<string, unknown>;

/** Plain SQL on purpose: it skips Drizzle's types and defaults, so only PostgreSQL can refuse. */
export function insertRow(table: string, row: Row): SQL {
  const columns = Object.keys(row).map((name) => sql.identifier(name));
  const values = Object.values(row).map((value) => sql`${value}`);
  return sql`insert into ${sql.identifier(table)} (${sql.join(columns, sql`, `)})
    values (${sql.join(values, sql`, `)})`;
}

/** Runs a statement that must fail, and returns what PostgreSQL said about it. */
export async function refusal(tx: Tx, statement: SQL): Promise<DatabaseError> {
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
