import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  server: {
    host: '127.0.0.1',
    fs: {
      // The shared demo dataset lives in ../data, outside this app's root.
      allow: [path.resolve(here, '../..')],
    },
    proxy: {
      // Phase 2 server endpoints (AI proxy, DB-backed rows).
      '/api/opengrid': 'http://127.0.0.1:4173',
    },
  },
});
