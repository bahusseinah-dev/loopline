import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SERVER = fileURLToPath(new URL('../index.ts', import.meta.url));

/** Refuses to load the packages of the page, as if they were not installed. */
const WITHOUT_PACKAGES = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from 'node:module';
  registerHooks({
    resolve(name, context, next) {
      if (/swagger-ui|zod-to-openapi/.test(name)) throw new Error('package of the page loaded');
      return next(name, context);
    },
  });
`)}`;

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** Starts the real server. None of these requests needs its database or its mail server. */
async function startServer(nodeEnv: string, nodeOptions: string[] = []) {
  const port = await freePort();
  const child = spawn(process.execPath, [...nodeOptions, SERVER], {
    env: {
      NODE_ENV: nodeEnv,
      PORT: String(port),
      DATABASE_URL: 'postgres://nobody:none@127.0.0.1:1/none',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '1',
      EMAIL_FROM: 'test@example.com',
      APP_URL: 'http://localhost:5173',
      VERIFICATION_CODE_SECRET: 'only-for-this-test'.repeat(2),
    },
  });
  let output = '';
  const ended = once(child, 'exit');
  const started = new Promise<boolean>((resolve) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('server started')) resolve(true);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    void ended.then(() => {
      resolve(false);
    });
  });
  return {
    started: await started,
    output: () => output,
    get: (path: string) => fetch(`http://127.0.0.1:${String(port)}${path}`),
    stop: async () => {
      child.kill();
      await ended;
    },
  };
}

describe('the page of the documentation', () => {
  it('exists in development', async () => {
    const server = await startServer('development');
    try {
      expect((await server.get('/api/docs/')).status).toBe(200);
      expect((await server.get('/api/docs/openapi.json')).status).toBe(200);
    } finally {
      await server.stop();
    }
  });

  it('does not exist in production, and its packages are not loaded', async () => {
    const server = await startServer('production', ['--import', WITHOUT_PACKAGES]);
    try {
      expect(server.started, server.output()).toBe(true);
      for (const path of ['/api/docs', '/api/docs/', '/api/docs/openapi.json']) {
        const answer = await server.get(path);
        expect(answer.status).toBe(404);
        expect(await answer.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
      }
    } finally {
      await server.stop();
    }
  });

  // Shows that the test above would notice it.
  it('needs its packages in development', async () => {
    const server = await startServer('development', ['--import', WITHOUT_PACKAGES]);
    await server.stop();

    expect(server.started).toBe(false);
    expect(server.output()).toContain('package of the page loaded');
  });
});
