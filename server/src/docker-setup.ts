import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { databaseErrorReason } from './db/errors.ts';

// The steps of docker-start.ts, in a file of their own so tests can run them.

/** Its message is safe to show: it never holds a value from the environment. */
export class StartError extends Error {
  override name = 'StartError';
}

/** The secret in this file. The first run writes it, and later runs read the same one. */
export async function readOrCreateSecret(file: string): Promise<string> {
  try {
    // Only this user may read it. `wx` never replaces a file that exists.
    await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return readFile(file, 'utf8');
}

/** The password may hold any character, so it cannot simply be put into the text of a URL. */
export function databaseUrl(options: {
  host: string;
  user: string;
  password: string;
  database: string;
}): string {
  const { host, user, password, database } = options;
  const login = `${encodeURIComponent(user)}:${encodeURIComponent(password)}`;
  return `postgres://${login}@${host}/${database}`;
}

/**
 * Creates the database of `url` when it is missing. Waits for PostgreSQL first: on its very first
 * start its health check can already pass while it does not listen on the network yet.
 */
export async function createDatabaseIfMissing(
  url: string,
  { waitMs = 60_000 }: { waitMs?: number } = {},
): Promise<void> {
  const name = new URL(url).pathname.slice(1);
  // CREATE DATABASE takes no parameters, so the name goes into the text.
  if (!/^[a-z0-9_]+$/.test(name)) throw new StartError('The database name is not allowed.');
  // It has to be sent from another database; `postgres` always exists.
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';

  const client = await connect(adminUrl.href, Date.now() + waitMs);
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
}

async function connect(url: string, until: number): Promise<Client> {
  for (;;) {
    // A client that failed once cannot be used again.
    const client = new Client({ connectionString: url, connectionTimeoutMillis: 2_000 });
    try {
      await client.connect();
      return client;
    } catch (error) {
      const reason = databaseErrorReason(error);
      // Waiting does not help against a wrong login.
      if (reason.startsWith('28')) {
        throw new StartError(
          `PostgreSQL refused the login (${reason}). Its password was set when its data was first created, so check POSTGRES_USER and POSTGRES_PASSWORD in .env.`,
        );
      }
      if (Date.now() >= until) throw new StartError(`PostgreSQL does not answer (${reason}).`);
      await sleep(500);
    }
  }
}
