import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import { createDatabase } from './client.ts';
import { runMigrations } from './run-migrations.ts';
import { testDatabaseName } from './test-guard.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
    /** Where the tests reach Mailpit. Used by smtp-sender.test.ts only. */
    mailpit: { host: string; smtpPort: number; uiPort: number };
  }
}

const ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));

// Takes only the names listed here, so the tests never even see DATABASE_URL from the file.
function readSetting(
  name: 'TEST_DATABASE_URL' | 'SMTP_PORT' | 'MAILPIT_UI_PORT',
): string | undefined {
  const fromFile = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
  return process.env[name] ?? fromFile[name];
}

function readTestUrl(): string {
  const url = readSetting('TEST_DATABASE_URL');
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

async function createIfMissing(url: string, name: string): Promise<void> {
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
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    // Safe to put in the text: testDatabaseName only lets a-z, 0-9 and _ through.
    if (found.rowCount === 0) await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
}

// Vitest runs this once, before any test file.
export default async function setup(project: TestProject): Promise<void> {
  const url = readTestUrl();
  const name = testDatabaseName(url); // before any connection

  await createIfMissing(url, name);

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

  project.provide('testDatabaseUrl', url);
  project.provide('mailpit', {
    // Always this machine. SMTP_HOST is ignored, so a test can never reach a real mail server.
    host: '127.0.0.1',
    // The same defaults as compose.yaml.
    smtpPort: Number(readSetting('SMTP_PORT') ?? 1025),
    uiPort: Number(readSetting('MAILPIT_UI_PORT') ?? 8025),
  });
}
