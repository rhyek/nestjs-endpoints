import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { format } from 'oxfmt';
import { expect, test } from 'vitest';
import { oxfmtConfig } from './oxfmt';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const oxfmtBin = join(packageDir, 'node_modules/.bin/oxfmt');

test('single quotes, trailing commas, and imports sorted in one block', async () => {
  const source = [
    'import { b } from "./b";',
    '',
    'import { readFile } from "node:fs/promises";',
    'import { z } from "zod";',
    'export const all = [readFile, z, b, "a long enough string to wrap the array", "and another one too"];',
    '',
  ].join('\n');
  const { code, errors } = await format('a.ts', source, oxfmtConfig);
  expect(errors).toEqual([]);
  expect(code).toBe(
    [
      "import { readFile } from 'node:fs/promises';",
      "import { z } from 'zod';",
      "import { b } from './b';",
      'export const all = [',
      '  readFile,',
      '  z,',
      '  b,',
      "  'a long enough string to wrap the array',",
      "  'and another one too',",
      '];',
      '',
    ].join('\n'),
  );
});

test("a file's header comment stays at the top while the imports under it are sorted", async () => {
  const source = [
    '// What this module is for.',
    "import { b } from './b';",
    "import { z } from 'zod';",
    'export const all = [b, z];',
    '',
  ].join('\n');
  const { code } = await format('a.ts', source, oxfmtConfig);
  expect(code).toBe(
    [
      '// What this module is for.',
      "import { z } from 'zod';",
      "import { b } from './b';",
      'export const all = [b, z];',
      '',
    ].join('\n'),
  );
});

test('a stylesheet stays among the relative imports, in name order', async () => {
  const source = [
    "import { b } from './b';",
    "import classes from './a.module.css';",
    "import { z } from 'zod';",
    'export const all = [b, classes, z];',
    '',
  ].join('\n');
  const { code } = await format('x.tsx', source, oxfmtConfig);
  expect(code).toBe(
    [
      "import { z } from 'zod';",
      "import classes from './a.module.css';",
      "import { b } from './b';",
      'export const all = [b, classes, z];',
      '',
    ].join('\n'),
  );
});

test('a side-effect import keeps its place: reflect-metadata stays above Nest', async () => {
  const source = [
    "import 'reflect-metadata';",
    "import { NestFactory } from '@nestjs/core';",
    "import { AppModule } from './app.module';",
    "import { a } from 'a';",
    'export const all = [NestFactory, AppModule, a];',
    '',
  ].join('\n');
  const { code } = await format('main.ts', source, oxfmtConfig);
  expect(code).toBe(
    [
      "import 'reflect-metadata';",
      "import { NestFactory } from '@nestjs/core';",
      "import { a } from 'a';",
      "import { AppModule } from './app.module';",
      'export const all = [NestFactory, AppModule, a];',
      '',
    ].join('\n'),
  );
});

test("a consumer with an import order of its own formats synced-utils/ as the shared repo does, and leaves drizzle's source alone", async () => {
  // Runs the real oxfmt over a fixture whose `oxfmt.config.ts` is built like a consumer's that
  // pins React first and has overrides of its own.
  const dir = await mkdtemp(join(tmpdir(), 'oxfmt-consumer-'));
  try {
    const source = [
      "import { useState } from 'react';",
      "import { a } from 'aaa';",
      'export const all = [a, useState];',
      '',
    ].join('\n');
    const files: Record<string, string> = {
      'oxfmt.config.ts': [
        `import { ignorePatterns, oxfmtConfig } from ${JSON.stringify(join(packageDir, 'src/oxfmt.ts'))};`,
        'export default {',
        '  ...oxfmtConfig,',
        '  sortImports: {',
        '    ...oxfmtConfig.sortImports,',
        "    customGroups: [{ groupName: 'react', elementNamePattern: ['react'] }],",
        "    groups: ['builtin', 'react', 'external', ['parent', 'sibling', 'index', 'style'], 'unknown'],",
        '  },',
        '  ignorePatterns: [...ignorePatterns],',
        "  overrides: [{ files: ['docs/**'], options: { printWidth: 80 } }, ...oxfmtConfig.overrides],",
        '};',
      ].join('\n'),
      'src/app.ts': source,
      'synced-utils/web-utils/src/a.ts': source,
      'synced-utils/drizzle/src/b.ts': source,
    };
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, rel)), { recursive: true });
      await writeFile(join(dir, rel), content);
    }
    await promisify(execFile)(oxfmtBin, ['.'], { cwd: dir });
    const shared = (await format('a.ts', source, oxfmtConfig)).code;
    expect(shared).toBe(
      [
        "import { a } from 'aaa';",
        "import { useState } from 'react';",
        'export const all = [a, useState];',
        '',
      ].join('\n'),
    );
    expect(await readFile(join(dir, 'synced-utils/web-utils/src/a.ts'), 'utf8')).toBe(shared);
    expect(await readFile(join(dir, 'src/app.ts'), 'utf8')).toBe(source);
    expect(await readFile(join(dir, 'synced-utils/drizzle/src/b.ts'), 'utf8')).toBe(source);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
