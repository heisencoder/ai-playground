import { defineConfig } from 'vitest/config';

// Relative asset paths so the built site works under any subpath
// (GitHub Pages project URL, custom domain, local preview).
export default defineConfig({
  base: './',
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
