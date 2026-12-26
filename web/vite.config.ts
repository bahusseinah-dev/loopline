import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  // The API port, from the same .env the server reads. Used here only, never sent to the browser.
  const { PORT = '3000' } = loadEnv(mode, REPOSITORY_ROOT, 'PORT');
  const api = `http://127.0.0.1:${PORT}`;

  return {
    plugins: [react(), tailwindcss()],
    resolve: { tsconfigPaths: true },
    server: {
      // The browser only talks to Vite, which passes these addresses on to the Express server.
      proxy: { '/api': api, '/health': api },
    },
    test: {
      name: 'web',
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
