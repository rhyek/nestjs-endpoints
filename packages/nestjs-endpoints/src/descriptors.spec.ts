import {
  INestApplication,
  INestApplicationContext,
  Module,
  Type,
  Version,
  VersioningType,
} from '@nestjs/common';
import {
  AbstractHttpAdapter,
  ApplicationConfig,
  ModulesContainer,
  NestFactory,
  RouterModule,
} from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import root from '../test/fixtures/routing/unit/router';
import { tree } from '../test/routing';
import { collectDescriptors, EndpointDescriptor, filterDescriptors } from './descriptors';

const apps: INestApplicationContext[] = [];

const descriptorsOf = (app: INestApplicationContext) =>
  collectDescriptors(app.get(ModulesContainer), app.get(ApplicationConfig));

async function describeApp(controllers: Type[]): Promise<EndpointDescriptor[]> {
  @Module({ controllers })
  class AppModule {}
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });
  apps.push(app);
  return descriptorsOf(app);
}

/** A real Nest application over an HTTP adapter that serves nothing. */
async function createHttpApp(
  controllers: Type[],
  imports: NonNullable<Parameters<typeof Module>[0]['imports']> = [],
): Promise<INestApplication> {
  @Module({ controllers, imports })
  class AppModule {}
  const adapter = {
    // `NestFactory.create` takes an object with `patch` for an HTTP adapter.
    patch() {},
    initHttpServer() {},
    getHttpServer() {
      return {};
    },
    getType() {
      return 'stub';
    },
    close() {},
  };
  const app = await NestFactory.create(AppModule, adapter as unknown as AbstractHttpAdapter, {
    logger: false,
  });
  apps.push(app);
  return app;
}

