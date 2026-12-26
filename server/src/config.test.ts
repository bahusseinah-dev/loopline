import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadDatabaseUrl } from './config.ts';

const DATABASE_URL = 'postgres://user:pass@localhost:5433/app';

describe('loadConfig', () => {
  it('reads valid values and converts the port to a number', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      LOG_LEVEL: 'warn',
      DATABASE_URL,
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      logLevel: 'warn',
      databaseUrl: DATABASE_URL,
    });
  });

  it('uses defaults for the optional values', () => {
    expect(loadConfig({ NODE_ENV: 'development', DATABASE_URL })).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      logLevel: 'info',
      databaseUrl: DATABASE_URL,
    });
  });

  it('fails when NODE_ENV is missing and names the variable', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/NODE_ENV/);
  });

  it('lists every wrong variable at once', () => {
    expect(() => loadConfig({ NODE_ENV: 'development', PORT: '70000', LOG_LEVEL: 'loud' })).toThrow(
      /PORT[\s\S]*LOG_LEVEL/,
    );
  });

  it.each([undefined, '', 'not a url', 'mysql://user:hunter2@localhost/app'])(
    'rejects a missing or non-PostgreSQL DATABASE_URL without printing it (%#)',
    (url) => {
      let message = '';
      try {
        loadDatabaseUrl({ DATABASE_URL: url });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('DATABASE_URL');
      expect(message).not.toContain('hunter2');
      expect(message).not.toContain('not a url');
    },
  );

  it('never puts the wrong value in the message', () => {
    const secretLooking = 'hunter2-super-secret';
    let message = '';
    try {
      loadConfig({ NODE_ENV: secretLooking, PORT: secretLooking, LOG_LEVEL: secretLooking });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('NODE_ENV');
    expect(message).not.toContain(secretLooking);
  });
});
