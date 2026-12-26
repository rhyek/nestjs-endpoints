import type { OxfmtConfig } from 'oxfmt';

// Loaded by oxfmt itself, through Node's type stripping, from the consumer's `oxfmt.config.ts`:
// keep this file free of runtime imports (type imports are erased) and of syntax Node cannot strip.
//
// oxfmt has no `extends`: a consumer spreads `oxfmtConfig` into its own and adds to it.

// What every consumer leaves unformatted. Spread into the consumer's `ignorePatterns`.
export const ignorePatterns = [
  // drizzle's source keeps the formatting of the repo it is ported from (packages/drizzle/PORTING.md
  // in the synced-utils repo, rule 2), which leaves it unformatted too.
  'synced-utils/drizzle/src/**',
  'pnpm-lock.yaml',
];

const style = {
  singleQuote: true,
  trailingComma: 'all',
  printWidth: 100,
  // Imports sorted in one block, with no blank line between groups. A consumer that pins some
  // packages first (react, its framework) adds `customGroups` and its own `groups`, built on these.
  sortImports: {
    // oxfmt's default order, except that a stylesheet (`./x.module.css`) stays among the relative
    // imports, in name order: moved last, it would load after the CSS of the components imported
    // beside it, and the cascade would change with the import order.
    groups: [
      'builtin',
      'external',
      ['internal', 'subpath'],
      ['parent', 'sibling', 'index', 'style'],
      'unknown',
    ],
    newlinesBetween: false,
    // A comment ends a run of imports instead of travelling with the import below it. Without
    // this, a file's header comment moves down the file with whichever import it sat on.
    partitionByComment: true,
  },
  // Off: a manifest's `//key` comments sit next to the key they explain, and sorting would move
  // them away.
  sortPackageJson: false,
} satisfies OxfmtConfig;

// The mirrored packages are formatted with the shared style alone, whatever the consumer adds to
// its own (an import order with its frameworks first, say): formatted in any repo, a file there
// comes out byte for byte as the synced-utils repo formats it, so the mirror carries no rewrite.
// oxfmt applies the last override that matches, so a consumer with overrides of its own puts
// `...oxfmtConfig.overrides` after them.
export const syncedUtilsOverride = {
  files: ['synced-utils/**'],
  options: { ...style, sortImports: { ...style.sortImports, customGroups: [] } },
} satisfies NonNullable<OxfmtConfig['overrides']>[number];

export const oxfmtConfig = {
  ...style,
  overrides: [syncedUtilsOverride],
} satisfies OxfmtConfig;
