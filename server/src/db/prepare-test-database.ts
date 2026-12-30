import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { Client } from 'pg';
import { createDatabase } from './client.ts';
import { runMigrations } from './run-migrations.ts';
import { testDatabaseName } from './test-guard.ts';

const ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));

/** Takes only the names listed here, so the tests never even see DATABASE_URL from the file. */
export function readTestSetting(
  name: 'TEST_DATABASE_URL' | 'SMTP_PORT' | 'MAILPIT_UI_PORT',
): string | undefined {
  const fromFile = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
  return process.env[name] ?? fromFile[name];
}

export function readTestUrl(): string {
  const url = readTestSetting('TEST_DATABASE_URL');
  if (url === undefined || url === '') {
    throw new Error('TEST_DATABASE_URL is not set. Copy it from .env.example to .env.');
  }
  return url;
}

function explain(error: unknown): Error {
  const code = (error as { code?: unknown } | null)?.code;
  const reason = typeof code === 'string' ? code : 'no answer';
  if (reason.startsWith('28')) {
    return new Error(
      `PostgreSQL refused the login (${reason}). Check the user and password in TEST_DATABASE_URL.`,
    );
  }
  return new Error(
    `Cannot reach the test database (${reason}). Is Docker running? Start it with: docker compose up -d`,
  );
}

async function createDatabaseIfMissing(url: string, name: string, empty: boolean): Promise<void> {
  // CREATE DATABASE has to be sent from another database; `postgres` always exists.
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const client = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 5_000 });

  try {
    await client.connect();
  } catch (error) {
    throw explain(error);
  }
  try {
    // The name is safe to put in the text: testDatabaseName only lets a-z, 0-9 and _ through.
    // FORCE closes connections that a crashed run left open.
    if (empty) await client.query(`drop database if exists "${name}" with (force)`);
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
}

/**
 * Creates the database if it is missing, and applies the migrations. With `empty`, it is deleted
 * and created again. Refuses a database whose name does not end in "_test".
 */
export async function prepareTestDatabase(url: string, { empty = false } = {}): Promise<void> {
  const name = testDatabaseName(url); // before any connection
  await createDatabaseIfMissing(url, name, empty);

  const database = createDatabase({
    url,
    onIdleError: (error) => {
      throw error;
    },
  });
  try {
    await runMigrations(database.db);
  } finally {
    await database.close();
  }
}