afterAll(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

test('path parameters from the route, typed by path', async () => {
  const typed = root.query({
    route: '/r/:id/view',
    path: z.object({ id: z.coerce.number() }),
    handler: () => null,
  });
  const untyped = root.query({
    route: '/u/:slug/view',
    handler: () => null,
  });
  const [r, u] = await describeApp([typed, untyped]);
  expect(r.url).toBe('/r/{id}/view');
  expect(r.pathParams).toEqual([{ name: 'id', schema: { type: 'number' } }]);
  expect(r.path?.json).toMatchObject({
    properties: { id: { type: 'number' } },
  });
  expect(u.path).toBeUndefined();
  expect(u.url).toBe('/u/{slug}/view');
  expect(u.pathParams).toEqual([{ name: 'slug', schema: { type: 'string' } }]);
});

test("an endpoint is a POST of its builder's kind by default", async () => {
  const find = root.query({ route: '/find', handler: () => null });
  const make = root.mutation({
    route: '/make-it',
    handler: () => null,
  });
  const fetch = root.query({
    route: '/fetch',
    method: 'get',
    handler: () => null,
  });
  const described = await describeApp([find, make, fetch]);
  expect(described.map((d) => [d.operationId, d.kind, d.method])).toEqual([
    ['Fetch', 'query', 'get'],
    ['Find', 'query', 'post'],
    ['MakeIt', 'mutation', 'post'],
  ]);
});

test('an endpoint takes each standard method a route can have', async () => {
  const methods = ['get', 'head', 'post', 'put', 'patch', 'delete', 'options'] as const;
  const endpoints = methods.map((method) =>
    root.query({ route: `/each/${method}`, method, handler: () => undefined }),
  );
  const described = await describeApp(endpoints);
  expect(described.map((d) => d.method).sort()).toEqual([...methods].sort());
});

test('query is split into search parameters', async () => {
  const search = root.query({
    route: '/search',
    query: z.object({ q: z.string(), n: z.coerce.number().optional() }),
    handler: () => null,
  });
  const [d] = await describeApp([search]);
  expect(d.method).toBe('post');
  expect(d.input).toBeUndefined();
  expect(d.query!.parameters.map((p) => p.name)).toEqual(['q', 'n']);
  expect(d.query!.parameters.map((p) => p.required)).toEqual([true, false]);
  expect(d.query!.json).toMatchObject({
    type: 'object',
    properties: { q: { type: 'string' }, n: { type: 'number' } },
    required: ['q'],
  });
  expect(d.query!.json.$ref).toBeUndefined();
});

test('a query with a meta id is split into search parameters', async () => {
  const search = root.query({
    route: '/named-search',
    method: 'get',
    query: z
      .object({ q: z.string(), n: z.coerce.number().optional() })
      .meta({ id: 'NamedSearchQuery' }),
    handler: () => null,
  });
  const [d] = await describeApp([search]);
  expect(d.query!.parameters).toEqual([
    { name: 'q', required: true, schema: { type: 'string' }, shape: 'value' },
    { name: 'n', required: false, schema: { type: 'number' }, shape: 'value' },
  ]);
  expect(d.query!.json).toEqual({
    $ref: '#/components/schemas/NamedSearchQuery',
  });
  expect(d.query!.components.NamedSearchQuery).toMatchObject({
    type: 'object',
    properties: { q: { type: 'string' }, n: { type: 'number' } },
  });
});

test('input and query together are a body and search parameters', async () => {
  const save = root.mutation({
    route: '/save',
    query: z.object({ draft: z.coerce.boolean() }),
    input: z.object({ name: z.string() }),
    handler: () => null,
  });
  const [d] = await describeApp([save]);
  expect(d.query!.parameters.map((p) => p.name)).toEqual(['draft']);
  expect(d.input!.json).toEqual({
    $ref: '#/components/schemas/SaveInput',
  });
});

test('a path with a meta id types the path parameters', async () => {
  const view = root.query({
    route: '/named/:id/view',
    path: z.object({ id: z.coerce.number() }).meta({ id: 'NamedViewParams' }),
    handler: () => null,
  });
  const [d] = await describeApp([view]);
  expect(d.pathParams).toEqual([{ name: 'id', schema: { type: 'number' } }]);
});

test('a GET endpoint with input throws, naming the file', () => {
  expect(() =>
    root.query({
      method: 'get',
      route: '/body',
      input: z.object({ a: z.string() }) as never,
      handler: () => null,
    }),
  ).toThrow(
    /^nestjs-endpoints: query\(\) in .*descriptors\.spec\.ts: a GET endpoint cannot declare `input`/,
  );
});

test('a method that may be a GET takes no input either', () => {
  const method = 'get' as 'get' | 'post';
  expect(() =>
    root.query({
      method,
      route: '/maybe-body',
      input: z.object({ a: z.string() }) as never,
      handler: () => null,
    }),
  ).toThrow(/a GET endpoint cannot declare `input`/);
});

test('a HEAD endpoint with input throws, naming the file', () => {
  expect(() =>
    root.query({
      method: 'head',
      route: '/head-body',
      input: z.object({ a: z.string() }) as never,
      handler: () => undefined,
    }),
  ).toThrow(
    /^nestjs-endpoints: query\(\) in .*descriptors\.spec\.ts: a HEAD endpoint cannot declare `input`/,
  );
});

test('a HEAD endpoint with output throws, naming the file', () => {
  expect(() =>
    root.query({
      method: 'head',
      route: '/head-output',
      output: z.object({ a: z.string() }) as never,
      handler: () => {
        throw new Error('never called');
      },
    }),
  ).toThrow(
    /^nestjs-endpoints: query\(\) in .*descriptors\.spec\.ts: a HEAD endpoint cannot declare `output`, since a HEAD response has no body\./,
  );
});

test('a method that may be a HEAD takes no input and no output either', () => {
  const method = 'head' as 'head' | 'post';
  expect(() =>
    root.query({
      method,
      route: '/maybe-head-body',
      input: z.object({ a: z.string() }) as never,
      handler: () => undefined,
    }),
  ).toThrow(/a HEAD endpoint cannot declare `input`/);
  expect(() =>
    root.query({
      method,
      route: '/maybe-head-output',
      output: z.object({ a: z.string() }) as never,
      handler: () => {
        throw new Error('never called');
      },
    }),
  ).toThrow(/a HEAD endpoint cannot declare `output`/);
});

test('a method that is not one of the seven throws, naming the file', () => {
  expect(() =>
    root.query({
      method: 'GET' as never,
      route: '/upper',
      handler: () => null,
    }),
  ).toThrow(
    /^nestjs-endpoints: query\(\) in .*descriptors\.spec\.ts: `method` must be one of 'get', 'head', 'post', 'put', 'patch', 'delete', 'options'; got "GET"\.$/,
  );
  expect(() =>
    root.mutation({
      method: 'trace' as never,
      route: '/trace',
      handler: () => null,
    }),
  ).toThrow(/^nestjs-endpoints: mutation\(\) in .*: `method` must be one of/);
});

test('a query that is not an object throws, naming where the endpoint is defined', () => {
  expect(() =>
    root.query({
      route: '/either',
      query: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) as never,
      handler: () => null,
    }),
  ).toThrow(
    /^nestjs-endpoints: The query of query\(\) in .*descriptors\.spec\.ts must be an object schema/,
  );
});

