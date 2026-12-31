import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  // The API port, from the same .env the server reads. Used here only, never sent to the browser.
  // Only compose.yaml sets API_HOST: there the server is another container.
  const { PORT = '3000', API_HOST = '127.0.0.1' } = loadEnv(mode, REPOSITORY_ROOT, [
    'PORT',
    'API_HOST',
  ]);
  const api = `http://${API_HOST}:${PORT}`;

  return {
    plugins: [react(), tailwindcss()],
    resolve: { tsconfigPaths: true },
    server: {
      // The browser only talks to Vite, which passes these addresses on to the Express server.
      // changeOrigin stays off, so that Express sees the address the browser used. Its check for
      // requests from other sites compares that with Origin (decision 140). The short form
      // ('/api': api) would turn it on.
      proxy: {
        '/api': { target: api, changeOrigin: false },
        '/health': { target: api, changeOrigin: false },
      },
    },
    test: {
      name: 'web',
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
