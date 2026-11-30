import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findRouterFiles, scanRoutingFiles, stripExtension } from './routing-files';

function tree(files: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ne-scan-'));
  for (const f of files) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '');
  }
  return dir;
}

describe('scanRoutingFiles', () => {
  test('lists endpoint and router files as sorted POSIX paths', () => {
    const dir = tree([
      'shop/router.ts',
      'shop/endpoints/stats.endpoint.ts',
      'endpoint.ts',
      'recipes/$id.view/endpoint.ts',
      'a/b/c/deep.endpoint.mts',
    ]);
    expect(scanRoutingFiles(dir)).toEqual([
      'a/b/c/deep.endpoint.mts',
      'endpoint.ts',
      'recipes/$id.view/endpoint.ts',
      'shop/endpoints/stats.endpoint.ts',
      'shop/router.ts',
    ]);
  });

  test('lists a router file under each of its extensions', () => {
    const dir = tree(['a/router.ts', 'b/router.mts', 'c/router.js']);
    expect(scanRoutingFiles(dir)).toEqual(['a/router.ts', 'b/router.mts', 'c/router.js']);
  });

  test('takes no other file with `router` in its name for a router file', () => {
    const dir = tree([
      'user.router.ts',
      'trpc-router.ts',
      'router.spec.ts',
      'router.d.ts',
      'router.service.ts',
      'routers.ts',
      'router.module.ts',
      'shop.router.module.ts',
    ]);
    expect(scanRoutingFiles(dir)).toEqual([]);
  });

  test('ignores everything that is not routing source', () => {
    const dir = tree([
      'ok.endpoint.ts',
      'hello.service.ts',
      'list.endpoint.spec.ts',
      'list.endpoint.d.ts',
      'myendpoint.ts',
      'app.module.ts',
      'node_modules/pkg/x.endpoint.js',
      '.cache/y.endpoint.ts',
    ]);
    expect(scanRoutingFiles(dir)).toEqual(['ok.endpoint.ts']);
  });

  test('a TypeScript source wins over a same-stem JavaScript file', () => {
    const dir = tree([
      'a.endpoint.js',
      'a.endpoint.ts',
      'b.endpoint.mjs',
      'b.endpoint.mts',
      'c.endpoint.js',
    ]);
    expect(scanRoutingFiles(dir)).toEqual(['a.endpoint.ts', 'b.endpoint.mts', 'c.endpoint.js']);
  });

  test('follows symlinked directories', () => {
    const dir = tree(['real/x.endpoint.ts']);
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'linked'));
    expect(scanRoutingFiles(dir)).toEqual(['linked/x.endpoint.ts', 'real/x.endpoint.ts']);
  });

  test('takes a symlink to a routing file for one, and skips one that points nowhere', () => {
    const dir = tree(['elsewhere/real.ts']);
    fs.symlinkSync(path.join(dir, 'elsewhere/real.ts'), path.join(dir, 'linked.endpoint.ts'));
    fs.symlinkSync(path.join(dir, 'gone.ts'), path.join(dir, 'dangling.endpoint.ts'));
    fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'dangling'));
    expect(scanRoutingFiles(dir)).toEqual(['linked.endpoint.ts']);
  });

  test('walks a folder with a routing file’s name as a folder, and lists a file of it beside', () => {
    const dir = tree(['list.endpoint.ts/x.endpoint.ts', 'router.ts', 'odd/view.endpoint.ts']);
    expect(scanRoutingFiles(dir)).toEqual([
      'list.endpoint.ts/x.endpoint.ts',
      'odd/view.endpoint.ts',
      'router.ts',
    ]);
  });

  test('takes anything in a folder that is not one for a file', () => {
    const dir = tree([]);
    // A FIFO: no regular file, and no folder either.
    execFileSync('mkfifo', [path.join(dir, 'piped.endpoint.ts')]);
    expect(scanRoutingFiles(dir)).toEqual(['piped.endpoint.ts']);
  });

  test('a missing directory has no files', () => {
    expect(scanRoutingFiles('/does/not/exist')).toEqual([]);
  });
});

test('stripExtension', () => {
  expect(stripExtension('/a/b.endpoint.ts')).toBe('/a/b.endpoint');
  expect(stripExtension('/a/b.endpoint.js')).toBe('/a/b.endpoint');
  expect(stripExtension('/a/b')).toBe('/a/b');
});

describe('findRouterFiles', () => {
  /** What the walk from `own`, in `files`, finds and asks about, given which files are routers. */
  async function walked(files: string[], routers: string[], own = 'app.module.ts') {
    const dir = tree(files);
    const asked: string[] = [];
    const found = await findRouterFiles(path.join(dir, own), (file) => {
      const name = path.relative(dir, file);
      asked.push(name);
      return Promise.resolve(routers.includes(name) ? `exports of ${name}` : undefined);
    });
    const relative = (all: Iterable<string>) => [...all].map((f) => path.relative(dir, f)).sort();
    return {
      asked,
      nested: Object.fromEntries(
        [...found.nestedRouters].map(([file, exports]) => [path.relative(dir, file), exports]),
      ),
      endpoints: relative(found.endpointFiles),
    };
  }

  test('asks about every router file, and walks a folder whose file is none', async () => {
    const files = ['a/router.ts', 'b/router.ts', 'b/x.endpoint.ts', 'c/y.endpoint.ts'];
    await expect(walked(files, ['a/router.ts'])).resolves.toEqual({
      asked: ['a/router.ts', 'b/router.ts'],
      // With what told it a router.
      nested: { 'a/router.ts': 'exports of a/router.ts' },
      // `b` has no router after all: its endpoint file is the router's above.
      endpoints: ['b/x.endpoint.ts', 'c/y.endpoint.ts'],
    });
  });

  test('asks nothing of a folder under a nested router', async () => {
    const files = ['p/router.ts', 'p/deep/router.ts', 'p/deep/a.endpoint.ts'];
    await expect(walked(files, ['p/router.ts', 'p/deep/router.ts'])).resolves.toMatchObject({
      asked: ['p/router.ts'],
      endpoints: [],
    });
  });

  test('asks about a compiled router.js once, as it would about its source', async () => {
    await expect(walked(['p/router.js'], ['p/router.js'])).resolves.toMatchObject({
      asked: ['p/router.js'],
      nested: { 'p/router.js': 'exports of p/router.js' },
    });
  });

  test('takes the TypeScript file of a router over its compiled twin', async () => {
    await expect(walked(['p/router.ts', 'p/router.js'], ['p/router.ts'])).resolves.toMatchObject({
      asked: ['p/router.ts'],
    });
  });

  test.each(['mts', 'mjs'])('reads a router.%s as it does a router.ts', async (extension) => {
    const file = `p/router.${extension}`;
    await expect(walked([file], [file])).resolves.toMatchObject({ asked: [file] });
  });

  test('takes no other name for a router file', async () => {
    const files = ['p/router.module.ts', 'p/shop.router.module.ts', 'p/a.endpoint.ts'];
    await expect(walked(files, files)).resolves.toEqual({
      asked: [],
      nested: {},
      endpoints: ['p/a.endpoint.ts'],
    });
  });

  test('of the router walking, is its own: nothing there is asked about', async () => {
    const files = ['router.ts', 'a.endpoint.ts'];
    await expect(walked(files, ['router.ts'], 'router.ts')).resolves.toEqual({
      asked: [],
      nested: {},
      endpoints: ['a.endpoint.ts'],
    });
  });
});
