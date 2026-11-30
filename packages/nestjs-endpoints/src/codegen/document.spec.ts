import { HttpCode, type INestApplication, Module, type Type, VersioningType } from '@nestjs/common';
import {
  AbstractHttpAdapter,
  ApplicationConfig,
  ModulesContainer,
  NestFactory,
  RouterModule,
} from '@nestjs/core';
import { ApiBearerAuth, ApiResponse, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import { expectSameDocument } from '../../../test/test-app-express/test/documents';
import { shapes } from '../../test/endpoint-shapes';
import { collectDescriptors } from '../descriptors';
import { router } from '../endpoint-router';
import { NestjsEndpoints } from '../nestjs-endpoints';
import { mergeSharedSchemas } from '../shared-schemas';
import { clientDocument, type OpenApiDocument } from './document';

// The document codegen builds of an app's endpoints is the one the app builds itself with
// `SwaggerModule.createDocument()`, for endpoints with no `@nestjs/swagger` decorators of their
// own: the same paths and methods, the same operations, and the same components. Only the two
// rewrites `@nestjs/swagger` makes of a schema it is given, a `const` as a one-value `enum` and
// `examples` as its first `example`, are left out of codegen's (see `expectSameDocument`).

// Builds the spec's endpoints, each set up as it is built: the router itself is never loaded.
const r = router();
const h = () => null as never;

const apps: INestApplication[] = [];
afterAll(() => Promise.all(apps.map((app) => app.close())));

type Configure = (app: INestApplication) => void;

/** A running app over an HTTP adapter that serves nothing, with `configure` applied. */
async function runningApp(
  imports: (Type | ReturnType<typeof RouterModule.register>)[],
  controllers: Type[],
  configure?: Configure,
) {
  @Module({ imports, controllers })
  class AppModule {}
  const adapter = {
    // `NestFactory.create` takes an object with `patch` for an HTTP adapter.
    patch() {},
    initHttpServer() {},
    getHttpServer: () => ({}),
    getType: () => 'express',
    close() {},
  };
  const app = await NestFactory.create(AppModule, adapter as unknown as AbstractHttpAdapter, {
    logger: false,
  });
  configure?.(app);
  apps.push(app);
  return app;
}

/** The app's own document, and the one codegen builds of its endpoints. */
async function documentsOf(
  controllers: Type[],
  { imports = [], configure }: { imports?: never[]; configure?: Configure } = {},
) {
  const app = await runningApp(imports, controllers, configure);
  const own = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setOpenAPIVersion('3.1.1').build(),
  ) as unknown as OpenApiDocument;
  const descriptors = collectDescriptors(app.get(ModulesContainer), app.get(ApplicationConfig));
  return { own, codegen: clientDocument(descriptors, mergeSharedSchemas(descriptors)) };
}

/** Expects codegen's document of the app of `controllers` to be the app's own. */
async function expectEqual(controllers: Type[], options?: Parameters<typeof documentsOf>[1]) {
  const { own, codegen } = await documentsOf(controllers, options);
  expectSameDocument(own, codegen);
  return { own, codegen };
}

