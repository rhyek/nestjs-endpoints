import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: path.join(import.meta.dirname, '../..'),
    include: [path.join(import.meta.dirname, '**/*.spec.ts')],
    // `*.spec-d.ts` files assert on types (`expectTypeOf`), which only the type checker
    // enforces: Vitest runs it on them, and reports each failed assertion as a failed test.
    typecheck: {
      enabled: true,
      include: [path.join(import.meta.dirname, '**/*.spec-d.ts')],
      tsconfig: path.join(import.meta.dirname, 'tsconfig.json'),
    },
    globalSetup: [path.join(import.meta.dirname, 'test/clear-trees.ts')],
  },
});
