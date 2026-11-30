import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { memoryStorage } from '@kubb/core';
import {
  builtModules,
  type BuiltClient,
  importLayers,
  WATCHER_SETTLE_MS,
  writeClient,
} from './client-files';

// What a watcher of a client's folder sees as a build writes it: each file whole, the modules
// before the wrapper that imports them, and what an earlier build left removed only after it.

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof import('node:fs/promises') }>();
  const spied = {
    ...actual.default,
    rename: vi.fn(actual.default.rename),
    rm: vi.fn(actual.default.rm),
  };
  return { ...actual, default: spied };
});

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-client-files-'));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const outDir = () => path.join(dir, 'client');
const at = (file: string) => path.join(dir, file);

/** A client of `modules`, by their paths from `dir`, and `wrapper`. */
function client(
  modules: Record<string, string>,
  wrapper = 'export {};\n',
  more: Partial<BuiltClient> = {},
): BuiltClient {
  return {
    outDir: outDir(),
    outputFile: at('client.ts'),
    wrapper,
    modules: new Map(Object.entries(modules).map(([file, source]) => [at(file), source])),
    isLayoutFolder: (folder) => folder === 'clients' || folder === 'hooks',
    ...more,
  };
}

const read = (file: string) => fs.readFile(at(file), 'utf8');
const inode = async (file: string) => (await fs.stat(at(file))).ino;

