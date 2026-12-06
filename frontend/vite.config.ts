import { fileURLToPath, URL } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import { copyIndexPlugin } from './vite-plugins/copy-index';
import { copySavePlugin } from './vite-plugins/copy-save';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    copyIndexPlugin({ edit: process.env.APP_COPY_EDIT === '1' }),
    copySavePlugin({ edit: process.env.APP_COPY_EDIT === '1' }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Split vendor code and catalogs without changing when screens load.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) {
            return 'react-runtime';
          }
          if (/\/node_modules\/(?:@base-ui|@floating-ui)\//.test(id)) {
            return 'ui-primitives';
          }
          if (id.includes('/node_modules/@dnd-kit/')) {
            return 'drag-and-drop';
          }
          if (id.includes('/src/locales/') && id.endsWith('.json')) {
            return 'translations';
          }
        },
      },
    },
  },
  server: {
    // The dev gallery can bind to a configured host instead of loopback.
    // This server is not for the public internet.
    host: process.env.APP_GALLERY_HOST ?? '127.0.0.1',
    port: Number(process.env.APP_PORT ?? 4173),
    strictPort: true,
    fs: {
      // A mock run serves the recorded answers from `fixtures/api/` one level up.
      allow: ['..'],
    },
  },
  test: {
    environment: 'jsdom',
    // Part tests live next to their part so the acceptance command can name the folder.
    include: ['tests/**/*.test.{ts,tsx}', 'src/components/**/*.test.{ts,tsx}'],
    // The local check sets this to share a small host; unset keeps vitest's default.
    ...(process.env.VITEST_MAX_WORKERS
      ? { maxWorkers: Number(process.env.VITEST_MAX_WORKERS) }
      : {}),
  },
});
