import { defineConfig } from 'vitest/config';

// One run for both packages, each with its own vitest.config.ts.
export default defineConfig({
  test: {
    projects: ['packages/api', 'packages/client'],
  },
});
