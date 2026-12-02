import { HttpCode, Module, Req, type Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import z from 'zod';
import clinic, { clinicParams } from '../test/fixtures/routing/unit/$clinicId/router';
import accounts from '../test/fixtures/routing/unit/accounts/router';
import clocked from '../test/fixtures/routing/unit/clocked/router';
import keyless from '../test/fixtures/routing/unit/keyless/router';
import root from '../test/fixtures/routing/unit/router';
import { Clock, Service, Users } from '../test/fixtures/routing/unit/services';
import signedIn, { ofRouter } from '../test/fixtures/routing/unit/signed-in/router';
import staff from '../test/fixtures/routing/unit/staff/router';
import { descriptorOf } from './descriptors';
import { type EndpointRouter, router } from './endpoint-router';
import { setupOf } from './endpoint-setups';
import { ZodValidationException } from './exceptions';
import { decorated } from './injections';
import type { MethodsMap } from './instance-members';
import { NamesBesideGuard } from './names-beside.guard';
import { parametersReader } from './object-parameters';
import { handleOf } from './router-handle';
import type { ObjectSchemaUnion } from './schema-options';

// The reader `parametersReader` decides on is wrapped, to count the
// decisions and the requests the reader reads.
vi.mock('./object-parameters', async (importOriginal) => {
  const original = await importOriginal<typeof import('./object-parameters')>();
  return {
    ...original,
    parametersReader: vi.fn((...args: Parameters<typeof original.parametersReader>) =>
      vi.fn(original.parametersReader(...args)),
    ),
  };
});
const decide = vi.mocked(parametersReader);

/** A router's file: the `routerFile` of a setup that finds the endpoints it builds its own. */
/** Where a router is, as the place it sets an endpoint up with names it. */
const routerOf = (builder: EndpointRouter<any, any, any>) => {
  const { file, site } = handleOf(builder);
  return { routerFile: file, routerSite: site };
};

/** What `decorated()` returns, for the maps the types are asserted on. */
type Decorated<T> = ReturnType<typeof decorated<T>>;

describe("a router's endpoint builders", () => {
  describe('give way to a key the endpoint declares itself', () => {
    const ofEndpoint = vi.fn();
    beforeEach(() => {
      ofRouter.mockClear();
      ofEndpoint.mockClear();
    });

    test('in injectOnRequest', () => {
      signedIn.query({
        route: 'own-on-request',
        injectOnRequest: { user: decorated<'endpoint'>(ofEndpoint) },
        handler: ({ user }) => {
          expectTypeOf(user).toEqualTypeOf<'endpoint'>();
          return null;
        },
      });
      expect(ofEndpoint).toHaveBeenCalledOnce();
      expect(ofRouter).not.toHaveBeenCalled();
    });

    test('in inject, though the router injects it on request', async () => {
      const cls = signedIn.query({
        route: 'own-inject',
        inject: { user: Service },
        handler: ({ user }) => {
          expectTypeOf(user).toEqualTypeOf<Service>();
          return user;
        },
      });
      expect(ofRouter).not.toHaveBeenCalled();
      // What Nest would set on the instance is what the handler is given.
      const service = new Service();
      await expect(Object.assign(new cls(), { user: service }).invoke()).resolves.toBe(service);
    });
  });

  test('take no key in injectOnRequest that the endpoint declares in inject, in the types', () => {
    // The handler has one parameter of each name.
    type Both = { user: Decorated<unknown> };
    type OfRoot = Parameters<typeof root.query<{ user: typeof Service }, Both>>[0];
    type OfAccounts = Parameters<typeof accounts.query<{ user: typeof Service }, Both>>[0];
    expectTypeOf<Both>().not.toExtend<OfRoot['injectOnRequest']>();
    expectTypeOf<Both>().not.toExtend<OfAccounts['injectOnRequest']>();
    // A name of its own is taken.
    type Other = { other: Decorated<unknown> };
    type Own = Parameters<typeof root.query<{ user: typeof Service }, Other>>[0];
    expectTypeOf<Other>().toExtend<Own['injectOnRequest']>();
  });

  test.each([
    ['a router that gives nothing', root],
    ['a router that gives a context', accounts],
  ])(
    'with %s, refuse a key the endpoint declares in both inject and injectOnRequest',
    (_, builders) => {
      expect(() =>
        builders.query({
          route: 'both-maps',
          inject: { user: Service },
          injectOnRequest: { user: decorated(vi.fn()) } as never,
          handler: () => null,
        }),
      ).toThrow(
        /^nestjs-endpoints: query\(\) in .*endpoint-fn\.spec.*: `user` is in both `inject` and `injectOnRequest`\./,
      );
    },
  );

  test('are checked against the router that sets the endpoint up', () => {
    const cls = accounts.query({ route: 'owned', handler: () => null });
    const setup = setupOf(cls)!;
    const place = {
      folder: process.cwd(),
      basePath: '',
      namespaceChain: [],
      ...routerOf(accounts),
    };
    expect(() =>
      setup({
        ...place,
        routerFile: '/app/billing/router.ts',
      }),
    ).toThrow(
      /endpoint-fn\.spec\.ts is in the folder of [\s\S]*billing[/\\]router\.ts but is built with [\s\S]*unit[/\\]accounts[/\\]router\.ts\. Build it with the router of its folder/,
    );
    expect(() => setup(place)).not.toThrow();
  });
});

describe("an endpoint's path", () => {
  /** Sets the endpoint up as `builder` does, under `basePath`. */
  const setUp = (cls: object, basePath = '', builder = root) =>
    setupOf(cls)!({
      folder: process.cwd(),
      namespaceChain: [],
      basePath,
      ...routerOf(builder),
    });

  test('fail where the URL a router gives the endpoint lacks one of their keys', () => {
    const cls = root.query({
      route: 'view',
      path: z.object({ clinicId: z.string(), visitId: z.string().optional() }),
      handler: () => null,
    });
    expect(() => setUp(cls, 'clinics/:clinicId')).toThrow(
      /endpoint-fn\.spec\.ts: its `path` includes `visitId`, but its URL, \/clinics\/:clinicId\/view, has no `:visitId`\. Remove it from `path`, or add it to the URL: a `\$visitId` folder or file name, or `:visitId` in `route`\./,
    );
  });

  test('fail so too when they are behind a transform', () => {
    const cls = root.query({
      route: 'view',
      path: z.object({ clinicId: z.string() }).transform((p) => p),
      handler: () => null,
    });
    expect(() => setUp(cls, 'clinics')).toThrow('its `path` includes `clinicId`');
  });

  test('are taken when each key is in the URL, a base path one too', () => {
    const cls = root.query({
      route: 'visits/:visitId',
      path: z.object({ clinicId: z.string(), visitId: z.coerce.number() }),
      handler: () => null,
    });
    expect(() => setUp(cls, 'clinics/:clinicId')).not.toThrow();
  });

  test.each([
    ['a wildcard', 'files/*rest', 'rest'],
    ['a parameter with text after it', 'files/:name.json', 'name'],
    ['a parameter in braces', 'files{/:folder}/list', 'folder'],
    ['the second parameter of a segment', 'moves/:fromId-:from', 'from'],
    ['a parameter with a quoted name', 'files/:"file-name"', 'file-name'],
  ])('are found in the URL as %s', (_, path, key) => {
    const cls = root.query({
      route: path,
      path: z.object({ [key]: z.string().optional() }),
      handler: () => null,
    });
    expect(() => setUp(cls)).not.toThrow();
  });

  test.each([
    ['a longer name that starts as theirs', 'files/:names'],
    ['a name that goes on with `$`', 'files/:name$x'],
    ['text that only looks like a parameter', String.raw`files/\:name`],
  ])('are not found in %s', (_, path) => {
    const cls = root.query({
      route: path,
      path: z.object({ name: z.string().optional() }),
      handler: () => null,
    });
    expect(() => setUp(cls)).toThrow('its `path` includes `name`');
  });

  test.each([
    ['files/:name.json', 'name', '/r/files/{name}.json', 'RFilesJson'],
    ['files/*rest', 'rest', '/r/files/{rest}', 'RFiles'],
    ['files{/:folder}/list', 'folder', '/r/files/{folder}/list', 'RFilesList'],
    ['files/:"file-name"/view', 'file-name', '/r/files/{file-name}/view', 'RFilesView'],
  ])('are described for the clients as the URL %s has them', (path, key, openApiPath, name) => {
    const cls = root.query({
      route: path,
      path: z.object({ [key]: z.string().optional() }),
      handler: () => null,
    });
    setUp(cls, 'r');
    const descriptor = descriptorOf(cls)!;
    expect(descriptor).toMatchObject({
      url: openApiPath,
      operationId: name,
      pathParams: [{ name: key }],
    });
  });

  test('are listed in the order the URL has them, whichever declares them', () => {
    const cls = clinic.query({
      route: ':region/clinics/:clinicId/visits/:visitId',
      path: z.object({ visitId: z.string(), region: z.string() }),
      handler: () => null,
    });
    setUp(cls, '', clinic);
    const descriptor = descriptorOf(cls)!;
    expect(descriptor.pathParams.map((p) => p.name)).toEqual(['region', 'clinicId', 'visitId']);
  });

  test('are not checked until a router sets the endpoint up', () => {
    // Built outside any router's load, it is set up at once, with no base path yet.
    expect(() =>
      root.query({
        route: 'view',
        path: z.object({ clinicId: z.string() }),
        handler: () => null,
      }),
    ).not.toThrow();
  });

  test('give the endpoint the guard that refuses a name beside one once, however often it is set up', () => {
    const cls = root.query({ route: 'view', handler: () => null });
    // Where it is defined, its URL has no parameter.
    expect(Reflect.getMetadata(GUARDS_METADATA, cls)).toBeUndefined();
    setUp(cls, 'lanes/:id');
    setUp(cls, 'lanes/:id');
    setUp(cls, 'other');
    expect(Reflect.getMetadata(GUARDS_METADATA, cls)).toEqual([NamesBesideGuard]);
  });
});

describe("a router's path", () => {
  const clinicId = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';

  test('are the path of an endpoint that declares none', async () => {
    const cls = clinic.query({
      route: ':clinicId/view',
      handler: ({ path, schemas }) => {
        expectTypeOf(path).toEqualTypeOf<{ clinicId: string }>();
        expect(schemas.path).toBe(clinicParams);
        return path;
      },
    });
    await expect(new cls().invoke({ path: { clinicId } })).resolves.toEqual({ clinicId });
    await expect(new cls().invoke({ path: { clinicId: 'no' } })).rejects.toThrow(
      ZodValidationException,
    );
    await expect(new cls().invoke()).rejects.toThrow(ZodValidationException);
  });

  test('with no key, leave invoke() its path to omit', async () => {
    const cls = keyless.query({ route: 'none', handler: ({ path }) => path });
    await expect(new cls().invoke()).resolves.toEqual({});
    await expect(new cls().invoke({ path: {} })).resolves.toEqual({});
    // An endpoint's own with no key, and its search params, too.
    const own = root.query({
      route: 'own-none',
      method: 'get',
      path: z.object({}),
      query: z.object({ q: z.string().optional() }),
      handler: ({ query }) => query,
    });
    await expect(new own().invoke()).resolves.toEqual({});
    await expect(new own().invoke({ query: { q: 'a' } })).resolves.toEqual({ q: 'a' });
  });

  test("are under the endpoint's own, key by key", async () => {
    const cls = clinic.mutation({
      route: ':clinicId/visits/:visitId',
      path: z.strictObject({ visitId: z.coerce.number() }),
      handler: ({ path }) => {
        expectTypeOf(path).toEqualTypeOf<{ clinicId: string; visitId: number }>();
        return path;
      },
    });
    await expect(new cls().invoke({ path: { clinicId, visitId: '7' } })).resolves.toEqual({
      clinicId,
      visitId: 7,
    });
  });

  test("give way to the endpoint's schema for a key both declare", async () => {
    const cls = clinic.query({
      route: ':clinicId/legacy',
      path: z.object({ clinicId: z.coerce.number() }),
      handler: ({ path }) => {
        expectTypeOf(path).toEqualTypeOf<{ clinicId: number }>();
        return path;
      },
    });
    await expect(new cls().invoke({ path: { clinicId: '12' } })).resolves.toEqual({
      clinicId: 12,
    });
  });

  test('do not merge with a path that is not a plain object', () => {
    const plain = z.object({ visitId: z.string() });
    const transformed = plain.transform((x) => x);
    type PathOf<P extends ObjectSchemaUnion> = Parameters<
      typeof clinic.query<undefined, undefined, 'post', undefined, P>
    >[0]['path'];
    expectTypeOf<typeof plain>().toExtend<PathOf<typeof plain>>();
    expectTypeOf<typeof transformed>().not.toExtend<PathOf<typeof transformed>>();
    expect(() =>
      clinic.query({
        route: ':clinicId/transformed',
        path: transformed as never,
        handler: () => null,
      }),
    ).toThrow(
      /^nestjs-endpoints: query\(\) in [\s\S]*endpoint-fn\.spec[\s\S]*`path` must be a plain z\.object\(\)[\s\S]*unit[/\\]\$clinicId[/\\]router\.ts/,
    );
  });

  describe('must be in the URL of each endpoint', () => {
    const place = {
      folder: process.cwd(),
      namespaceChain: [],
      basePath: 'clinics',
      ...routerOf(clinic),
    };
    const setupFnOf = (path: string) =>
      setupOf(clinic.query({ route: path, handler: () => null }))!;

    test('when a router sets it up', () => {
      expect(() => setupFnOf('list')(place)).toThrow(
        /endpoint-fn\.spec[\s\S]*`clinicId`[\s\S]*\/clinics\/list[\s\S]*unit[/\\]\$clinicId[/\\]router\.ts/,
      );
      expect(() => setupFnOf(':clinicId/view')(place)).not.toThrow();
    });

    test('but not when it is loaded on its own', () => {
      expect(() => setupFnOf('list')(undefined)).not.toThrow();
    });
  });
});

describe("the parts of an endpoint's request", () => {
  const cls = root.mutation({
    route: 'parts/:id',
    path: z.object({ id: z.coerce.number() }),
    query: z.object({ q: z.string() }),
    headers: z.object({ 'x-tenant': z.string() }),
    input: z.object({ name: z.string() }),
    handler: ({ schemas }) => Object.keys(schemas),
  });
  const invoke = (request: object) =>
    new (cls as unknown as new () => { invoke: (opts: object) => Promise<unknown> })().invoke(
      request,
    );

  test('are path, query, headers and input, in that order', async () => {
    await expect(
      invoke({
        path: { id: '1' },
        query: { q: 'a' },
        headers: { 'x-tenant': 't' },
        input: { name: 'n' },
      }),
    ).resolves.toEqual(['path', 'query', 'headers', 'input']);
  });

  test('are validated in that order, the first that fails answering', async () => {
    const failing = await invoke({ path: { id: 'x' }, query: {}, headers: {}, input: {} }).catch(
      (error: unknown) => error,
    );
    expect(failing).toBeInstanceOf(ZodValidationException);
    expect((failing as ZodValidationException).getResponse()).toMatchObject({
      errors: [expect.objectContaining({ path: ['id'] })],
    });
  });
});

describe('how an endpoint reads its search parameters', () => {
  beforeEach(() => {
    decide.mockClear();
  });

  /** Calls the endpoint as Nest would, with these search parameters. */
  const call = (cls: unknown, query: Record<string, unknown>) =>
    new (cls as new () => { invoke: (opts: object) => Promise<unknown> })().invoke({ query });

  test('is decided once, where the endpoint is defined, and read by each request', async () => {
    const cls = root.query({
      route: 'no-arrays',
      method: 'get',
      query: z.object({ q: z.string(), add: z.object({ a: z.coerce.number() }).optional() }),
      handler: ({ query }) => query,
    });
    await expect(call(cls, { q: 'a' })).resolves.toEqual({ q: 'a' });
    await expect(call(cls, { q: 'b' })).resolves.toEqual({ q: 'b' });
    expect(decide).toHaveBeenCalledTimes(1);
    // Search parameters it doesn't name are the schema's to refuse.
    expect(decide.mock.calls[0][1]).toEqual({ others: 'kept' });
    expect(decide.mock.results[0].value).toHaveBeenCalledTimes(2);
  });

  test('reads a lone value of an array parameter as a one-item array', async () => {
    const cls = root.query({
      route: 'arrays',
      method: 'get',
      query: z.object({ tags: z.array(z.string()), q: z.string().optional() }),
      handler: ({ query }) => query,
    });
    await expect(call(cls, { tags: 'a' })).resolves.toEqual({ tags: ['a'] });
    await expect(call(cls, { tags: ['a', 'b'], q: 'x' })).resolves.toEqual({
      tags: ['a', 'b'],
      q: 'x',
    });
    // A missing array is the schema's to refuse, as it comes.
    await expect(call(cls, {})).rejects.toBeInstanceOf(ZodValidationException);
  });

  test('is decided by no setup', async () => {
    const cls = root.query({
      route: 'set-up',
      method: 'get',
      query: z.object({ tags: z.array(z.string()) }),
      handler: ({ query }) => query,
    });
    // An endpoint built outside a router's load is set up where it is defined.
    expect(decide).toHaveBeenCalledTimes(1);
    setupOf(cls)!(undefined);
    expect(decide).toHaveBeenCalledTimes(1);
    await expect(call(cls, { tags: 'a' })).resolves.toEqual({ tags: ['a'] });
    await expect(call(cls, { tags: 'b' })).resolves.toEqual({ tags: ['b'] });
    expect(decide.mock.results[0].value).toHaveBeenCalledTimes(2);
  });
});

describe("an endpoint's headers", () => {
  /** Calls the endpoint as Nest would, with these request parts. */
  const call = (cls: unknown, request: object) =>
    new (cls as new () => { invoke: (opts: object) => Promise<unknown> })().invoke(request);

  test('are the ones it names, validated, with their values coerced as its schema says', async () => {
    const cls = root.query({
      route: 'tenant',
      headers: z.strictObject({ 'x-tenant': z.string(), 'x-count': z.coerce.number() }),
      handler: ({ headers, schemas }) => ({ headers, has: Object.keys(schemas) }),
    });
    // A header it doesn't name is ignored, however strict the object.
    await expect(
      call(cls, { headers: { 'x-tenant': 'acme', 'x-count': '2', 'user-agent': 'curl' } }),
    ).resolves.toEqual({ headers: { 'x-tenant': 'acme', 'x-count': 2 }, has: ['headers'] });
  });

  test('fail validation as a query does', async () => {
    const byHeaders = root.query({
      route: 'by-headers',
      headers: z.object({ 'x-tenant': z.string() }),
      handler: () => null,
    });
    const byQuery = root.query({
      route: 'by-query',
      query: z.object({ 'x-tenant': z.string() }),
      handler: () => null,
    });
    const failure = async (promise: Promise<unknown>) => {
      const error = await promise.then(
        () => undefined,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(ZodValidationException);
      return (error as ZodValidationException).getResponse();
    };
    const fromHeaders = await failure(call(byHeaders, { headers: {} }));
    expect(fromHeaders).toEqual(await failure(call(byQuery, { query: {} })));
    expect(fromHeaders).toMatchObject({ errors: [{ path: ['x-tenant'] }] });
  });

  test('are named in lowercase, or the endpoint fails as it is defined, naming the key', () => {
    expect(() =>
      root.query({
        route: 'upper',
        headers: z.object({ 'X-Tenant': z.string() }),
        handler: () => null,
      }),
    ).toThrow(
      /^nestjs-endpoints: query\(\) in .*endpoint-fn\.spec.*: the header `X-Tenant` of `headers` is not in lowercase\. Name it `x-tenant`, as a request has it\.$/,
    );
  });

  test('are header names, or the endpoint fails as it is defined, naming the key', () => {
    for (const name of ['x tenant', '', 'x-tenant:', 'x/tenant', 'é']) {
      expect(() =>
        root.query({
          route: 'invalid',
          headers: z.object({ [name]: z.string() }),
          handler: () => null,
        }),
      ).toThrow(
        `the header \`${name}\` of \`headers\` is not a header name, which is lowercase letters, ` +
          "digits and the characters !#$%&'*+-.^_`|~.",
      );
    }
    // Every one of those characters is a header name's.
    expect(() =>
      root.query({
        route: 'every',
        headers: z.object({ "x!#$%&'*+-.^_`|~09az": z.string() }),
        handler: () => null,
      }),
    ).not.toThrow();
  });

  test.each([
    ['authorization', 'Check it in a guard of the endpoint instead.'],
    ['accept', 'A request sets it from the responses it accepts.'],
    ['content-type', 'A request sets it from its body.'],
  ])('is not `%s`, which OpenAPI leaves out of an operation', (name, instead) => {
    expect(() =>
      root.query({
        route: 'reserved',
        headers: z.object({ [name]: z.string() }),
        handler: () => null,
      }),
    ).toThrow(
      new RegExp(
        `^nestjs-endpoints: query\\(\\) in .*endpoint-fn\\.spec.*: the header \`${name}\` of \`headers\` is one ` +
          `OpenAPI ignores as a parameter of an operation, so a client generated from the ` +
          `document would not send it\\. ${instead.replace(/\./g, '\\.')}$`,
      ),
    );
  });

  test.each([
    ['an array', z.array(z.string())],
    ['a tuple', z.tuple([z.string(), z.string()])],
    ['an object', z.object({ id: z.string() })],
    ['a record', z.record(z.string(), z.string())],
    ['a nullable array', z.array(z.string()).nullable()],
    ['a union with an array', z.union([z.string(), z.array(z.string())])],
  ])('each have a single value, or the endpoint fails as it is defined: not %s', (_, schema) => {
    expect(() =>
      root.query({
        route: 'many',
        headers: z.object({ 'x-ids': schema }),
        handler: () => null,
      }),
    ).toThrow(
      /: the header `x-ids` of `headers` is not a single value\. A header has one value, such as a string, a number or a boolean, and its schema here is an array or an object\.$/,
    );
  });
});

describe("an endpoint's success status", () => {
  test('is 200, or the one an HttpCode of its decorators sets', () => {
    const plain = root.mutation({ route: 'plain-status', handler: () => null });
    const created = root.mutation({
      route: 'created-status',
      decorators: [HttpCode(201)],
      handler: () => null,
    });
    expect(descriptorOf(plain)?.status).toBe(200);
    expect(descriptorOf(created)?.status).toBe(201);
  });

  test.each([204, 205])(
    'of an endpoint with `output` has a body, or it fails as it is set up: not %s',
    (status) => {
      expect(() =>
        root.mutation({
          route: 'empty-status',
          output: z.object({ id: z.number() }),
          decorators: [HttpCode(status)],
          handler: () => ({ id: 1 }),
        }),
      ).toThrow(
        `endpoint "EmptyStatus" (POST /empty-status) answers ${status}, which an \`HttpCode\` of ` +
          'its `decorators` sets, and a response of that status has no body, which its `output` ' +
          'describes. Drop `output`, or set another success status.',
      );
    },
  );

  test.each([302, 404, 100])(
    'is a success status, or the endpoint fails as it is set up, naming the status: not %s',
    (status) => {
      expect(() =>
        root.mutation({
          route: 'other-status',
          decorators: [HttpCode(status)],
          handler: () => null,
        }),
      ).toThrow(
        `endpoint "OtherStatus" (POST /other-status) answers ${status}, which an \`HttpCode\` ` +
          'of its `decorators` sets: an endpoint answers a success status, 2xx. Throw a NestJS ' +
          'HTTP exception for another.',
      );
    },
  );
});

describe("an endpoint's `this`", () => {
  /** Starts an app that has `endpoints`, short of listening. */
  async function start(...endpoints: Type[]) {
    @Module({ controllers: endpoints, providers: [Users, Clock] })
    class AppModule {}
    return NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  }

  test('is given to a handler written as a method, with what the endpoint injects', async () => {
    const Find = root.query({
      route: 'this/inject',
      inject: { users: Users },
      input: z.object({ id: z.number() }),
      handler({ input, users }) {
        expectTypeOf(this.users).toEqualTypeOf<Users>();
        expect(this.users).toBe(users);
        // The endpoint does not inject it.
        expectTypeOf(this).not.toHaveProperty('clock');
        return this.users.find(input.id);
      },
    });
    const app = await start(Find);
    await expect(app.get(Find).invoke({ input: { id: 2 } })).resolves.toEqual({
      id: 2,
      name: 'user 2',
    });
    await app.close();
  });

  test("has what the endpoint's router injects, under the endpoint's own", async () => {
    const Now = staff.query({
      route: 'this/router',
      inject: { users: Clock },
      handler() {
        expectTypeOf(this.users).toEqualTypeOf<Clock>();
        expectTypeOf(this.clock).toEqualTypeOf<Clock>();
        return [this.users.now(), this.clock.now()];
      },
    });
    const app = await start(Now);
    await expect(app.get(Now).invoke()).resolves.toEqual([7, 7]);
    await app.close();
  });

  test('does not have what a request gives the handler', async () => {
    const Url = root.query({
      route: 'this/request',
      injectOnRequest: { req: decorated<{ url: string }>(Req()) },
      input: z.object({ id: z.number() }),
      handler({ input }) {
        // Given to the handler, per request.
        expectTypeOf(this).not.toHaveProperty('req');
        expectTypeOf(this).not.toHaveProperty('input');
        return [input.id, 'req' in this, 'input' in this];
      },
    });
    await expect(new Url().invoke({ input: { id: 1 } })).resolves.toEqual([1, false, false]);
  });

  test('has the properties the endpoint declares, made for each instance', async () => {
    let made = 0;
    const Count = root.mutation({
      route: 'this/properties',
      properties: () => {
        made++;
        return { seen: new Set<string>(), hits: 0 };
      },
      input: z.object({ name: z.string() }),
      handler({ input }) {
        expectTypeOf(this.hits).toEqualTypeOf<number>();
        expectTypeOf(this).not.toHaveProperty('misses');
        this.seen.add(input.name);
        return ++this.hits;
      },
    });
    // Asked for by each instance, and by nothing before one is made.
    expect(made).toBe(0);
    const one = new Count();
    const other = new Count();
    expect(made).toBe(2);
    await one.invoke({ input: { name: 'a' } });
    await expect(one.invoke({ input: { name: 'b' } })).resolves.toBe(2);
    await expect(other.invoke({ input: { name: 'c' } })).resolves.toBe(1);
    expect([...one.seen]).toEqual(['a', 'b']);
    expect([...other.seen]).toEqual(['c']);
  });

  test('has no `this` in another option written as a method', () => {
    const Made = root.query({
      route: 'this/not-here',
      properties() {
        // Called on nothing: the function makes the properties, so it has no instance.
        expect(this).toBeUndefined();
        expectTypeOf(this).toEqualTypeOf<void>();
        return { n: 1 };
      },
      handler() {
        return this.n;
      },
    });
    expect(new Made().n).toBe(1);
  });

  test('has properties that hold anything, as a field of a class does', async () => {
    const Held = root.query({
      route: 'this/properties-held',
      properties: () => ({
        users: new Users(),
        run: () => 1,
        opened: undefined as Date | undefined,
      }),
      lifecycle: {
        onModuleInit() {
          this.opened = new Date(5);
        },
      },
      handler() {
        expectTypeOf(this.opened).toEqualTypeOf<Date | undefined>();
        return [this.users.find(this.run()).name, this.opened?.getTime()];
      },
    });
    const app = await start(Held);
    const held = app.get(Held);
    await expect(held.invoke()).resolves.toEqual(['user 1', 5]);
    expect(held.users).toBeInstanceOf(Users);
    await app.close();
  });

  test('keeps a getter or a setter of `properties` as one, with the instance as its `this`', async () => {
    const User = root.query({
      route: 'this/getter',
      inject: { users: Users },
      methods: {
        nameOf(id: number) {
          return this.users.find(id).name;
        },
      },
      properties: () => ({
        id: 2,
        reads: 0,
        // Reads only properties: typed as it is.
        get double() {
          return this.id * 2;
        },
        // Reads a method.
        get name() {
          this.reads++;
          return this.nameOf(this.id);
        },
        set name(value: string) {
          this.id = value.length;
        },
      }),
      handler() {
        expectTypeOf<typeof this.double>().toEqualTypeOf<number>();
        expectTypeOf<typeof this.name>().toEqualTypeOf<string>();
        return [this.double, this.name];
      },
    });
    const app = await start(User);
    const user = app.get(User);
    await expect(user.invoke()).resolves.toEqual([4, 'user 2']);
    // Read when asked, and by nothing before the handler did.
    expect(user.reads).toBe(1);
    user.id = 3;
    expect(user.double).toBe(6);
    user.name = 'seven';
    expect(user.id).toBe(5);
    // As a class's accessors are: not among the instance's keys.
    expect(Object.keys(user)).toEqual(expect.not.arrayContaining(['double', 'name']));
    await app.close();
  });

  test('a property named `__proto__` is a property, and the instance stays one of its class', () => {
    const Named = root.query({
      route: 'this/proto',
      properties: () => JSON.parse('{ "__proto__": { "n": 1 } }') as object,
      handler: () => null,
    });
    const named = new Named();
    expect(named).toBeInstanceOf(Named);
    expect(Object.getOwnPropertyDescriptor(named, '__proto__')?.value).toEqual({ n: 1 });
  });

  test('has the methods the endpoint declares, which have it too', async () => {
    const Pair = root.query({
      route: 'this/methods',
      inject: { users: Users },
      properties: () => ({ found: 0 }),
      input: z.object({ id: z.number() }),
      methods: {
        find(id: number) {
          this.found++;
          expectTypeOf(this).not.toHaveProperty('missing');
          return this.users.find(id);
        },
        twice(id: number) {
          expectTypeOf<Parameters<typeof this.find>[0]>().toEqualTypeOf<number>();
          return [this.find(id), this.find(id)];
        },
      },
      handler({ input }) {
        expectTypeOf<typeof this.twice>().toEqualTypeOf<
          (id: number) => { id: number; name: string }[]
        >();
        return { users: this.twice(input.id), found: this.found };
      },
    });
    const app = await start(Pair);
    const pair = app.get(Pair);
    await expect(pair.invoke({ input: { id: 3 } })).resolves.toEqual({
      users: [
        { id: 3, name: 'user 3' },
        { id: 3, name: 'user 3' },
      ],
      found: 2,
    });
    // As a controller's methods are: on the instance, for a test to call.
    expect(pair.find(4)).toEqual({ id: 4, name: 'user 4' });
    expect(pair.found).toBe(3);
    await app.close();
  });

  test('is typed with the methods declared above what returns from one', async () => {
    const Ordered = root.query({
      route: 'this/order',
      inject: { users: Users },
      // TypeScript reads the options in order, and types the `this` of a function that
      // returns from it with what it has read by then.
      handler() {
        // `methods` comes after.
        expectTypeOf(this).not.toHaveProperty('find');
        // The method is there all the same, untyped.
        return (this as unknown as { find(id: number): unknown }).find(1);
      },
      methods: {
        find(id: number) {
          return this.users.find(id);
        },
      },
    });
    // A return type of its own lifts that: the function's body is then read last.
    root.query({
      route: 'this/order-typed',
      inject: { users: Users },
      handler(): { id: number } {
        return this.find(1);
      },
      methods: {
        find(id: number) {
          return this.users.find(id);
        },
      },
    });
    // Only the types are behind: the method is there.
    const ordered = Object.assign(new Ordered(), { users: new Users() });
    await expect(ordered.invoke()).resolves.toEqual({ id: 1, name: 'user 1' });
  });

  test("is given to each lifecycle hook, which NestJS calls as it does a controller's", async () => {
    const Hooked = root.query({
      route: 'this/hooks',
      inject: { clock: Clock },
      properties: () => ({ calls: [] as string[] }),
      methods: {
        note(hook: string, signal?: string) {
          this.calls.push(`${hook} at ${this.clock.now()}, signal ${signal}`);
        },
      },
      lifecycle: {
        onModuleInit() {
          this.note('init');
        },
        async onApplicationBootstrap() {
          await Promise.resolve();
          this.note('bootstrap');
        },
        onModuleDestroy() {
          this.note('destroy');
        },
        beforeApplicationShutdown(signal) {
          expectTypeOf(signal).toEqualTypeOf<string | undefined>();
          this.note('before shutdown', signal);
        },
        onApplicationShutdown(signal) {
          this.note('shutdown', signal);
        },
      },
      handler() {
        return this.calls;
      },
    });
    const app = await start(Hooked);
    const hooked = app.get(Hooked);
    expect(hooked.calls).toEqual([
      'init at 7, signal undefined',
      'bootstrap at 7, signal undefined',
    ]);
    await app.close();
    expect(hooked.calls.slice(2)).toEqual([
      'destroy at 7, signal undefined',
      'before shutdown at 7, signal undefined',
      'shutdown at 7, signal undefined',
    ]);
  });

  test('is given to a lifecycle hook, typed, with what the endpoint and its router inject', async () => {
    const seen: unknown[] = [];
    const Hooked = clocked.query({
      route: 'this/hook-types',
      inject: { users: Users },
      properties: () => ({ started: 0 }),
      methods: {
        nameOf(id: number) {
          return this.users.find(id).name;
        },
      },
      lifecycle: {
        onModuleInit() {
          expectTypeOf(this.users).toEqualTypeOf<Users>();
          expectTypeOf(this.clock).toEqualTypeOf<Clock>();
          expectTypeOf(this.started).toEqualTypeOf<number>();
          expectTypeOf<typeof this.nameOf>().toEqualTypeOf<(id: number) => string>();
          expectTypeOf(this).not.toHaveProperty('missing');
          expectTypeOf<Parameters<typeof this.nameOf>[0]>().toEqualTypeOf<number>();
          this.started = this.clock.now();
          seen.push(this.nameOf(this.started), this.clock instanceof Clock);
        },
      },
      handler() {
        return this.started;
      },
    });
    const app = await start(Hooked);
    expect(seen).toEqual(['user 7', true]);
    await expect(app.get(Hooked).invoke()).resolves.toBe(7);
    await app.close();
  });

  describe('has one member of each name', () => {
    const declare = (options: object) => () =>
      root.query({ route: 'this/names', handler: () => null, ...options } as any);

    test.each([
      ['the handler', { methods: { handler() {} } }, '`methods` declares `handler`'],
      ['invoke()', { methods: { invoke() {} } }, '`methods` declares `invoke`'],
      [
        'a lifecycle hook',
        { methods: { onModuleInit() {} } },
        '`methods` declares `onModuleInit`, a lifecycle hook',
      ],
      [
        'what is injected',
        { inject: { users: Users }, methods: { users() {} } },
        '`methods` declares `users`, which is injected',
      ],
    ])('a method is not named as %s', (_, options, message) => {
      expect(declare(options)).toThrow(message);
    });

    test.each([
      ['what is injected', { inject: { users: Users } }, 'users', 'which is injected'],
      ['a method', { methods: { find() {} } }, 'find', 'which `methods` declares'],
      ['the handler', {}, 'handler', 'a name the endpoint has'],
    ])('a property is not named as %s', (_, options, name, message) => {
      // Known when an instance is made: NestJS makes one as the app starts.
      const expected = `\`properties\` declares \`${name}\`, ${message}`;
      const Named = declare({ ...options, properties: () => ({ [name]: 1 }) })();
      expect(() => new Named()).toThrow(expected);
      const getter = () => Object.defineProperty({}, name, { get: () => 1, enumerable: true });
      const NamedGetter = declare({ ...options, properties: getter })();
      expect(() => new NamedGetter()).toThrow(expected);
    });

    test.each([
      ['a lifecycle hook', 'onModuleDestroy', 'a lifecycle hook', 'a lifecycle hook'],
      ['the handler', 'handler', 'a name the endpoint has', 'a name each endpoint has'],
      ['invoke()', 'invoke', 'a name the endpoint has', 'a name each endpoint has'],
    ])('what is injected is not named as %s', (_, name, message, byRouter) => {
      const each = '`this` has one member of each name.';
      expect(declare({ inject: { [name]: Users } })).toThrow(
        `\`inject\` declares \`${name}\`, ${message}: ${each}`,
      );
      // Nor by its router, which refuses it in its context.
      expect(() => router({ context: { inject: { [name]: Users } } } as any)).toThrow(
        `\`context.inject\` declares \`${name}\`, ${byRouter}: ${each}`,
      );
    });

    test('which the types tell of what is injected', () => {
      class Clock {}
      type Hook = { onModuleInit: typeof Clock };
      type Own = { invoke: typeof Clock };
      type Handler = { handler: typeof Clock };
      type Named = { clock: typeof Clock };
      // A lifecycle hook, and the endpoint's own, are not names to inject under.
      expectTypeOf<Hook>().not.toExtend<Parameters<typeof root.query<Hook>>[0]['inject']>();
      expectTypeOf<Own>().not.toExtend<Parameters<typeof root.query<Own>>[0]['inject']>();
      expectTypeOf<Handler>().not.toExtend<
        Parameters<typeof clocked.query<Handler>>[0]['inject']
      >();
      expectTypeOf<Named>().toExtend<Parameters<typeof root.query<Named>>[0]['inject']>();
      const define = () =>
        root.query({
          route: 'this/typed-inject',
          inject: { onModuleInit: Clock, invoke: Clock, clock: Clock } as never,
          handler: () => null,
        });
      expect(define).toThrow('`inject` declares `onModuleInit`');
      expect(() =>
        clocked.query({
          route: 'this/typed-inject-router',
          inject: { handler: Clock } as never,
          handler: () => null,
        }),
      ).toThrow('`inject` declares `handler`');
    });

    test('which the types tell too', () => {
      /** The options of an endpoint that injects `users`, with these properties and methods. */
      type With<Properties extends object, Methods extends MethodsMap> = Parameters<
        typeof root.query<
          { users: typeof Users },
          undefined,
          'post',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          Properties,
          Methods
        >
      >[0];
      type Found = { found: number };
      type Finds = { find(): number };
      // `find` is a method.
      expectTypeOf<() => Found & { find: number }>().not.toExtend<
        With<Found & { find: number }, Finds>['properties']
      >();
      // `users` is injected, and `onModuleInit` a lifecycle hook.
      type Injected = { users(): void };
      type Hook = { onModuleInit(): void };
      expectTypeOf<Injected>().not.toExtend<With<Found, Injected>['methods']>();
      expectTypeOf<Hook>().not.toExtend<With<Found, Hook>['methods']>();
      // Names of their own are taken.
      expectTypeOf<() => Found>().toExtend<With<Found, Finds>['properties']>();
      expectTypeOf<Finds>().toExtend<With<Found, Finds>['methods']>();
      expect(() =>
        root.query({
          route: 'this/typed-names',
          inject: { users: Users },
          properties: (() => ({ find: 1, found: 0 })) as never,
          methods: {
            users() {},
            onModuleInit() {},
            find() {
              return 1;
            },
          } as never,
          handler: () => null,
        }),
      ).toThrow('`methods` declares `users`');
    });

    test('which the types tell of each property', () => {
      // `invoke` is the endpoint's own.
      type Invoke = { invoke: number };
      type PropertiesOf<P extends object> = Parameters<
        typeof root.query<
          undefined,
          undefined,
          'post',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          P
        >
      >[0]['properties'];
      expectTypeOf<() => Invoke>().not.toExtend<PropertiesOf<Invoke>>();
      expectTypeOf<() => { count: number }>().toExtend<PropertiesOf<{ count: number }>>();
      const Named = root.query({
        route: 'this/typed-own-names',
        properties: (() => ({ invoke: 1 })) as never,
        handler: () => null,
      });
      expect(() => new Named()).toThrow('`properties` declares `invoke`');
    });

    test.each([
      [
        'methods that are not functions',
        { methods: { find: 1 } },
        '`methods.find` must be a function',
      ],
      ['properties given as an object', { properties: {} }, '`properties` must be a function'],
      [
        'a hook that is not a function',
        {
          lifecycle: {
            onModuleInit: 1,
          },
        },
        '`lifecycle.onModuleInit` must be a function',
      ],
    ])('refuses %s', (_, options, message) => {
      expect(declare(options)).toThrow(message);
    });

    test('refuses properties that are not an object, when an instance is made', () => {
      const None = declare({ properties: () => 1 })();
      expect(() => new None()).toThrow('`properties` must return an object');
    });
  });
});

// Neither is an option the types have (see endpoint-options.spec-d.ts). A hook is refused at
// runtime too, as the types cannot catch it in an object made elsewhere.
test('a hook it does not know in `lifecycle` throws', () => {
  expect(() =>
    root.mutation({
      route: 'keys/unknown-hook',
      lifecycle: { onModuleInt() {} } as never,
      handler: () => null,
    }),
  ).toThrow('`lifecycle.onModuleInt` is not a lifecycle hook');
});

describe('what invoke() takes', () => {
  const none = root.query({ route: 'invoke/none', handler: () => null });
  const input = root.mutation({
    route: 'invoke/input',
    input: z.object({ id: z.number() }),
    handler: ({ input: { id } }) => id,
  });
  const withPath = root.query({
    route: 'invoke/:id',
    path: z.object({ id: z.coerce.number() }),
    handler: ({ path: { id } }) => id,
  });
  const optionalQuery = root.query({
    route: 'invoke/query',
    method: 'get',
    query: z.object({ q: z.string().optional() }),
    handler: ({ query }) => query.q ?? null,
  });
  const requiredQuery = root.query({
    route: 'invoke/required-query',
    method: 'get',
    query: z.object({ q: z.string() }),
    handler: ({ query }) => query.q,
  });
  const all = root.mutation({
    route: 'invoke/all/:id',
    path: z.object({ id: z.coerce.number() }),
    query: z.object({ q: z.string().optional() }),
    input: z.object({ name: z.string() }),
    handler: ({ path: { id }, query, input: { name } }) => [name, id, query.q ?? null],
  });

  test('nothing, for an endpoint that declares nothing', async () => {
    await expect(new none().invoke()).resolves.toBeNull();
    await expect(new none().invoke({})).resolves.toBeNull();
    // A key the endpoint does not declare takes nothing.
    type Request = NonNullable<Parameters<InstanceType<typeof none>['invoke']>[0]>;
    expectTypeOf<Request['input']>().toEqualTypeOf<undefined>();
  });

  test('the raw input, under `input`', async () => {
    await expect(new input().invoke({ input: { id: 1 } })).resolves.toBe(1);
    // Of the type the schema reads.
    type Request = NonNullable<Parameters<InstanceType<typeof input>['invoke']>[0]>;
    expectTypeOf<Request['input']>().toEqualTypeOf<{ id: number } | undefined>();
  });

  test('the path parameters, under `path`, as the strings a URL has', async () => {
    await expect(new withPath().invoke({ path: { id: '7' } })).resolves.toBe(7);
  });

  test('the search params, under `query`', async () => {
    await expect(new optionalQuery().invoke()).resolves.toBeNull();
    await expect(new optionalQuery().invoke({ query: { q: 'a' } })).resolves.toBe('a');
    await expect(new requiredQuery().invoke({ query: { q: 'b' } })).resolves.toBe('b');
  });

  test('all three in one object, as the endpoint names them', async () => {
    await expect(new all().invoke({ path: { id: '3' }, input: { name: 'n' } })).resolves.toEqual([
      'n',
      3,
      null,
    ]);
    await expect(
      new all().invoke({ path: { id: '3' }, query: { q: 'x' }, input: { name: 'n' } }),
    ).resolves.toEqual(['n', 3, 'x']);
  });

  test('any of them left out, which validation refuses when its schema requires it', async () => {
    await expect(new input().invoke()).rejects.toThrow(ZodValidationException);
    await expect(new withPath().invoke()).rejects.toThrow(ZodValidationException);
    await expect(new withPath().invoke({ path: {} } as never)).rejects.toThrow(
      ZodValidationException,
    );
    await expect(new requiredQuery().invoke({})).rejects.toThrow(ZodValidationException);
    await expect(new all().invoke({ input: { name: 'n' } })).rejects.toThrow(
      ZodValidationException,
    );
  });

  test('path and search parameters that all have a default, or none of them required, to leave out', async () => {
    const defaulted = root.query({
      route: 'invoke/defaulted/:page',
      method: 'get',
      path: z.object({ page: z.coerce.number().default(1) }),
      query: z.object({ size: z.coerce.number().default(10), q: z.string().optional() }),
      handler: ({ path, query }) => [path.page, query.size, query.q ?? null],
    });
    await expect(new defaulted().invoke()).resolves.toEqual([1, 10, null]);
    await expect(new defaulted().invoke({ path: { page: '3' } })).resolves.toEqual([3, 10, null]);
    const mixed = root.query({
      route: 'invoke/mixed/:page',
      method: 'get',
      path: z.object({ page: z.coerce.number().default(1) }),
      query: z.object({ q: z.string() }),
      handler: ({ path, query }) => [path.page, query.q],
    });
    await expect(new mixed().invoke({ query: { q: 'a' } })).resolves.toEqual([1, 'a']);
  });

  test('fails a request that fails a schema, as a request over HTTP does', async () => {
    await expect(new withPath().invoke({ path: { id: 'seven' } })).rejects.toThrow(
      ZodValidationException,
    );
    await expect(new input().invoke({ input: { id: 'one' } } as never)).rejects.toThrow(
      ZodValidationException,
    );
  });
});

describe('an endpoint whose response has no body', () => {
  // What a handler returns is refused where a response has no body for it: the cast stands
  // for a handler the compiler did not check.
  test('fails a call whose handler returns a value, for a HEAD endpoint', async () => {
    const cls = root.query({
      route: 'no-body/head',
      method: 'head',
      handler: (() => ({ found: true })) as never,
    });
    await expect(new cls().invoke()).rejects.toThrow(
      /^nestjs-endpoints: .*endpoint-fn\.spec\.ts: its handler returned a value, and a HEAD response has no body\. Return nothing, or give the endpoint another `method`\.$/,
    );
  });

  test.each([204, 205])('fails a call whose handler returns a value, for a %i', async (status) => {
    const cls = root.mutation({
      route: `no-body/status-${status}`,
      decorators: [HttpCode(status)],
      handler: () => ({ deleted: true }),
    });
    await expect(new cls().invoke()).rejects.toThrow(
      new RegExp(
        `^nestjs-endpoints: .*endpoint-fn\\.spec\\.ts: its handler returned a value, and a ` +
          `response of status ${status} has no body\\. Return nothing, or set another status\\.$`,
      ),
    );
  });

  test('takes a handler that returns nothing, or a promise of nothing', async () => {
    const head = root.query({ route: 'no-body/ok', method: 'head', handler: () => undefined });
    const empty = root.mutation({
      route: 'no-body/ok-204',
      decorators: [HttpCode(204)],
      handler: async () => {},
    });
    await expect(new head().invoke()).resolves.toBeUndefined();
    await expect(new empty().invoke()).resolves.toBeUndefined();
  });

  test('a value is not refused for a null a handler returns where a body is sent', async () => {
    const cls = root.mutation({ route: 'no-body/null', handler: () => null });
    await expect(new cls().invoke()).resolves.toBeNull();
  });
});

describe("an endpoint's response", () => {
  test('is sent through the HTTP adapter of the app that made it, which `this` does not show', async () => {
    const Sent = root.mutation({
      route: 'sent',
      output: z.object({ id: z.string() }),
      handler: () => ({ id: 'a' }),
    });
    @Module({ controllers: [Sent] })
    class OwnModule {}
    const app = await NestFactory.createApplicationContext(OwnModule, { logger: false });
    const calls: unknown[][] = [];
    app.get(HttpAdapterHost).httpAdapter = {
      status: (...args: unknown[]) => calls.push(['status', ...args]),
      setHeader: (...args: unknown[]) => calls.push(['setHeader', ...args]),
    } as never;
    const instance = app.get(Sent, { strict: false }) as {
      handler: (res: unknown) => unknown;
    };
    // A handler that returns no promise is answered with none.
    expect(instance.handler('the response')).toEqual({ id: 'a' });
    expect(calls).toEqual([['status', 'the response', 200]]);
    expect(Object.keys(instance)).toEqual([]);
    await app.close();
  });
});
