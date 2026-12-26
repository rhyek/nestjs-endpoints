# `@rhyek/oxc-config`

The shared oxlint and oxfmt configuration. For lint, it gives the rules of ESLint's `recommended`
and typescript-eslint's `recommendedTypeChecked` that oxlint has (it has no such presets, only
categories), plus the rules that catch bugs rather than enforce a style, and a ban on CommonJS.
For formatting, it gives the house style: single quotes, trailing commas, 100 columns, imports
sorted.

| Import                     | What                                                                                                                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@rhyek/oxc-config/oxlint` | `base`, every TypeScript repo's rules, type-aware ones included; `react`, the React and accessibility rules, added after `base`; `ignorePatterns`, to spread into the consumer's own; `commonJsRestrictedImports`, to spread into the consumer's own `no-restricted-imports` |
| `@rhyek/oxc-config/oxfmt`  | `oxfmtConfig`, to spread into the consumer's config; `ignorePatterns`, to spread into its `ignorePatterns`; `syncedUtilsOverride`, the entry of `oxfmtConfig.overrides` that formats `synced-utils/` with the shared style alone                                             |

What a consumer needs: `oxlint`, `oxlint-tsgolint` (the type-aware rules) and `oxfmt` as its own
dev dependencies, this package referenced from its root `package.json`
(`synced-utils add oxc-config -t .`), and two files at its root.

```ts
// oxlint.config.ts
import { defineConfig } from 'oxlint';
import { base, ignorePatterns, react } from '@rhyek/oxc-config/oxlint';

export default defineConfig({
  extends: [base, react],
  env: { node: true },
  // Not inherited through `extends`: spread the shared ones in.
  ignorePatterns: [...ignorePatterns, '**/routeTree.gen.ts'],
  overrides: [{ files: ['apps/api/test/**'], rules: { … } }],
});
```

```ts
// oxfmt.config.ts
import { ignorePatterns, oxfmtConfig } from '@rhyek/oxc-config/oxfmt';
import { defineConfig } from 'oxfmt';

export default defineConfig({
  ...oxfmtConfig,
  ignorePatterns: [...ignorePatterns, '**/routeTree.gen.ts'],
});
```

`synced-utils/` is formatted in every consumer with the shared style alone, whatever the consumer
adds to its own (an import order with its frameworks first, say), so a file there comes out as the
synced-utils repo formats it and the mirror carries no rewrite. That is the override
`oxfmtConfig.overrides` holds. oxfmt applies the last override that matches, so a consumer with
overrides of its own puts the shared ones after them:

```ts
// oxfmt.config.ts
export default defineConfig({
  ...oxfmtConfig,
  sortImports: { ...oxfmtConfig.sortImports, customGroups: […], groups: […] },
  overrides: [{ files: ['docs/**'], options: { … } }, ...oxfmtConfig.overrides],
});
```

oxlint skips `synced-utils/` (`ignorePatterns`): a consumer's rules are its own, and the
synced-utils repo lints the packages with the shared ones.

The configs are loaded by oxlint and oxfmt through Node's type stripping, so the package's files
take no runtime imports. Which rules are on, and why some obvious ones are off (the `no-unsafe-*`
family, `no-unnecessary-type-assertion`, whose fix removes casts that types depend on,
`consistent-type-imports`, which breaks Nest's dependency injection), is written beside
each rule in `src/oxlint.ts`.

`base` is ES modules only: no `require()`, `import x = require()`, `module.exports`, `exports.x`,
`__dirname` or `__filename`, and no `createRequire` from `node:module` or `module`. What replaces
them: `import`, `import()`, `import.meta.resolve`, `import.meta.dirname` and
`import.meta.filename`. The `createRequire` ban is `eslint/no-restricted-imports`, and a rule's
options do not merge through `extends`: a consumer that sets its own `no-restricted-imports`, in
`rules` or in an `overrides` entry, replaces the shared one. It spreads `commonJsRestrictedImports`
into its `paths` to keep the ban.

```ts
// oxlint.config.ts
import { base, commonJsRestrictedImports } from '@rhyek/oxc-config/oxlint';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [base],
  rules: {
    'eslint/no-restricted-imports': [
      'error',
      { paths: [...commonJsRestrictedImports, { name: 'lodash', message: 'Use es-toolkit.' }] },
    ],
  },
});
```

Verify: `pnpm test && pnpm typecheck` in this directory. The spec runs the real oxlint over a
fixture, and oxlint refuses a config naming a rule it lacks, so an upgrade that renames a rule
fails there.
