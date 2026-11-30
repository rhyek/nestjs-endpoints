import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { clientSourceOf } from '../../../test/client-source';
import { router } from '../../endpoint-router';
import { generateClient, generateReactQueryClient } from './generate';
import * as wrapperFile from './wrapper-file';

// A dev server that watches a client's folder reloads the wrapper as soon as it changes: each
// module it imports must already be there by then, the first time a client is written as every
// time after.

/** The relative imports of `source`, a wrapper at `outputFile`, that name no file. */
async function missingImports(outputFile: string, source: string): Promise<string[]> {
  const missing: string[] = [];
  for (const [, specifier] of source.matchAll(/from '(\.[^']*)'/g)) {
    const target = path.join(path.dirname(outputFile), specifier);
    const found = await Promise.all(
      ['.ts', '.tsx', ''].map((extension) =>
        stat(target + extension).then(
          (s) => s.isFile(),
          () => false,
        ),
      ),
    );
    if (!found.includes(true)) {
      missing.push(specifier);
    }
  }
  return missing;
}

vi.mock('./wrapper-file', async (importOriginal) => {
  const actual = await importOriginal<typeof wrapperFile>();
  return { writeWrapper: vi.fn(actual.writeWrapper) };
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

test.each([
  ['fetch', 'client.ts'],
  ['axios', 'client.ts'],
  ['react-query', 'client.tsx'],
] as const)(
  'writes a %s client wrapper once every module it imports is written',
  async (type, file) => {
    const source = await clientSourceOf(endpoints);
    const outputFile = path.join(dir, file);
    const seen: string[][] = [];
    vi.mocked(wrapperFile.writeWrapper).mockImplementation(async (at, wrapper) => {
      seen.push(await missingImports(at, wrapper));
      const actual = await vi.importActual<typeof wrapperFile>('./wrapper-file');
      await actual.writeWrapper(at, wrapper);
    });
    const generate = () =>
      type === 'react-query'
        ? generateReactQueryClient({ ...source, outputFile, hash: 'x' })
        : generateClient({ ...source, transport: type, outputFile, hash: 'x' });

    await generate();
    await generate();

    // The wrapper is written by itself, after the build: never with a module it imports missing.
    expect(seen).toEqual([[], []]);
  },
  60_000,
);
