import { defineConfig } from 'vitest/config';

// Relative asset paths so the built site works under any subpath
// (GitHub Pages project URL, custom domain, local preview).
export default defineConfig({
  base: './',
  build: {
    // three.js makes up most of the bundle; it is about 150 kB gzipped.
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