/** Every file under `dir`, by its path from it. */
async function files(): Promise<string[]> {
  const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

test('writes each module after those it imports, then the wrapper, then removes what an earlier build left', async () => {
  await writeClient(client({ 'client/clients/queries.ts': 'a', 'client/old.ts': 'old' }));
  vi.mocked(fs.rename).mockClear();
  vi.mocked(fs.rm).mockClear();

  await writeClient(
    client(
      {
        'client/clients/queries.ts': "import type { T } from '../types';\n",
        'client/types.ts': 't',
      },
      'export const x = 1;\n',
    ),
  );

  // Each file is renamed into place once written whole; a removal is an `rm` of the file. Each
  // call's place among all the mocks' calls is its `invocationCallOrder`.
  const rename = vi.mocked(fs.rename).mock;
  const rm = vi.mocked(fs.rm).mock;
  const renamed = rename.calls.map(([, to], index) => ({
    file: path.relative(dir, String(to)),
    at: rename.invocationCallOrder[index],
  }));
  const removed = rm.calls.map(([file], index) => ({
    file: path.relative(dir, String(file)),
    at: rm.invocationCallOrder[index],
  }));
  const wrapper = renamed.find(({ file }) => file === 'client.ts')!;
  expect(renamed.map(({ file }) => file).sort()).toEqual([
    'client.ts',
    'client/clients/queries.ts',
    'client/types.ts',
  ]);
  for (const module of renamed.filter(({ file }) => file !== 'client.ts')) {
    expect(module.at).toBeLessThan(wrapper.at);
  }
  // A module the wrapper on disk imports already may change to import one that is new.
  const at = (file: string) => renamed.find((entry) => entry.file === file)!.at;
  expect(at('client/types.ts')).toBeLessThan(at('client/clients/queries.ts'));
  expect(removed.map(({ file }) => file)).toEqual(['client/old.ts']);
  expect(removed[0].at).toBeGreaterThan(wrapper.at);
  expect(await files()).toEqual(['client.ts', 'client/clients/queries.ts', 'client/types.ts']);
});

test('writes a file that changed whole, leaves one that did not as it is, and leaves no part behind', async () => {
  await writeClient(client({ 'client/a.ts': 'a', 'client/b.ts': 'b' }));
  const [a, b, wrapper] = await Promise.all(['client/a.ts', 'client/b.ts', 'client.ts'].map(inode));

  await writeClient(client({ 'client/a.ts': 'a', 'client/b.ts': 'b2' }));

  // A file renamed over another is a file of its own.
  expect(await inode('client/a.ts')).toBe(a);
  expect(await inode('client/b.ts')).not.toBe(b);
  expect(await inode('client.ts')).toBe(wrapper);
  expect(await read('client/b.ts')).toBe('b2');
  expect((await files()).filter((file) => file.endsWith('.tmp'))).toEqual([]);
});

test("keeps the layout's folders when a build leaves them empty, and removes the others", async () => {
  await writeClient(client({ 'client/clients/queries.ts': 'q', 'client/extra/x.ts': 'x' }));
  const folder = (await fs.stat(at('client/clients'))).ino;

  await writeClient(client({ 'client/types.ts': 't' }));

  expect((await fs.stat(at('client/clients'))).ino).toBe(folder);
  await expect(fs.stat(at('client/extra'))).rejects.toThrow(/ENOENT/);
});

test("writes the user's module only when it is missing, and never removes it", async () => {
  const userFiles = [at('client/options.ts')];
  const scaffold = { 'client/options.ts': '// TODO' };

  await writeClient(client(scaffold, undefined, { userFiles }));
  expect(await read('client/options.ts')).toBe('// TODO');
  await fs.writeFile(at('client/options.ts'), '// mine');
  const mine = await inode('client/options.ts');

  await writeClient(client(scaffold, undefined, { userFiles }));
  await writeClient(client({}, undefined, { userFiles }));

  expect(await read('client/options.ts')).toBe('// mine');
  expect(await inode('client/options.ts')).toBe(mine);
});

test('never writes a module the client does not import', async () => {
  await writeClient(
    client({ 'client/hooks/my-pkg/options.ts': '// TODO', 'client/types.ts': 't' }, undefined, {
      unused: [at('client/hooks/my-pkg/options.ts')],
    }),
  );

  expect(await files()).toEqual(['client.ts', 'client/types.ts']);
});

test("scaffolds the user's module outside the folder when the build made it, and never touches it once there", async () => {
  const outside = path.join(dir, 'outside', 'options.ts');
  const scaffold = new Map([[outside, '// TODO']]);
  const build = () => writeClient({ ...client({}), modules: scaffold, userFiles: [outside] });

  await build();
  expect(await fs.readFile(outside, 'utf8')).toBe('// TODO');
  await fs.writeFile(outside, '// mine');
  const mine = (await fs.stat(outside)).ino;
  await build();

  expect(await fs.readFile(outside, 'utf8')).toBe('// mine');
  expect((await fs.stat(outside)).ino).toBe(mine);
});

describe('builtModules', () => {
  test("takes the folder's modules and the user's, as Kubb writes them to disk, and an empty one as an empty module", async () => {
    const storage = memoryStorage();
    const outside = path.join(dir, 'outside', 'options.ts');
    await storage.writeItem(at('client/a.ts'), '  a  ');
    await storage.writeItem(at('client/empty.ts'), '\n');
    await storage.writeItem(outside, '// TODO');
    await storage.writeItem(path.join(dir, 'kubb.lock'), '{}');

    const modules = await builtModules(storage, outDir(), [outside]);

    expect(Object.fromEntries(modules)).toEqual({
      [at('client/a.ts')]: 'a\n',
      [at('client/empty.ts')]: 'export {};\n',
      [outside]: '// TODO\n',
    });
  });
});

describe('the order of the writes', () => {
  /** When each file was renamed into place, in ms, by its path from `dir`. */
  async function renamedAt(build: () => Promise<void>): Promise<Record<string, number>> {
    const times: Record<string, number> = {};
    const rename = vi.mocked(fs.rename);
    const actual = (await vi.importActual<{ default: typeof fs }>('node:fs/promises')).default;
    rename.mockImplementation(async (from, to) => {
      await actual.rename(from, to);
      times[path.relative(dir, String(to))] = performance.now();
    });
    try {
      await build();
    } finally {
      rename.mockImplementation(actual.rename);
    }
    return times;
  }

  // `c` imports `b`, which imports `a`, each in a way a module may: a type-only import, and a
  // re-export.
  const chain = (version: string) => ({
    'client/a.ts': `export const a = '${version}';\n`,
    'client/b.ts': `import type { a } from './a';\nexport * from './a';\nexport const b = '${version}';\n`,
    'client/nested/c.ts': `import {\n  b,\n} from '../b';\nexport const c = b + '${version}';\n`,
  });

  test('each module after the modules it imports, with the settle interval after each that replaced one', async () => {
    await writeClient(client(chain('1')));
    const times = await renamedAt(() => writeClient(client(chain('2'), 'export const x = 2;\n')));

    // A timer may fire up to a millisecond early.
    const gap = WATCHER_SETTLE_MS - 1;
    expect(times['client/b.ts'] - times['client/a.ts']).toBeGreaterThanOrEqual(gap);
    expect(times['client/nested/c.ts'] - times['client/b.ts']).toBeGreaterThanOrEqual(gap);
    expect(times['client.ts'] - times['client/nested/c.ts']).toBeGreaterThanOrEqual(gap);
  });

  test('modules that import none of the others together', async () => {
    await writeClient(client({ 'client/a.ts': 'a', 'client/b.ts': 'b' }));
    const times = await renamedAt(() =>
      writeClient(client({ 'client/a.ts': 'a2', 'client/b.ts': 'b2' }, 'export const x = 2;\n')),
    );

    expect(Math.abs(times['client/a.ts'] - times['client/b.ts'])).toBeLessThan(WATCHER_SETTLE_MS);
    expect(
      times['client.ts'] - Math.max(times['client/a.ts'], times['client/b.ts']),
    ).toBeGreaterThanOrEqual(WATCHER_SETTLE_MS - 1);
  });

  test('without waiting, when the modules are new or none of them was replaced', async () => {
    const started = performance.now();
    await writeClient(client(chain('1'), 'export const x = 1;\n'));
    await writeClient(
      client({ ...chain('1'), 'client/d.ts': "import './nested/c';\n" }, 'export const x = 2;\n'),
    );

    expect(performance.now() - started).toBeLessThan(WATCHER_SETTLE_MS);
    expect(await read('client.ts')).toBe('export const x = 2;\n');
  });

  test('of modules that import each other, which share a layer', () => {
    const layers = importLayers(
      [at('client/x.ts'), at('client/y.ts'), at('client/z.ts')],
      new Map([
        [at('client/x.ts'), "import { y } from './y';\n"],
        [at('client/y.ts'), "import { x } from './x';\n"],
        [at('client/z.ts'), "import { x } from './x';\nimport pkg from 'pkg';\n"],
      ]),
    );

    expect(layers.map((layer) => layer.map((file) => path.relative(dir, file)).sort())).toEqual([
      ['client/x.ts', 'client/y.ts'],
      ['client/z.ts'],
    ]);
  });
});
