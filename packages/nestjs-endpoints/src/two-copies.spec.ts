import { type DynamicModule, Logger, Module } from '@nestjs/common';
import { ApplicationConfig, ModulesContainer, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import { expectSameDocument } from '../../test/test-app-express/test/documents';
import basicRouter from '../test/fixtures/routing/basic/router';
import { pathOf, pathsOf, start, tree } from '../test/routing';
import { rootOf } from './app-root';
import { clientDocument } from './codegen/document';
import { tagDescriptions } from './codegen/hash';
import { collectDescriptors } from './descriptors';
import { router } from './endpoint-router';
import { NestjsEndpoints } from './nestjs-endpoints';
import { shown } from './routing-files';
import { mergeSharedSchemas } from './shared-schemas';

// A process may load the package from two places: an app's own copy, and one a library of its
// monorepo resolved for itself. What either makes is the other's own.

/**
 * A second evaluation of the package: another copy, as far as its modules can tell. The files
 * a router imports from here on are evaluated with it too, as files of a library are.
 */
async function anotherCopy() {
  vi.resetModules();
  return import('./index');
}

// Once another copy is made, a file imported is evaluated afresh, one evaluated before too: a
// router of this copy is loaded before, so that its endpoint files are built with it. The files
// of the trees are written out in full, as one evaluated afresh reads a probe of its own, without
// the options `tree()` keeps.

/**
 * A router file of this copy: it reads this copy's `router()` off the probe, as `$lib` is the
 * copy the process evaluated last. `imports` are its own import lines.
 */
function ofThisCopy(options = '', imports = '') {
  return (
    `import { probe } from '$probe';\n${imports}\n` +
    "const { router } = probe.values.get('this copy') as typeof import('$lib');\n\n" +
    `export default router(${options});\n`
  );
}

/** Gives the files of a tree evaluated from here on this copy's `router()`, on their probe. */
async function giveThisCopy() {
  // The probe of the modules the process has now, which those files import.
  const { probe } = await import('../test/probe');
  probe.values.set('this copy', { router });
}

/** An endpoint file, built with the router of its folder. */
const endpointFile =
  "import router from './router.ts';\n\nexport default router.query({ handler: () => null });\n";

afterEach(() => {
  vi.restoreAllMocks();
});

const descriptorsOf = (app: Awaited<ReturnType<typeof start>>) =>
  collectDescriptors(app.get(ModulesContainer), app.get(ApplicationConfig));

describe('a router another copy of the package made', () => {
  test("is in an app beside this copy's root: its endpoints are described with the root's", async () => {
    const t = await tree({
      'app/router.ts': ofThisCopy(),
      'app/own.endpoint.ts': endpointFile,
      'shared/router.ts':
        "import { router } from '$lib';\n\n" +
        "export default router({ baseRoute: 'shared', namespace: 'shared', description: 'What the apps share' });\n",
      'shared/ping.endpoint.ts': endpointFile,
    });
    await giveThisCopy();
    const root = (await t.load('app/router.ts')).default;
    await root;
    await anotherCopy();
    const shared = (await t.load('shared/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot({ router: root }), shared);
    expect(
      descriptorsOf(app).map(({ url, namespaceChain }) => [url, namespaceChain.join('.')]),
    ).toEqual([
      ['/own', ''],
      ['/shared/ping', 'shared'],
    ]);
    expect(tagDescriptions().get('shared')).toBe('What the apps share');
  });

  test('is the root this copy reads, when the other made the root', async () => {
    const t = await tree({ 'router.ts': ofThisCopy() });
    await giveThisCopy();
    const mine = (await t.load('router.ts')).default;
    await mine;
    const other = await anotherCopy();
    const clients = () => [];
    const app = await start(other.NestjsEndpoints.forRoot({ clients }), mine);
    expect(rootOf(app.get(ModulesContainer))?.clients).toBe(clients);
  });

  test("serves the endpoint files of its folder, of which this copy's root warns of none", async () => {
    const t = await tree({
      // The app's module, in the folder above both routers: the one this copy's root looks in.
      'app.module.ts':
        "import { probe } from '$probe';\n\n" +
        "const { NestjsEndpoints } = probe.values.get('this copy') as typeof import('$lib');\n\n" +
        'export const root = (router: never) =>\n' +
        '  NestjsEndpoints.forRoot({ router, warnOfUnservedEndpoints: true });\n',
      'endpoints/router.ts': ofThisCopy(),
      'endpoints/own.endpoint.ts': endpointFile,
      'lib/router.ts':
        "import { router } from '$lib';\n\nexport default router({ baseRoute: 'lib' });\n",
      'lib/ping.endpoint.ts': endpointFile,
      // In the folder of no router.
      'stray/lost.endpoint.ts': 'export default null;\n',
    });
    const { probe } = await import('../test/probe');
    probe.values.set('this copy', { router, NestjsEndpoints });
    const own = (await t.load('endpoints/router.ts')).default;
    await own;
    const { root } = await t.load<{ root: (router: unknown) => Promise<DynamicModule> }>(
      'app.module.ts',
    );
    await anotherCopy();
    const lib = (await t.load('lib/router.ts')).default;
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const app = await start(root(own), lib);
    expect(descriptorsOf(app).map(({ url }) => url)).toEqual(['/lib/ping', '/own']);
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      `${shown(t.path('stray/lost.endpoint.ts'))} is in the folder of no router of this app, so ` +
        'it serves nothing: a router serves the endpoint files in its folder and the folders ' +
        'below it. Move it into the folder of the router it is built with, or give the app that ' +
        "router: NestjsEndpoints.forRoot({ router }) for the app's root.",
    ]);
  });

  test('counts as a router of the app: two with no root fail, as two of one copy do', async () => {
    const t = await tree({
      'mine/router.ts': ofThisCopy(),
      'other/router.ts': "import { router } from '$lib';\n\nexport default router();\n",
    });
    await giveThisCopy();
    const mine = (await t.load('mine/router.ts')).default;
    await mine;
    await anotherCopy();
    await expect(start(mine, (await t.load('other/router.ts')).default)).rejects.toThrow(
      'this app has 2 routers made with router() and no root',
    );
  });
});

describe('a router another copy of the package made, which a router of this copy lists', () => {
  test('is under it, and has its context and providers', async () => {
    const t = await tree({
      'clock.ts': 'export class Clock {}\n',
      'app/router.ts': ofThisCopy(
        "{ baseRoute: 'api', providers: [Clock], context: { inject: { clock: Clock } }, " +
          "externalRouters: [shared.register({ baseRoute: 'common' })] }",
        "import { Clock } from '../clock.ts';\nimport shared from '../shared/router.ts';\n",
      ),
      'shared/router.ts':
        "import { given, router } from '$lib';\nimport type { Clock } from '../clock.ts';\n\n" +
        "export default router({ baseRoute: 'shared', expects: { clock: given<Clock>() } });\n",
      'shared/ping.endpoint.ts':
        "import { Clock } from '../clock.ts';\nimport router from './router.ts';\n\n" +
        "export default router.query({ route: 'ping', handler: ({ clock }) => clock instanceof Clock });\n",
    });
    // The router this copy makes lists one made before it, by the other copy: its file is
    // evaluated after the other copy is made.
    await anotherCopy();
    await giveThisCopy();
    const root = (await t.load('app/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot({ router: root }));
    const ping = await t.endpoint('shared/ping.endpoint.ts');
    expect(pathOf(ping)).toBe('api/common/ping');
    expect(await app.get(ping, { strict: false }).invoke()).toBe(true);
  });
});

describe('an endpoint another copy of the package built', () => {
  test("is mounted by this copy's router that finds its file, where the folder places it", async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    // The folder's files are evaluated with the other copy, and so, again, is the router file
    // they import.
    await anotherCopy();
    const module = await basicRouter;
    expect(pathsOf(module)).toEqual(['a', 'b']);
    expect(warn).not.toHaveBeenCalled();
  });

  test("is documented with the shared schemas of the app this copy's codegen documents", async () => {
    const other = (await anotherCopy()).router();
    const Address = z
      .object({ city: z.string(), country: z.string().default('GT') })
      .meta({ id: 'Address' });
    @Module({
      controllers: [
        other.mutation({
          route: '/addresses/save',
          input: z.object({ address: Address }),
          handler: () => null,
        }),
        other.query({
          route: '/addresses/view',
          output: z.object({ address: Address }),
          handler: () => null as never,
        }),
      ],
    })
    class LibraryModule {}
    // As `nestjs-endpoints generate` creates it: nothing is instantiated.
    const context = await NestFactory.createApplicationContext(LibraryModule, {
      preview: true,
      logger: false,
    });
    try {
      const descriptors = collectDescriptors(
        context.get(ModulesContainer),
        context.get(ApplicationConfig),
      );
      const { components } = clientDocument(descriptors, mergeSharedSchemas(descriptors));
      // Its input and its output convert differently: the output is the twin's.
      expect(components!.schemas!.AddressesViewOutput).toMatchObject({
        properties: { address: { $ref: '#/components/schemas/AddressOutput' } },
      });
      expect(components!.schemas!.Address).toMatchObject({ required: ['city'] });
      expect(components!.schemas!.AddressOutput).toMatchObject({ required: ['city', 'country'] });
    } finally {
      await context.close();
    }
  });

  test("is in codegen's document as it is in the app's own", async () => {
    const other = (await anotherCopy()).router();
    const Address = z.object({ city: z.string() }).meta({ id: 'Address' });
    @Module({
      controllers: [
        other.query({
          route: '/addresses/view',
          query: z.object({ full: z.coerce.boolean().optional() }),
          output: z.object({ address: Address }),
          handler: () => null as never,
        }),
      ],
    })
    class LibraryModule {}
    const adapter = {
      patch() {},
      initHttpServer() {},
      getHttpServer: () => ({}),
      getType: () => 'express',
      close() {},
    };
    const app = await NestFactory.create(LibraryModule, adapter as never, { logger: false });
    try {
      const own = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setOpenAPIVersion('3.1.1').build(),
      );
      const descriptors = collectDescriptors(app.get(ModulesContainer), app.get(ApplicationConfig));
      expectSameDocument(
        own as never,
        clientDocument(descriptors, mergeSharedSchemas(descriptors)),
      );
    } finally {
      await app.close();
    }
  });

  test('is an endpoint of an app that mounts it by hand', async () => {
    const other = await anotherCopy();
    // Never loaded: it builds the endpoint, which is set up at once, outside any router's load.
    const byHand = other.router().query({ route: 'by-hand', handler: () => null });
    const app = await start(NestjsEndpoints.forRoot(), {
      module: class ByHandModule {},
      controllers: [byHand],
    });
    expect(descriptorsOf(app).map(({ url }) => url)).toEqual(['/by-hand']);
    expect(pathOf(byHand)).toBe('by-hand');
  });
});
