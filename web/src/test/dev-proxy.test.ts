// @vitest-environment node
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { expect, it, vi } from 'vitest';

// The server refuses a request whose Origin is not its Host (decision 140). In development Vite
// stands between the two, so it has to pass on the Host that the browser used.
// X-Forwarded-For is for the browser tests: each uses its own address there (decision 141).
it('passes the headers that the API decides by on to it', async () => {
  const api = createHttpServer((req, res) => {
    const { host, origin, 'sec-fetch-site': site, 'x-forwarded-for': address } = req.headers;
    res.end(JSON.stringify({ host, origin, site, address }));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  // The real config reads the API's port from here.
  vi.stubEnv('PORT', String((api.address() as AddressInfo).port));

  const vite = await createViteServer({
    configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
    root: fileURLToPath(new URL('../..', import.meta.url)),
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await vite.listen();
    const { port } = vite.httpServer?.address() as AddressInfo;
    const origin = `http://127.0.0.1:${String(port)}`;

    const res = await fetch(`${origin}/api/auth/sign-up`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Sec-Fetch-Site': 'same-origin',
        'X-Forwarded-For': '203.0.113.1',
      },
    });

    expect(await res.json()).toEqual({
      host: new URL(origin).host,
      origin,
      site: 'same-origin',
      address: '203.0.113.1',
    });
  } finally {
    await vite.close();
    api.close();
    vi.unstubAllEnvs();
  }
});
