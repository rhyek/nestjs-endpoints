import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { z } from 'zod';
import { AppModule } from '../src/app.module';
import crateRouter from '../src/crate/router';
import api from './api';
import { createApp } from './create-app';
import { openApiDocument, schemaRefs } from './openapi-document';

/** A running app of `module` alone. */
async function appOf(module: object) {
  const moduleFixture = await Test.createTestingModule({ imports: [module as never] }).compile();
  return (await createApp(moduleFixture)).app;
}

async function documentOf(module: object, configure?: Parameters<typeof openApiDocument>[1]) {
  const app = await appOf(module);
  try {
    return openApiDocument(app, configure);
  } finally {
    await app.close();
  }
}

/** A module of `controllers`, as a test's own little app. */
function moduleOf(...controllers: unknown[]) {
  @Module({ controllers: controllers as never[] })
  class TestModule {}
  return TestModule;
}

describe('the document @nestjs/swagger builds from the endpoints alone', () => {
  test('has every schema its operations and schemas refer to', async () => {
    const document = await documentOf(AppModule);
    const schemas = document.components?.schemas ?? {};

    const referred = [...schemaRefs(document.paths), ...schemaRefs(schemas)];
    expect(referred.length).toBeGreaterThan(50);
    expect(referred.filter((name) => !(name in schemas))).toEqual([]);
  });

  test('lists the path parameters an endpoint has from its routers', async () => {
    const document = await documentOf(AppModule);
    const operation = (document.paths['/venues/{venueId}/tables/{tableId}/view'] as any).post;
    expect(operation.parameters).toMatchObject([
      { name: 'venueId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      { name: 'tableId', in: 'path', required: true, schema: { type: 'number' } },
    ]);
    expect(operation['x-namespace']).toEqual(['venues', 'tables']);
  });

  test("has every path parameter of an endpoint's URL, a string where its `path` doesn't declare it", async () => {
    const document = await documentOf(
      moduleOf(
        api.mutation({ route: '/drafts/:slug/publish', handler: () => null }),
        api.query({
          route: '/orgs/:orgId/members/:memberId',
          path: z.object({ memberId: z.coerce.number() }),
          handler: () => null,
        }),
      ),
    );
    expect((document.paths['/drafts/{slug}/publish'] as any).post.parameters).toEqual([
      { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
    ]);
    expect((document.paths['/orgs/{orgId}/members/{memberId}'] as any).post.parameters).toEqual([
      { name: 'orgId', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'memberId', in: 'path', required: true, schema: { type: 'number' } },
    ]);
  });

  test('has the success status an endpoint answers, an HttpCode of its decorators being one', async () => {
    const document = await documentOf(AppModule);
    expect((document.paths['/receipt'] as any).post.responses).toEqual({
      '201': {
        description: 'The receipt issued',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ReceiptOutput' } },
        },
      },
    });
  });

  test("has a header parameter for each of an endpoint's headers, required as its schema says", async () => {
    const document = await documentOf(AppModule);
    expect((document.paths['/tenant'] as any).get.parameters).toEqual([
      { name: 'full', in: 'query', required: false, schema: { type: 'boolean' } },
      {
        name: 'x-tenant',
        in: 'header',
        required: true,
        description: 'The tenant the request is for',
        schema: { type: 'string', minLength: 1, description: 'The tenant the request is for' },
      },
      {
        name: 'x-limit',
        in: 'header',
        required: false,
        schema: { type: 'integer', minimum: -9007199254740991, maximum: 9007199254740991 },
      },
    ]);
  });

  test('has the path, the name and the path parameters of an endpoint whose URL has text beside a parameter', async () => {
    const one = (path: string) =>
      api.query({ route: path, path: z.object({ name: z.string() }), handler: () => null });
    const document = await documentOf(
      moduleOf(one('files/:name/view'), one('files/named/:name.json')),
    );
    // As the endpoints describe themselves to the generated clients.
    const operations = Object.entries(document.paths).map(([path, { post }]) => ({
      path,
      operationId: post!.operationId,
      params: post!.parameters?.map((parameter) => ('name' in parameter ? parameter.name : '')),
    }));
    expect(operations.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: '/files/{name}/view', operationId: 'FilesView', params: ['name'] },
      { path: '/files/named/{name}.json', operationId: 'FilesNamedJson', params: ['name'] },
    ]);
  });

  test('is the same under the OpenAPI version the schemas are written for', async () => {
    const document = await documentOf(AppModule);
    const versioned = await documentOf(AppModule, (builder) => builder.setOpenAPIVersion('3.1.1'));

    expect(versioned).toEqual({ ...document, openapi: '3.1.1' });
  });

  test('names a shared schema once per shape, whichever endpoint is registered first', async () => {
    const price = z
      .object({ amount: z.number(), currency: z.string().default('USD') })
      .meta({ id: 'OrderPrice' });
    const quote = api.mutation({
      route: '/order-price/quote',
      input: z.object({ price }),
      handler: () => ({}),
    });
    const read = api.query({
      route: '/order-price/read',
      output: z.object({ price }),
      handler: () => ({ price: { amount: 1, currency: 'USD' } }),
    });

    for (const module of [moduleOf(quote, read), moduleOf(read, quote)]) {
      const document = await documentOf(module);
      const schemas = document.components!.schemas as Record<string, any>;

      expect(schemas.OrderPrice.required).toEqual(['amount']);
      expect(schemas.OrderPriceOutput.required).toEqual(['amount', 'currency']);
      expect(schemas.OrderPriceReadOutput.properties.price).toEqual({
        $ref: '#/components/schemas/OrderPriceOutput',
      });
      expect(schemas.OrderPriceQuoteInput.properties.price).toEqual({
        $ref: '#/components/schemas/OrderPrice',
      });
    }
  });

  test('names a shared schema by the app it documents, not by another app in the process', async () => {
    const weight = z
      .object({ grams: z.number(), unit: z.string().default('g') })
      .meta({ id: 'ParcelWeight' });
    const send = api.mutation({
      route: '/parcel/send',
      input: z.object({ weight }),
      handler: () => ({}),
    });
    const track = api.query({
      route: '/parcel/track',
      output: z.object({ weight }),
      handler: () => ({ weight: { grams: 1, unit: 'g' } }),
    });

    // An app that only answers with the schema has one shape of it, under its own name.
    const tracking = await documentOf(moduleOf(track));
    expect(Object.keys(tracking.components!.schemas!).sort()).toEqual([
      'ParcelTrackOutput',
      'ParcelWeight',
    ]);
    expect((tracking.components!.schemas as any).ParcelWeight.required).toEqual(['grams', 'unit']);

    // An app that also takes it has both.
    const both = await documentOf(moduleOf(send, track));
    expect(Object.keys(both.components!.schemas!).sort()).toEqual([
      'ParcelSendInput',
      'ParcelTrackOutput',
      'ParcelWeight',
      'ParcelWeightOutput',
    ]);

    // And the first app's document is the same after the second app was created.
    expect(await documentOf(moduleOf(track))).toEqual(tracking);
  });

  test("names the shared schemas of a router's endpoints that no app has instantiated yet", async () => {
    // Its endpoints inject a request-scoped provider: each is created per request.
    const document = await documentOf(crateRouter);

    expect(Object.keys(document.components!.schemas!).sort()).toEqual([
      'CrateMeasureOutput',
      'CratePackInput',
      'CrateSize',
      'CrateSizeOutput',
    ]);
  });

  test('is not broken by another app whose endpoints disagree on a schema', async () => {
    const stock = api.query({
      route: '/warehouse/stock',
      output: z.object({ units: z.number() }),
      handler: () => ({ units: 1 }),
    });
    // Two schemas under one id.
    const move = api.mutation({
      route: '/warehouse/move',
      input: z.object({ bin: z.object({ aisle: z.string() }).meta({ id: 'WarehouseBin' }) }),
      handler: () => ({}),
    });
    const relabel = api.mutation({
      route: '/warehouse/relabel',
      input: z.object({ bin: z.object({ label: z.number() }).meta({ id: 'WarehouseBin' }) }),
      handler: () => ({}),
    });
    // The app with the disagreement is the newer of the two, and still running.
    const sound = await appOf(moduleOf(stock));
    const unsound = await appOf(moduleOf(move, relabel));
    try {
      expect(() => openApiDocument(unsound)).toThrow(
        /"WarehouseBin" names two different input schemas/,
      );
      expect(openApiDocument(sound).paths).toHaveProperty('/warehouse/stock');
    } finally {
      await sound.close();
      await unsound.close();
    }
  });

  test('reads a literal as a one-value enum and keeps the first of several examples', async () => {
    // What `@nestjs/swagger` does to every schema it is given as a Standard Schema.
    const label = api.query({
      route: '/parcel/label',
      output: z.object({
        kind: z.literal('label'),
        carrier: z.string().meta({ examples: ['dhl', 'ups'] }),
      }),
      handler: () => ({ kind: 'label' as const, carrier: 'dhl' }),
    });

    const document = await documentOf(moduleOf(label));

    expect((document.components!.schemas as any).ParcelLabelOutput.properties).toEqual({
      kind: { type: 'string', enum: ['label'] },
      carrier: { type: 'string', example: 'dhl' },
    });
  });

  test("gives a parameter its schema's description", async () => {
    const find = api.query({
      route: '/parcel/find',
      method: 'get',
      query: z.object({ code: z.string().describe('The tracking code') }),
      handler: () => ({}),
    });

    const document = await documentOf(moduleOf(find));

    expect((document.paths['/parcel/find'] as any).get.parameters).toEqual([
      {
        name: 'code',
        in: 'query',
        required: true,
        description: 'The tracking code',
        schema: { type: 'string', description: 'The tracking code' },
      },
    ]);
  });
});