describe("codegen's document is the app's own", () => {
  test.each(Object.keys(shapes))('for endpoints of the shape %s', async (shape) => {
    await expectEqual(shapes[shape]() as Type[]);
  });

  test('under a global prefix and URI versioning with a default version', async () => {
    const { codegen } = await expectEqual(
      [r.query({ route: '/orders/list', output: z.array(z.number()), handler: h })],
      {
        configure: (app) => {
          app.setGlobalPrefix('api');
          app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
        },
      },
    );
    expect(Object.keys(codegen.paths)).toEqual(['/api/v1/orders/list']);
  });

  test("under a RouterModule's path", async () => {
    @Module({ controllers: [r.query({ route: '/list', handler: h })] })
    class Mounted {}
    const { codegen } = await expectEqual([], {
      imports: [Mounted, RouterModule.register([{ path: 'mounted', module: Mounted }])] as never[],
    });
    expect(Object.keys(codegen.paths)).toEqual(['/mounted/list']);
  });

  test('with tags, a summary and a description', async () => {
    const { codegen } = await expectEqual([
      r.query({
        route: '/shop/items',
        summary: 'Items',
        description: 'Every item, a page at a time.',
        tags: ['catalog'],
        handler: h,
      }),
      r.query({ route: '/orders/recent', handler: h }),
    ]);
    expect(codegen.paths['/shop/items'].post).toMatchObject({
      summary: 'Items',
      description: 'Every item, a page at a time.',
      tags: ['shop', 'catalog'],
    });
    expect(codegen.paths['/orders/recent'].post).toMatchObject({ summary: '', tags: ['orders'] });
  });

  test("in a router's namespace", async () => {
    const { default: root } = await import('../../test/fixtures/routing/ns-root/router');
    const { codegen } = await expectEqual([], {
      imports: [NestjsEndpoints.forRoot({ router: root })] as never[],
    });
    expect(codegen.paths['/list'].post).toMatchObject({ 'x-namespace': ['shop'] });
  });

  test('with each success status an HttpCode sets, and none', async () => {
    const { codegen } = await expectEqual([
      r.mutation({
        route: '/made',
        output: z.object({ id: z.number() }),
        decorators: [HttpCode(201)],
        handler: h,
      }),
      r.mutation({ route: '/queued', decorators: [HttpCode(202)], handler: h }),
      r.mutation({ route: '/gone', decorators: [HttpCode(204)], handler: h }),
      r.query({ route: '/probe/:id', method: 'head', handler: h }),
      r.query({ route: '/allowed', method: 'options', output: z.array(z.string()), handler: h }),
    ]);
    expect(Object.keys(codegen.paths['/made'].post.responses as object)).toEqual(['201']);
    expect(Object.keys(codegen.paths['/gone'].post.responses as object)).toEqual(['204']);
  });

  test('with descriptions that are empty', async () => {
    await expectEqual([
      r.mutation({
        route: '/notes/save',
        input: z.object({ text: z.string() }).describe(''),
        query: z.object({ draft: z.string().describe('') }),
        headers: z.object({ 'x-note': z.string().describe('') }),
        output: z.object({ id: z.number() }).describe(''),
        description: '',
        handler: h,
      }),
    ]);
  });

  test('with a `path` key its URL lacks, which is no path parameter', async () => {
    const { codegen } = await expectEqual([
      r.query({
        route: '/items/:id',
        path: z.object({ id: z.string(), other: z.string() }),
        handler: h,
      }),
    ]);
    expect(codegen.paths['/items/{id}'].post.parameters).toEqual([
      expect.objectContaining({ name: 'id', in: 'path' }),
    ]);
  });

  test('with headers of every kind of value', async () => {
    await expectEqual([
      r.query({
        route: '/plans',
        headers: z.object({
          'x-nullable': z.string().nullable(),
          'x-union': z.union([z.coerce.number(), z.literal('all')]),
          'x-plan': z.enum(['free', 'paid']).meta({ id: 'Plan', description: 'The plan' }),
          'x-optional': z.coerce
            .number()
            .int()
            .optional()
            .meta({ examples: [1, 2] }),
        }),
        handler: h,
      }),
    ]);
  });

  // Each app is documented while it is the newest in the process.
  test('for the newest of two apps in one process, with its own shared schemas', async () => {
    const Address = z
      .object({ city: z.string(), country: z.string().default('GT') })
      .meta({ id: 'Address' });
    const save = r.mutation({
      route: '/addresses/save',
      input: z.object({ address: Address }),
      handler: h,
    });
    const view = r.query({
      route: '/addresses/view',
      output: z.object({ address: Address }),
      handler: h,
    });
    const both = await expectEqual([save, view]);
    // A newer app that mounts one of them, whose schemas have no twin.
    const one = await expectEqual([view]);
    expect(both.codegen.components?.schemas).toHaveProperty('AddressOutput');
    expect(one.codegen.components?.schemas).not.toHaveProperty('AddressOutput');
  });

  test('with the components of ids a `$ref` escapes, and their twins', async () => {
    const { codegen } = await expectEqual(shapes.escapedIds() as Type[]);
    expect(Object.keys(codegen.components?.schemas ?? {})).toEqual(
      expect.arrayContaining(['billing/Invoice', 'billing/InvoiceOutput', 'notes~Draft']),
    );
  });
});

test("a document without one of its components, or any, is not the app's own", async () => {
  const { own, codegen } = await documentsOf(shapes.sharedTwin() as Type[]);
  const schemas = codegen.components!.schemas!;
  const [first] = Object.keys(schemas);
  const without = (names: string[]) => ({
    ...codegen,
    components: {
      schemas: Object.fromEntries(Object.entries(schemas).filter(([n]) => !names.includes(n))),
    },
  });
  expect(() => expectSameDocument(own, without([first]))).toThrow('to deeply equal');
  expect(() => expectSameDocument(own, without(Object.keys(schemas)))).toThrow('to deeply equal');
});

test("an endpoint's own decorators change the app's document, never codegen's", async () => {
  const plain = r.query({ route: '/lines', output: z.object({ id: z.number() }), handler: h });
  const decorated = r.query({
    route: '/lines',
    output: z.object({ id: z.number() }),
    decorators: [ApiResponse({ status: 401, description: 'Signed out' }), ApiBearerAuth()],
    handler: h,
  });
  const before = await documentsOf([plain]);
  const after = await documentsOf([decorated]);
  expect(after.codegen).toEqual(before.codegen);
  expect(after.own.paths['/lines'].post).toMatchObject({ security: [{ bearer: [] }] });
});
