import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

const CONNECT_TIMEOUT_MS = 2_000;
const HEALTH_QUERY_TIMEOUT_MS = 2_000;

export type Db = NodePgDatabase<typeof schema>;

// The transaction object Drizzle hands to a callback. It has the same query methods as `db`.
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type Database = {
  db: Db;
  pool: Pool;
  /** Rejects when the database does not answer in time. */
  check: () => Promise<void>;
  close: () => Promise<void>;
};

// Call this once per process: the pool inside is the app's only way to the database.
// No connection is opened until the first query, so the server can start before the database.
export function createDatabase(options: {
  url: string;
  onIdleError: (error: Error) => void;
}): Database {
  const pool = new Pool({
    connectionString: options.url,
    // Without this a request would wait forever when the database is unreachable.
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  // An idle connection can break too (database restarted). With no listener, Node would crash.
  pool.on('error', options.onIdleError);

  const healthQuery = { text: 'select 1', query_timeout: HEALTH_QUERY_TIMEOUT_MS };

  return {
    db: drizzle({ client: pool, schema }),
    pool,
    check: async () => {
      await pool.query(healthQuery);
    },
    close: () => pool.end(),
  };
}