test('a path that is not an object throws, naming the endpoint', () => {
  expect(() =>
    root.query({
      route: '/either/:id',
      path: z.union([z.object({ id: z.string() }), z.object({ id: z.number() })]) as never,
      handler: () => null,
    }),
  ).toThrow('The path of endpoint "Either" (POST /either/:id) must be an object schema');
});

test('input is a named body', async () => {
  const create = root.mutation({
    route: '/things/create',
    input: z.object({ name: z.string() }),
    handler: () => null,
  });
  const [d] = await describeApp([create]);
  expect(d.operationId).toBe('ThingsCreate');
  expect(d.method).toBe('post');
  expect(d.input!.json).toEqual({
    $ref: '#/components/schemas/ThingsCreateInput',
  });
  expect(d.input!.components.ThingsCreateInput).toMatchObject({
    type: 'object',
    properties: { name: { type: 'string' } },
  });
  expect(d.query).toBeUndefined();
});

test('the output is the body of its success response', async () => {
  const make = root.mutation({
    route: '/make',
    output: z.object({ id: z.number() }).meta({ description: 'Made' }),
    handler: () => ({ id: 1 }),
  });
  const none = root.mutation({ route: '/make-none', handler: () => null });
  const [d, n] = await describeApp([make, none]);
  expect(d.output!.json).toEqual({ $ref: '#/components/schemas/MakeOutput' });
  expect(n.output).toBeUndefined();
});

test("a schema's description describes the response or the request body it is, per endpoint", async () => {
  const user = z.object({ id: z.number() });
  const shown = root.query({
    route: '/described/shown',
    output: user.meta({ description: 'The user' }),
    handler: () => ({ id: 1 }),
  });
  const made = root.mutation({
    route: '/described/made',
    input: z.object({ name: z.string() }).describe('Who to make'),
    output: user.meta({ description: 'Made' }),
    handler: () => ({ id: 1 }),
  });
  const plain = root.mutation({
    route: '/described/plain',
    input: z.object({ name: z.string() }),
    output: user,
    handler: () => ({ id: 1 }),
  });
  const app = await createHttpApp([shown, made, plain]);
  const { paths } = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  const operation = (name: string) => Object.values(paths[`/described/${name}`]!)[0];
  expect(operation('shown').responses).toMatchObject({ 200: { description: 'The user' } });
  expect(operation('made').responses).toEqual({
    200: expect.objectContaining({ description: 'Made' }),
  });
  expect(operation('made').requestBody).toMatchObject({ description: 'Who to make' });
  expect(operation('plain').responses).toMatchObject({ 200: { description: '' } });
  expect(operation('plain').requestBody).not.toHaveProperty('description');
});

