import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: process.env.OPENGRID_API_URL ?? 'http://127.0.0.1:4310',
        changeOrigin: true,
      },
    },
  },
  resolve: {
    alias: [
      {
        find: '@opengrid-ai/react/styles.css',
        replacement: path.resolve(here, '../../../packages/npm/react/src/styles.css'),
      },
      {
        find: /^@opengrid-ai\/react$/,
        replacement: path.resolve(here, '../../../packages/npm/react/src/index.js'),
      },
      {
        find: /^@opengrid-ai\/core$/,
        replacement: path.resolve(here, '../../../packages/npm/core/src/index.js'),
      },
    ],
  },
});
