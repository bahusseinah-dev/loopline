import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  createDatabaseIfMissing,
  databaseUrl,
  readOrCreateSecret,
  StartError,
} from './docker-setup.ts';

describe('readOrCreateSecret', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'loopline-'));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true });
  });

  it('writes a new secret once, which only this user can read, and keeps it', async () => {
    const file = path.join(folder, 'secret');
    const first = await readOrCreateSecret(file);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    expect(await readOrCreateSecret(file)).toBe(first);
    expect(await readFile(file, 'utf8')).toBe(first);
    expect(await readOrCreateSecret(path.join(folder, 'other'))).not.toBe(first);
  });

  it('fails when the folder is missing', async () => {
    await expect(readOrCreateSecret(path.join(folder, 'no', 'secret'))).rejects.toThrow('ENOENT');
  });
});

describe('databaseUrl', () => {
  it('keeps a login with special characters whole', () => {
    const login = { user: 'a@b', password: 'p@s:s/w%23?#' };
    const { user, password, host, port, database } = new Client(
      databaseUrl({ ...login, host: 'db:5432', database: 'app' }),
    );
    expect({ user, password }).toEqual(login);
    expect({ host, port, database }).toEqual({ host: 'db', port: 5432, database: 'app' });
  });
});

describe('createDatabaseIfMissing', () => {
  const at = (change: (url: URL) => void) => {
    const url = new URL(inject('testDatabaseUrl'));
    change(url);
    return url.href;
  };

  it('creates the database, and leaves one that exists alone', async () => {
    const name = `docker_${randomBytes(4).toString('hex')}_test`;
    const url = at((to) => (to.pathname = `/${name}`));
    const admin = new Client(at((to) => (to.pathname = '/postgres')));
    await admin.connect();
    try {
      await createDatabaseIfMissing(url);
      const client = new Client(url);
      await client.connect();
      await client.query('create table kept (id int)');
      await client.end();

      await createDatabaseIfMissing(url);
      const again = new Client(url);
      await again.connect();
      expect((await again.query('select * from kept')).rowCount).toBe(0);
      await again.end();
    } finally {
      await admin.query(`drop database if exists "${name}" with (force)`);
      await admin.end();
    }
  });

  it('says that the login is wrong, without the password', async () => {
    const url = at((to) => (to.password = 'not-the-password'));
    const error = await createDatabaseIfMissing(url).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(StartError);
    expect(String(error)).toContain('refused the login (28P01)');
    expect(String(error)).not.toContain('not-the-password');
  });

  it('gives up when PostgreSQL never answers', async () => {
    // Port 1: nothing listens there.
    const url = at((to) => (to.port = '1'));
    await expect(createDatabaseIfMissing(url, { waitMs: 100 })).rejects.toThrow(
      'PostgreSQL does not answer (ECONNREFUSED).',
    );
  });

  it('refuses a name that could change the command', async () => {
    const url = at((to) => (to.pathname = '/a"b'));
    await expect(createDatabaseIfMissing(url)).rejects.toThrow('not allowed');
  });
});
