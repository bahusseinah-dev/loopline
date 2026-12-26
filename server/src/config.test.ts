import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.ts';

describe('loadConfig', () => {
  it('reads valid values and converts the port to a number', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '8080',
      LOG_LEVEL: 'warn',
    });

    expect(config).toEqual({
      nodeEnv: 'production',
      host: '0.0.0.0',
      port: 8080,
      logLevel: 'warn',
    });
  });

  it('uses defaults for the optional values', () => {
    expect(loadConfig({ NODE_ENV: 'development' })).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      logLevel: 'info',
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