test('an output that is no Zod schema throws, naming the file', () => {
  expect(() =>
    root.query({
      route: '/by-status',
      output: { 200: z.object({ id: z.number() }), 404: z.string() } as never,
      handler: () => {
        throw new Error('never called');
      },
    }),
  ).toThrow(
    /^nestjs-endpoints: query\(\) in .*descriptors\.spec\.ts: `output` must be a Zod schema\./,
  );
});

test('two apps each collect their own endpoints', async () => {
  const one = root.query({ route: '/one', handler: () => 1 });
  const two = root.query({ route: '/two', handler: () => 2 });
  const three = root.query({ route: '/three', handler: () => 3 });
  const first = await describeApp([two, one]);
  const second = await describeApp([three]);
  expect(first.map((d) => d.operationId)).toEqual(['One', 'Two']);
  expect(second.map((d) => d.operationId)).toEqual(['Three']);
});

test('paths carry the global prefix, except the routes it excludes', async () => {
  const view = root.query({
    route: '/p/:id/view',
    handler: () => null,
  });
  const health = root.query({ route: '/health', handler: () => null });
  const app = await createHttpApp([view, health]);
  app.setGlobalPrefix('api/', { exclude: ['health'] });
  expect(descriptorsOf(app).map((d) => d.url)).toEqual(['/api/p/{id}/view', '/health']);
});

test('paths carry the URI version, by default or by the method', async () => {
  const plain = root.query({ route: '/plain', handler: () => null });
  const pinned = root.query({
    route: '/pinned',
    decorators: [Version('2')],
    handler: () => null,
  });
  const app = await createHttpApp([plain, pinned]);
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  expect(descriptorsOf(app).map((d) => d.url)).toEqual(['/api/v1/plain', '/api/v2/pinned']);
});

test('an endpoint served under several versions takes the first path', async () => {
  const both = root.query({
    route: '/both',
    decorators: [Version(['1', '2'])],
    handler: () => null,
  });
  const app = await createHttpApp([both]);
  app.enableVersioning({ type: VersioningType.URI });
  expect(descriptorsOf(app).map((d) => d.url)).toEqual(['/v1/both']);
});

test('an endpoint served under no version keeps the path it was set up with', async () => {
  const none = root.query({
    route: '/r/:id/view',
    decorators: [Version([])],
    handler: () => null,
  });
  const app = await createHttpApp([none]);
  app.enableVersioning({ type: VersioningType.URI });
  expect(descriptorsOf(app).map((d) => d.url)).toEqual(['/r/{id}/view']);
});

test('paths carry the module path a RouterModule mounts them under', async () => {
  const list = root.query({
    route: '/users/list',
    handler: () => null,
  });
  const top = root.query({ route: '/top', handler: () => null });
  @Module({ controllers: [list] })
  class AdminModule {}
  const app = await createHttpApp(
    [top],
    [AdminModule, RouterModule.register([{ path: 'admin', module: AdminModule }])],
  );
  app.setGlobalPrefix('api');
  expect(descriptorsOf(app).map((d) => d.url)).toEqual(['/api/admin/users/list', '/api/top']);
});

test('an endpoint two modules mount is described once, under the first', async () => {
  const list = root.query({ route: '/twice/list', handler: () => null });
  @Module({ controllers: [list] })
  class FirstModule {}
  @Module({ controllers: [list] })
  class SecondModule {}
  const mounted = (...modules: Type[]) => [
    ...modules,
    RouterModule.register([{ path: 'second', module: SecondModule }]),
  ];
  const paths = async (...modules: Type[]) =>
    descriptorsOf(await createHttpApp([], mounted(...modules))).map((d) => d.url);
  expect(await paths(FirstModule, SecondModule)).toEqual(['/twice/list']);
  expect(await paths(SecondModule, FirstModule)).toEqual(['/second/twice/list']);
});

