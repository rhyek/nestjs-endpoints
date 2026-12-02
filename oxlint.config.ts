// Lint config for the repo: the shared rules of `@rhyek/oxc-config` (ESLint's and
// typescript-eslint's recommended sets carried over to oxlint, the bug-catching additions, and the
// React set for the react-query test client). Each shared rule, and why some are off, is written
// beside it in `synced-utils/oxc-config/src/oxlint.ts`. Formatting is oxfmt's (oxfmt.config.ts).
import { base, ignorePatterns, react } from '@rhyek/oxc-config/oxlint';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [base, react],
  env: { node: true },
  ignorePatterns: [
    ...ignorePatterns,
    // Codegen output: every test app has one, not just the examples.
    '**/generated/**',
    // The project the journey suite copies, kept as `nest new` and TanStack's CLI wrote it.
    'packages/test/test-journey/assets/**',
    // Self-contained showcases, each its own workspace with its own install.
    'examples/**',
  ],
  rules: {
    // Only the library is kept off the console (override below): the test apps and scripts log.
    'eslint/no-console': 'off',
    // NestJS types options as classes (`NestFactory.create(module, { logger })` takes a
    // `NestApplicationOptions`) and is given object literals, as its docs show.
    'typescript/no-unsafe-class-instance-assignment': 'off',
  },
  overrides: [
    {
      // A fixture that is an empty file: what a router makes of one is what its spec is about.
      files: ['packages/nestjs-endpoints/test/fixtures/routing/warned/blank.endpoint.ts'],
      rules: { 'unicorn/no-empty-file': 'off' },
    },
    {
      files: ['packages/nestjs-endpoints/**'],
      rules: {
        'eslint/no-console': 'error',
        // The public types are generic plumbing: generic defaults and conditional types that
        // resolve to `any`. `unknown` there would change what consumers'
        // code type-checks against.
        'typescript/no-explicit-any': 'off',
      },
    },
    {
      // The axios client's runtime, a template the package copies into a generated folder, where
      // axios is installed. The package doesn't install it, so its types read as `any` here.
      files: ['packages/nestjs-endpoints/assets/templates/axios-runtime.ts'],
      rules: { 'typescript/no-redundant-type-constituents': 'off' },
    },
    {
      // The test apps' specs, which import the clients the test apps generate. CI lints before
      // it generates them, when their types read as `any`.
      files: ['packages/test/*/test/**'],
      rules: { 'typescript/no-redundant-type-constituents': 'off' },
    },
    {
      // The `nestjs-endpoints` bin is the one place in the package that is supposed to talk to a
      // terminal.
      files: ['packages/nestjs-endpoints/src/cli.ts'],
      rules: { 'eslint/no-console': 'off' },
    },
    {
      // The specs and test apps use APIs their dependencies deprecate (Zod's `z.string().email()`,
      // TanStack Query's `fetchQuery`, Kubb's `defineGenerator`), as the apps they stand for do.
      files: ['**/*.spec.ts', '**/*.spec.tsx', 'packages/test/**'],
      rules: { 'typescript/no-deprecated': 'off' },
    },
    {
      // A browser app under jsdom, with vitest's globals.
      files: ['packages/test/test-react-query-client/**'],
      env: { browser: true, vitest: true },
    },
  ],
});
