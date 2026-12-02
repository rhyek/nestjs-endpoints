import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Type } from '@nestjs/common';
import { z } from 'zod';
import { clientSourceOf } from '../../../test/client-source';
import { router } from '../../endpoint-router';
import { generateClient, generateReactQueryClient } from './generate';

// What a build of a client leaves on disk, as a dev server that watches the folder sees it.

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof import('node:fs/promises') }>();
  return { ...actual, default: { ...actual.default, rename: vi.fn(actual.default.rename) } };
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-generate-order-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const r = router();
const endpoints = [
  r.query({ route: '/items/list', output: z.string(), handler: () => '' }),
  r.mutation({ route: '/items/add', input: z.object({ name: z.string() }), handler: () => null }),
];

// Linux's inotify loses a folder that is deleted and made again: a dev server that watches it
// then keeps serving the modules it held before. A build whose client has no queries, between
// two that have some, leaves the folders of the request functions and of the hooks in place.
test.each(['fetch', 'react-query'] as const)(
  'a %s client keeps the folders of its layout, emptied and filled again',
  async (type) => {
    const outputFile = path.join(dir, type === 'react-query' ? 'client.tsx' : 'client.ts');
    const generate = async (of: typeof endpoints) => {
      const source = await clientSourceOf(of);
      await (type === 'react-query'
        ? generateReactQueryClient({ ...source, outputFile, hash: 'x' })
        : generateClient({ ...source, transport: type, outputFile, hash: 'x' }));
    };
    const folders = type === 'react-query' ? ['clients', 'hooks'] : ['clients'];
    const inodes = () =>
      Promise.all(
        folders.map((folder) => stat(path.join(dir, 'client', folder)).then((s) => s.ino)),
      );

    await generate(endpoints);
    const first = await inodes();
    await generate([]);
    // Still there, and the same folders.
    expect(await inodes()).toEqual(first);
    await generate(endpoints);
    expect(await inodes()).toEqual(first);
  },
  60_000,
);

// A dev server that reads a module while it is written could keep a file still being written as
// the module. Each file of a build is written whole: to a file beside it, then renamed over it,
// so a file that changes is a file of its own.
test('writes each file it changes whole, and leaves nothing of the writing behind', async () => {
  const outputFile = path.join(dir, 'client.tsx');
  const generate = async (of: Type[]) =>
    generateReactQueryClient({ ...(await clientSourceOf(of)), outputFile, hash: 'x' });
  const inode = (file: string) => stat(path.join(dir, file)).then((s) => s.ino);

  await generate(endpoints);
  const before = await Promise.all(['client.tsx', 'client/hooks/queries.ts'].map(inode));
  const unchanged = await inode('client/binding.ts');
  await generate([
    ...endpoints,
    r.query({ route: '/items/count', output: z.number(), handler: () => 0 }),
  ]);

  expect(await Promise.all(['client.tsx', 'client/hooks/queries.ts'].map(inode))).not.toContain(
    before[0],
  );
  expect(await inode('client/hooks/queries.ts')).not.toBe(before[1]);
  // A file the build leaves as it was is not written again.
  expect(await inode('client/binding.ts')).toBe(unchanged);
  const all = await readdir(dir, { recursive: true });
  expect(all.filter((file) => file.endsWith('.tmp'))).toEqual([]);
}, 60_000);

/** Every file under `dir`, by its path from it, with what it holds and which file it is. */
async function snapshot(): Promise<Record<string, { content: string; inode: number }>> {
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((entry) =>
    entry.isFile(),
  );
  const entries = await Promise.all(
    files.map(async (entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [
        path.relative(dir, file),
        { content: await readFile(file, 'utf8'), inode: (await stat(file)).ino },
      ] as const;
    }),
  );
  return Object.fromEntries(entries);
}

// A build that fails writes nothing: the app keeps importing the client an earlier build wrote,
// whole, and a build that succeeds after it writes its own.
test('a build that fails leaves the client as it was, and the next one writes', async () => {
  const outputFile = path.join(dir, 'client.tsx');
  const generate = async (
    of: Type[],
    options?: Parameters<typeof generateReactQueryClient>[0]['options'],
  ) => generateReactQueryClient({ ...(await clientSourceOf(of)), outputFile, options, hash: 'x' });
  await generate(endpoints);
  const before = await snapshot();

  // A resolver of the user's that names a hook's file after no operation fails the build.
  const failing = {
    resolver: {
      file: {
        baseName: ({ name, extname }: { name: string; extname: string }) =>
          `hook-${name}${extname}`,
      },
    },
  };
  const added = [
    ...endpoints,
    r.query({ route: '/items/count', output: z.number(), handler: () => 0 }),
  ];
  await expect(generate(added, failing as never)).rejects.toThrow('Build failed with 1 error');

  expect(await snapshot()).toEqual(before);
  await generate(added);
  expect(await readFile(outputFile, 'utf8')).toContain('itemsCount');
}, 60_000);

// The module `customOptions` names may be outside the generated folder, by a relative path or an
// absolute one. The React Query plugin scaffolds only a module inside the folder it writes to,
// so one outside it is the user's to write, and a build never touches it.
test.each([
  ['a relative path', '../outside/hook-options'],
  ['an absolute path', 'ABSOLUTE'],
])(
  'a customOptions module outside the folder, by %s, is never written or touched',
  async (_, given) => {
    const file = path.join(dir, 'outside', 'hook-options.ts');
    const importPath = given === 'ABSOLUTE' ? path.join(dir, 'outside', 'hook-options') : given;
    const outputFile = path.join(dir, 'client.tsx');
    const generate = async () =>
      generateReactQueryClient({
        ...(await clientSourceOf(endpoints)),
        outputFile,
        options: { customOptions: { importPath } },
        hash: 'x',
      });

    await generate();
    await expect(stat(file)).rejects.toThrow(/ENOENT/);

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, '// mine');
    const mine = (await stat(file)).ino;
    await generate();
    expect(await readFile(file, 'utf8')).toBe('// mine');
    expect((await stat(file)).ino).toBe(mine);
  },
  60_000,
);

// A dev server serves a module with the URLs of the modules it imports as they last changed: a
// build writes the types before the request functions, which import them, and those before the
// hooks, which import both.
test('writes the modules of a client after those they import', async () => {
  const fs = (await import('node:fs/promises')).default;
  const outputFile = path.join(dir, 'client.tsx');
  vi.mocked(fs.rename).mockClear();
  await generateReactQueryClient({ ...(await clientSourceOf(endpoints)), outputFile, hash: 'x' });

  const order = vi.mocked(fs.rename).mock.calls.map(([, to]) => path.relative(dir, String(to)));
  const at = (file: string) => order.indexOf(file);
  expect(at('client/types.ts')).toBeGreaterThanOrEqual(0);
  expect(at('client/types.ts')).toBeLessThan(at('client/clients/queries.ts'));
  expect(at('client/clients/queries.ts')).toBeLessThan(at('client/hooks/queries.ts'));
  expect(at('client/hooks/queries.ts')).toBeLessThan(at('client.tsx'));
}, 60_000);