test('every descriptor path is a path of the OpenAPI document', async () => {
  const plain = root.query({ route: '/plain', handler: () => null });
  const both = root.query({
    route: '/both',
    decorators: [Version(['2', '1'])],
    handler: () => null,
  });
  const list = root.query({
    route: '/users/list',
    handler: () => null,
  });
  @Module({ controllers: [list] })
  class AdminModule {}
  const app = await createHttpApp(
    [plain, both],
    [AdminModule, RouterModule.register([{ path: 'admin', module: AdminModule }])],
  );
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  const paths = descriptorsOf(app).map((d) => d.url);
  expect(paths).toEqual(['/api/v1/admin/users/list', '/api/v1/plain', '/api/v2/both']);
  for (const path of paths) {
    expect(document.paths[path]).toBeDefined();
  }
});

test('the OpenAPI document has the endpoints of a router another lists, under both base paths', async () => {
  const shared = await tree({
    'router.ts': { router: { baseRoute: 'shared', namespace: 'shared' } },
    'ping.endpoint.ts': {
      query: {
        route: 'ping',
        method: 'get',
        output: z.object({ pong: z.boolean() }).meta({ id: 'Pong' }),
        handler: () => ({ pong: true }),
      },
    },
  });
  const listed = (await shared.load('router.ts')).default;
  const listing = await tree({
    'router.ts': {
      router: { baseRoute: 'api', externalRouters: [listed.register({ baseRoute: 'common' })] },
    },
  });
  const app = await createHttpApp([], [(await listing.load('router.ts')).default]);
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  expect(descriptorsOf(app).map((d) => [d.url, d.namespaceChain])).toEqual([
    ['/api/common/ping', ['shared']],
  ]);
  expect(document.paths['/api/common/ping']?.get?.operationId).toBe('ApiCommonPing');
  expect(document.components?.schemas).toHaveProperty('Pong');
});

test('each operation of the OpenAPI document carries its kind', async () => {
  const find = root.query({ route: '/kind/find', handler: () => null });
  const make = root.mutation({
    route: '/kind/make',
    handler: () => null,
  });
  const fetch = root.query({
    route: '/kind/fetch',
    method: 'get',
    handler: () => null,
  });
  const app = await createHttpApp([find, make, fetch]);
  const { paths } = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  expect(paths).toMatchObject({
    '/kind/find': { post: { 'x-endpoint-kind': 'query' } },
    '/kind/make': { post: { 'x-endpoint-kind': 'mutation' } },
    '/kind/fetch': { get: { 'x-endpoint-kind': 'query' } },
  });
});

test('the OpenAPI document gives an endpoint without output a 200', async () => {
  const purge = root.mutation({ route: '/purge', handler: () => null });
  const app = await createHttpApp([purge]);
  const { paths } = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  expect(Object.keys(paths['/purge'].post!.responses)).toEqual(['200']);
});

test('the OpenAPI document has HEAD and OPTIONS operations, a HEAD one with no response body', async () => {
  const exists = root.query({ route: '/thing', method: 'head', handler: () => undefined });
  const allow = root.query({
    route: '/thing',
    method: 'options',
    output: z.object({ methods: z.array(z.string()) }),
    handler: () => ({ methods: ['HEAD', 'OPTIONS'] }),
  });
  const app = await createHttpApp([exists, allow]);
  const { paths } = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  expect(paths['/thing']!.head!.responses).toEqual({ '200': { description: '' } });
  expect(paths['/thing']!.options!.responses['200']).toHaveProperty('content');
});

test('filterDescriptors keeps listed top-level namespaces', () => {
  const withChain = (namespaceChain: string[]) =>
    ({ operationId: namespaceChain.join('.'), namespaceChain }) as Pick<
      EndpointDescriptor,
      'operationId' | 'namespaceChain'
    > as EndpointDescriptor;
  const descriptors = [withChain(['admin', 'users']), withChain(['public']), withChain([])];
  expect(filterDescriptors(descriptors, undefined)).toEqual(descriptors);
  expect(filterDescriptors(descriptors, ['admin']).map((d) => d.operationId)).toEqual([
    'admin.users',
  ]);
  expect(filterDescriptors(descriptors, ['users'])).toEqual([]);
});
