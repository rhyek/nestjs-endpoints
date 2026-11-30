import path from 'node:path';
import type { DynamicModule } from '@nestjs/common';
import { ApplicationConfig } from '@nestjs/core';
import { RoutePathFactory } from '@nestjs/core/router/route-path-factory.js';
import { fixtures, nestedIn, pathOf, pathsOf, tree } from '../test/routing';
import { descriptorOf } from './descriptors';

/** A fixture's file as an error names it: from the working directory. */
const shown = (file: string) => path.relative(process.cwd(), path.join(fixtures, file));

const namespacesOf = (module: DynamicModule) =>
  (module.controllers ?? []).map((c) => descriptorOf(c)!.namespaceChain);

describe('routers in files of their own', () => {
  test("an endpoint in a subrouter's folder built with the router above fails", async () => {
    const { default: parent } = await import('../test/fixtures/routing/wrong-builder/router');
    await expect(parent).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${shown('wrong-builder/kid/list.endpoint.ts')} is in the folder of ` +
        `${shown('wrong-builder/kid/router.ts')} but is built with ` +
        `${shown('wrong-builder/router.ts')}. Build it with the router of its folder:\n\n` +
        "  import router from './router';\n\n" +
        '  export default router.query({ ... });',
    );
  });

  test('an `endpoint.ts` at the root of a router at `/` is served at `/`', async () => {
    const { default: router } = await import('../test/fixtures/routing/root-endpoint/router');
    const module = await router;
    const [root] = module.controllers!;
    expect(pathOf(root!)).toBe('');
    // As NestJS reads the path of a controller.
    expect(
      new RoutePathFactory(new ApplicationConfig()).create({
        ctrlPath: pathOf(root!),
        methodPath: '',
      }),
    ).toEqual(['/']);
    expect(descriptorOf(root!)).toMatchObject({ url: '/' });
  });

  test('a router at the root of the URLs still takes the namespace of its folder', async () => {
    const { default: root } = await import('../test/fixtures/routing/ns-root/router');
    const module = await root;
    const [shop] = nestedIn(module);
    expect(pathsOf(shop!)).toEqual(['list']);
    expect(namespacesOf(shop!)).toEqual([['shop']]);
  });

  test('`namespace: true` in a folder whose name is no name for a namespace fails', async () => {
    const { default: root } = await import('../test/fixtures/routing/odd-names/router');
    await expect(root).rejects.toThrow(
      /odd-names[/\\]2fa[/\\]router\.ts: its namespace, "2fa", is not a name for a namespace: .* Give `namespace` a string\./,
    );
  });

  test('a router made with router() in the folder of another fails, with the lines that make it a subrouter', async () => {
    const { default: outer } = await import('../test/fixtures/routing/no-inherit/outer/router');
    await expect(outer).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${shown('no-inherit/outer/inner/router.ts')} is made with router() but ` +
        `is in the folder of ${shown('no-inherit/outer/router.ts')}. A router inside another ` +
        "router's folder is its subrouter:\n\n" +
        "  import router from '../router';\n\n" +
        '  export default router.subrouter({ ... });\n\n' +
        "A router a module imports goes outside the folders of the app's routers.",
    );
  });

  test('a file named as a router file that throws what is no Error fails with it, and why it was loaded', async () => {
    const { default: root } = await import('../test/fixtures/routing/thrown/router');
    const failure = await root.then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure?.message).toMatch(
      /loaded .*thrown[/\\]string[/\\]router\.ts, which has the name of a router file, to see whether it is one, and it threw: not an Error$/,
    );
    expect(failure?.cause).toBe('not an Error');
  });

  test('a router file in the folder of another router that exports its router by name fails: a router file default-exports its router', async () => {
    const { default: above } = await import('../test/fixtures/routing/by-hand/router');
    await expect(above).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${shown('by-hand/kept/router.ts')} exports a router by name, in the ` +
        `folder of ${shown('by-hand/router.ts')}. A router file default-exports its router, a ` +
        'subrouter of the router of the folder above:\n\n' +
        "  import router from '../router';\n\n" +
        '  export default router.subrouter({ ... });',
    );
  });
});

describe('an endpoint file another endpoint imports', () => {
  test('is served by its own router, though a router before it imported it first', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'a/router.ts': { subrouter: {} },
      // Loaded first, as `a` sorts before `b`: it imports what `b`'s endpoint file exports.
      'a/x.endpoint.ts':
        "import { shape } from '../b/y.endpoint.ts';\nimport router from './router.ts';\n\n" +
        'export default router.query({ handler: () => shape });\n',
      'b/router.ts': { subrouter: {} },
      'b/y.endpoint.ts':
        "import router from './router.ts';\n\nexport const shape = 'y';\n\n" +
        "export default router.query({ handler: () => 'y' });\n",
    });
    await (
      await t.load('router.ts')
    ).default;
    const b = await (await t.load('b/router.ts')).default;
    expect(pathsOf(b)).toEqual(['b/y']);
    const a = await (await t.load('a/router.ts')).default;
    expect(pathsOf(a)).toEqual(['a/x']);
  });
});
