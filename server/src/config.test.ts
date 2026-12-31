import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadDatabaseUrl, loadEmailConfig } from './config.ts';

const DATABASE_URL = 'postgres://user:pass@localhost:5433/app';
const EMAIL = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Loopline <no-reply@loopline.test>',
};
// Made up for this file. Tests never read the real one from .env.
const VERIFICATION_CODE_SECRET = 'fake-secret-for-tests-only-0123456789';
const APP_URL = 'http://localhost:5173';
const REQUIRED = { DATABASE_URL, VERIFICATION_CODE_SECRET, APP_URL, ...EMAIL };
const emailConfig = {
  smtpHost: '127.0.0.1',
  smtpPort: 1025,
  emailFrom: 'Loopline <no-reply@loopline.test>',
};

describe('loadConfig', () => {
  it('reads valid values and converts the port to a number', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      TRUST_PROXY_HOPS: '1',
      LOG_LEVEL: 'warn',
      ...REQUIRED,
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      trustProxyHops: 1,
      logLevel: 'warn',
      databaseUrl: DATABASE_URL,
      verificationCodeSecret: VERIFICATION_CODE_SECRET,
      appUrl: APP_URL,
      ...emailConfig,
    });
  });

  it('uses defaults for the optional values', () => {
    expect(loadConfig({ NODE_ENV: 'development', ...REQUIRED })).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      trustProxyHops: 0,
      logLevel: 'info',
      databaseUrl: DATABASE_URL,
      verificationCodeSecret: VERIFICATION_CODE_SECRET,
      appUrl: APP_URL,
      ...emailConfig,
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

  it.each(['SMTP_HOST', 'SMTP_PORT', 'EMAIL_FROM'])('requires %s', (name) => {
    expect(() => loadEmailConfig({ ...EMAIL, [name]: undefined })).toThrow(new RegExp(name));
  });

  it.each(['Loopline', 'Loopline <no-at-sign>', 'a@example.com, b@example.com', 'A\nB <a@b.c>'])(
    'rejects %j as EMAIL_FROM',
    (from) => {
      expect(() => loadEmailConfig({ ...EMAIL, EMAIL_FROM: from })).toThrow(/EMAIL_FROM/);
    },
  );

  it.each([undefined, '', 'only-31-characters-long-1234567'])(
    'refuses a missing or short VERIFICATION_CODE_SECRET without printing it (%#)',
    (secret) => {
      let message = '';
      try {
        loadConfig({
          NODE_ENV: 'development',
          ...REQUIRED,
          VERIFICATION_CODE_SECRET: secret,
        });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('VERIFICATION_CODE_SECRET');
      expect(message).not.toContain('only-31');
    },
  );

  it.each([
    ['http://localhost:5173', 'http://localhost:5173'],
    ['https://loopline.example/', 'https://loopline.example'],
    // As in Docker with APP_PORT=80.
    ['http://localhost:80', 'http://localhost'],
  ])('reads %j as APP_URL %j', (url, appUrl) => {
    const config = loadConfig({ NODE_ENV: 'production', ...REQUIRED, APP_URL: url });
    expect(config.appUrl).toBe(appUrl);
  });

  it.each([
    undefined,
    '',
    'localhost:5173',
    'ftp://loopline.example',
    'javascript:alert(1)',
    'https://loopline.example/app',
    'https://loopline.example/?a=1',
    'https://loopline.example/#a',
    'https://user:hunter2@loopline.example',
  ])('refuses %j as APP_URL without printing it', (url) => {
    const load = () => loadConfig({ NODE_ENV: 'production', ...REQUIRED, APP_URL: url });
    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/APP_URL/);
    expect(load).not.toThrow(/hunter2/);
  });

  it.each(['true', '-1', '1.5', '6'])('refuses %j as TRUST_PROXY_HOPS', (hops) => {
    const env = { NODE_ENV: 'production', ...REQUIRED, TRUST_PROXY_HOPS: hops };
    expect(() => loadConfig(env)).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('accepts a secret of exactly 32 characters', () => {
    const secret = 'x'.repeat(32);
    const config = loadConfig({
      NODE_ENV: 'development',
      ...REQUIRED,
      VERIFICATION_CODE_SECRET: secret,
    });
    expect(config.verificationCodeSecret).toBe(secret);
  });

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
