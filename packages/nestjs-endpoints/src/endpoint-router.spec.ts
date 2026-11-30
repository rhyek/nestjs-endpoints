import path from 'node:path';
import {
  CanActivate,
  DynamicModule,
  Inject,
  Injectable,
  Logger,
  Module,
  Req,
  Scope,
  Type,
} from '@nestjs/common';
import {
  APP_GUARD,
  ApplicationConfig,
  type ContextId,
  ContextIdFactory,
  ModuleRef,
  REQUEST,
} from '@nestjs/core';
import { z } from 'zod';
import { Access } from '../test/fixtures/routing/context/access';
import { Clock, ClockModule } from '../test/fixtures/routing/context/clock';
import { probe, resetProbe } from '../test/probe';
import { nestedIn, pathOf, pathsOf, start, tree, type TreeFile } from '../test/routing';
import { descriptorOf } from './descriptors';
import {
  type EndpointRouter,
  type EndpointRouterOptions,
  endpointsUnder,
  router,
} from './endpoint-router';
import { decorated, type InjectOnRequestMap, type InjectProvidersMap } from './injections';
import type { MethodsMap } from './instance-members';
import { NestjsEndpoints, type NestjsEndpointsOptions } from './nestjs-endpoints';
import { loadingRouter } from './router-layout';
import { orderModule } from './router-modules';

beforeEach(resetProbe);

/** Starts an app made of `routed`: the instance it made of each endpoint under it, by path. */
async function endpointsOf(routed: Promise<DynamicModule>) {
  const module = await routed;
  const app = await start(module);
  const instances = Object.fromEntries(
    endpointsUnder(module).map((cls) => [
      pathOf(cls),
      app.get<Record<string, any>>(cls, { strict: false }),
    ]),
  );
  await app.close();
  return instances;
}

describe('a router finds its endpoint files where the app runs', () => {
  test('serves the endpoint files in its folder, and those of a nested router', async () => {
    const { default: basic } = await import('../test/fixtures/routing/basic/router');
    const module = await basic;
    expect(pathsOf(module)).toEqual(['a', 'b']);
    const [shop] = nestedIn(module);
    expect(pathsOf(shop)).toEqual(['shop/c']);
  });

  test('scans the folder of the file that created it', async () => {
    // `siblings/blog/router.ts` finds the endpoint file beside it.
    const { default: blog } = await import('../test/fixtures/routing/siblings/blog/router');
    expect(pathsOf(await blog)).toEqual(['blog/list']);
  });

  test('serves nothing from a folder that has no endpoint files', async () => {
    const t = await tree({ 'router.ts': { router: {} } });
    const module = await (await t.load('router.ts')).default;
    expect(module.controllers).toEqual([]);
  });

  test('takes the TypeScript file where a compiled twin sits beside it', async () => {
    const { default: twins } = await import('../test/fixtures/routing/twins/router');
    expect(pathsOf(await twins)).toEqual(['a']);
  });

  test('fails with the error of an endpoint file that throws while it loads', async () => {
    const { default: throws } = await import('../test/fixtures/routing/throws/router');
    const failure = await throws.then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure?.message).toBe('boom in bad.endpoint');
    // The error is the file's own, so its stack says where it was thrown.
    expect(failure?.stack).toContain(path.join('throws', 'bad.endpoint.ts'));
  });
});

describe('a router in a file named router.ts', () => {
  const named = async () =>
    (await import('../test/fixtures/routing/named/router')).default as Promise<DynamicModule>;

  test('has the base path and the namespace of its folder', async () => {
    const module = await named();
    // A router made with router() has the base path its options give, and its namespace by it.
    expect(pathsOf(module)).toEqual(['named/list']);
    expect(descriptorOf(module.controllers![0]!)?.namespaceChain).toEqual(['named']);
    // A subrouter has the base path of its folder, and the namespace of its folder's name.
    const [inner] = nestedIn(module);
    expect(pathsOf(inner)).toEqual(['named/inner/view']);
    expect(descriptorOf(inner.controllers![0]!)?.namespaceChain).toEqual(['named', 'inner']);
  });

  test('is found by the router of a folder above it', async () => {
    const [inner] = nestedIn(await named());
    expect(pathsOf(inner)).toEqual(['named/inner/view']);
  });

  test("is the folder's router.ts, and no file of another name", async () => {
    // `prefer/pair/router.module.ts`, beside a router.ts, throws if it is loaded.
    const { default: prefer } = await import('../test/fixtures/routing/prefer/router');
    const module = await prefer;
    expect(nestedIn(module).map((nested) => pathsOf(nested))).toEqual([[]]);
    // `prefer/fallback/router.ts` is no router, and `prefer/function/router.ts` default-exports a
    // function: their folders are the router's above.
    expect(pathsOf(module)).toEqual(['fallback/view', 'function/list']);
  });

  test('that throws as it loads fails with its error, naming the router that loaded it', async () => {
    const { default: loader } = await import('../test/fixtures/routing/broken-router/router');
    const failure = await loader.then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure?.message).toMatch(
      /broken-router[/\\]router\.ts loaded .*broken[/\\]router\.ts, which has the name of a router file, to see whether it is one, and it threw: boom in broken\/router/,
    );
    // The file's own error, as its cause.
    expect((failure?.cause as Error | undefined)?.message).toBe('boom in broken/router');
  });

  test('is one only when it exports a router: any other file of that name is an ordinary file', async () => {
    // `stranger/trpc/router.ts` default-exports an object of another library.
    const { default: stranger } = await import('../test/fixtures/routing/stranger/router');
    const module = await stranger;
    expect(nestedIn(module)).toEqual([]);
    // Its folder is the router's above, as any folder is.
    expect(pathsOf(module)).toEqual(['trpc/list']);
    // Nor is the module that `stranger/feature/router.module.ts` default-exports, a file of no
    // router file's name, imported.
    expect(module.imports).toEqual([]);
  });
});

test('a router serves the endpoint files that default-export an endpoint, and no other', async () => {
  // It warns of the others: see router-warnings.spec.ts.
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const { default: notEndpoints } = await import('../test/fixtures/routing/not-endpoints/router');
  const module = await notEndpoints;
  warn.mockRestore();
  expect(pathsOf(module)).toEqual(['real']);
});

test('a top-level router stays top-level when another router awaits it first', async () => {
  const t = await tree({
    'router.ts': { router: {} },
    'ping.endpoint.ts': { query: { route: 'ping', handler: () => 'pong' } },
  });
  const top = (await t.load('router.ts')).default;
  // What a router does with the routers under it: it awaits them in its own context.
  await loadingRouter.run(
    {
      routerFile: '/elsewhere/router.ts',
      routerSite: '3:16',
      basePath: 'api',
      folder: '/elsewhere',
      namespaceChain: ['api'],
      order: orderModule([]),
    },
    // Returned from an async function, as the parent's loader does, so it
    // is adopted — its `then` called — inside the parent's context.
    async () => top,
  );
  expect(pathOf(await t.endpoint('ping.endpoint.ts'))).toBe('ping');
});

/** What `decorated()` returns, for the maps the types are asserted on. */
type Decorated<T> = ReturnType<typeof decorated<T>>;

/**
 * The options of a router that gives its endpoints `Inject` and injects `Own` into itself, with
 * these properties and methods: what `router()` and a router's `subrouter()` take.
 */
type OptionsWith<
  Inject extends InjectProvidersMap = undefined,
  Own extends InjectProvidersMap = undefined,
  Properties extends object = object,
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  Methods extends MethodsMap = {},
> = EndpointRouterOptions<Inject, undefined, undefined, Own, Properties, Methods>;

describe("a router's injections", () => {
  class Service {}

  test('may not declare a key in both inject and injectOnRequest', () => {
    type Context<OnRequest extends InjectOnRequestMap> = EndpointRouterOptions<
      { user: typeof Service },
      OnRequest,
      undefined
    >['context'];
    type Both = { user: Decorated<string> };
    type Other = { other: Decorated<string> };
    expectTypeOf<{ inject: { user: typeof Service }; injectOnRequest: Both }>().not.toExtend<
      Context<Both>
    >();
    expectTypeOf<{ inject: { user: typeof Service }; injectOnRequest: Other }>().toExtend<
      Context<Other>
    >();
    expect(() =>
      router({
        context: {
          inject: { user: Service },
          injectOnRequest: { user: decorated<string>(Req()) } as never,
        },
      }),
    ).toThrow(
      /router\(\) in [\s\S]*endpoint-router\.spec[\s\S]*`user` is in both `context\.inject` and `context\.injectOnRequest`/,
    );
  });

  test('types its endpoints from either map, or both', () => {
    expectTypeOf(router({})).toEqualTypeOf<EndpointRouter>();
    expectTypeOf(
      router({
        context: {
          inject: { service: Service },
        },
      }),
    ).toEqualTypeOf<EndpointRouter<{ service: typeof Service }>>();
    expectTypeOf(
      router({
        context: {
          injectOnRequest: { user: decorated<string>(Req()) },
        },
      }),
    ).toEqualTypeOf<EndpointRouter<undefined, { user: ReturnType<typeof decorated<string>> }>>();
    router({
      context: {
        inject: { service: Service },
        injectOnRequest: { user: decorated<string>(Req()) },
      },
    }).query({
      route: 'types-only',
      handler: (params) => {
        expectTypeOf(params.service).toEqualTypeOf<Service>();
        expectTypeOf(params.user).toEqualTypeOf<string>();
        return null;
      },
    });
  });
});

describe("a router's path", () => {
  test('must be a plain object schema', () => {
    const plain = z.object({ id: z.string() });
    const transformed = plain.transform((x) => x);
    // What `context.path` takes: the bound of its type, any plain object schema.
    type Params = NonNullable<
      EndpointRouterOptions<undefined, undefined, z.ZodObject>['context']
    >['path'];
    expectTypeOf<typeof plain>().toExtend<Params>();
    expectTypeOf<typeof transformed>().not.toExtend<Params>();
    expect(() =>
      router({
        context: { path: transformed as never },
      }),
    ).toThrow(
      /router\(\) in [\s\S]*endpoint-router\.spec[\s\S]*`context\.path` must be a plain z\.object\(\)/,
    );
  });

  test('are refused in the name of the call that made the router', () => {
    const transformed = z.object({ id: z.string() }).transform((x) => x) as never;
    expect(() =>
      router().subrouter({
        context: {
          path: transformed,
        },
      }),
    ).toThrow(/^nestjs-endpoints: subrouter\(\) in /);
    expect(() =>
      router({
        context: {
          path: transformed,
        },
      }),
    ).toThrow(/^nestjs-endpoints: router\(\) in /);
  });

  test('type the router, and the handlers of its endpoints', () => {
    const path = z.object({ id: z.coerce.number() });
    const typed = router({
      context: {
        path,
      },
    });
    expectTypeOf(typed).toEqualTypeOf<EndpointRouter<undefined, undefined, typeof path>>();
    typed.query({
      route: ':id/types-only',
      handler: ({ path, schemas }) => {
        expectTypeOf(path).toEqualTypeOf<{ id: number }>();
        expectTypeOf(schemas.path.shape.id).toEqualTypeOf<z.ZodCoercedNumber>();
        return null;
      },
    });
  });
});

describe("a router's namespace", () => {
  const namespaceOf = async (options: EndpointRouterOptions<undefined, undefined, undefined>) => {
    const t = await tree({
      'router.ts': { router: options },
      'list.endpoint.ts': { query: { handler: () => null } },
    });
    await (
      await t.load('router.ts')
    ).default;
    return descriptorOf(await t.endpoint('list.endpoint.ts'))!.namespaceChain;
  };

  test.each(['shop', 'check-out', 'check_out', 'v2', 'Admin'])('may be named %s', async (name) => {
    await expect(namespaceOf({ namespace: name })).resolves.toEqual([name]);
    await expect(namespaceOf({ baseRoute: name, namespace: true })).resolves.toEqual([name]);
  });

  test.each(['a/b', ':id', '2fa', 'a.b', 'a b', '-a', ''])(
    'may not be named "%s", as a string',
    (name) => {
      expect(() => router({ namespace: name })).toThrow(
        /^nestjs-endpoints: router\(\) in [\s\S]*is not a name for a namespace/,
      );
    },
  );

  test('may not be the last segment of a base path that is not a name', async () => {
    await expect(router({ baseRoute: 'clinics/:clinicId', namespace: true })).rejects.toThrow(
      /endpoint-router\.spec[\s\S]*":clinicId", is not a name for a namespace[\s\S]*Give `namespace` a string/,
    );
  });

  test('set to true on a subrouter, needs a base path or a folder to take its name from', async () => {
    // Made outside a router file, with no base path.
    await expect(router().subrouter({ namespace: true })).rejects.toThrow(
      /endpoint-router\.spec[\s\S]*`namespace: true` has no name to take/,
    );
    // In a router file of a folder that names a path parameter.
    const { default: unnamed } = await import('../test/fixtures/routing/unnamed/$id/router');
    await expect(unnamed).rejects.toThrow(
      /unnamed[/\\]\$id[/\\]router\.ts[\s\S]*`namespace: true` has no name to take/,
    );
  });

  test('is what a description documents: a router with none takes no description', () => {
    expectTypeOf<{ description: string }>().not.toExtend<OptionsWith>();
    expectTypeOf<{ description: string; namespace: true }>().toExtend<OptionsWith>();
    expect(() => router({ description: 'Orders' } as never)).toThrow(
      /^nestjs-endpoints: router\(\) in [\s\S]*`description` documents a namespace/,
    );
    const off = false as boolean;
    expect(() => router().subrouter({ namespace: off, description: 'Orders' })).toThrow(
      /^nestjs-endpoints: subrouter\(\) in [\s\S]*`description` documents a namespace/,
    );
    expect(() => router({ namespace: 'orders', description: 'Orders' })).not.toThrow();
  });
});

describe('a subrouter', () => {
  class A {}
  class B {}

  test("gives its endpoints its parent's context under its own", async () => {
    const parent = router({
      context: {
        inject: { a: A, b: B },
        path: z.object({ x: z.string() }),
      },
    });
    const child = parent.subrouter({
      context: {
        injectOnRequest: { a: decorated<string>(Req()) },
        path: z.object({ y: z.coerce.number() }),
      },
    });
    const cls = child.query({
      route: ':x/:y/child',
      handler: ({ path, a, b }) => {
        expectTypeOf(path).toEqualTypeOf<{ x: string; y: number }>();
        expectTypeOf(a).toEqualTypeOf<string>();
        expectTypeOf(b).toEqualTypeOf<B>();
        return { path, b };
      },
    });
    const b = new B();
    // `a` is the subrouter's, on request: Nest sets only `b` on the instance.
    await expect(
      Object.assign(new cls(), { b }).invoke({ path: { x: 'p', y: '2' } }),
    ).resolves.toEqual({ path: { x: 'p', y: 2 }, b });
  });

  test('accrues through every level, the nearest declaration winning', async () => {
    const grandchild = router({
      context: {
        inject: { a: A },
        path: z.object({ x: z.string(), y: z.string() }),
      },
    })
      .subrouter({
        context: {
          inject: { b: B },
          path: z.object({ y: z.coerce.number() }),
        },
      })
      .subrouter({
        context: {
          inject: { a: B },
          path: z.object({ z: z.coerce.boolean() }),
        },
      });
    const cls = grandchild.query({
      route: ':x/:y/:z/grandchild',
      handler: ({ path, a, b }) => {
        expectTypeOf(path).toEqualTypeOf<{ x: string; y: number; z: boolean }>();
        expectTypeOf(a).toEqualTypeOf<B>();
        expectTypeOf(b).toEqualTypeOf<B>();
        return path;
      },
    });
    await expect(new cls().invoke({ path: { x: 'p', y: '2', z: '1' } })).resolves.toEqual({
      x: 'p',
      y: 2,
      z: true,
    });
  });

  test("with nothing of its own has its parent's context", () => {
    const parent = router({
      context: {
        inject: { a: A },
      },
    });
    expectTypeOf(parent.subrouter()).toEqualTypeOf(parent);
    expectTypeOf(router().subrouter()).toEqualTypeOf<EndpointRouter>();
  });

  test('is found by its parent, at the URL of its own folder', async () => {
    const { default: clinics } = await import('../test/fixtures/routing/context/clinics/router');
    const module = await clinics;
    expect(pathsOf(module)).toEqual(['clinics/list']);
    const [child] = nestedIn(module);
    expect(pathsOf(child)).toEqual(['clinics/:clinicId/view']);
  });

  test('fails when it is nested under a router other than its parent', async () => {
    const { default: stray } = await import('../test/fixtures/routing/context/stray/router');
    await expect(stray).rejects.toThrow(
      /stray[/\\]lost[/\\]router\.ts[\s\S]*clinics[/\\]router\.ts[\s\S]*stray[/\\]router\.ts/,
    );
  });

  test("loads without its parent, its endpoints with the parent's context and under its base path", async () => {
    const { default: child } = await import('../test/fixtures/routing/context/solo/$id/router');
    const [view] = (await child).controllers as [new () => { invoke: (o: object) => unknown }];
    expect(pathOf(view)).toBe('solo/:id/view');
    const access = { granted: 'yes' };
    await expect(
      Object.assign(new view(), { access }).invoke({ path: { id: '4' } }),
    ).resolves.toEqual({ id: 4, granted: 'yes' });
  });
});

test('a router that an app places elsewhere than a subrouter loaded before it took it to be, fails the app', async () => {
  const { default: sub } = await import('../test/fixtures/routing/moved/tree/top/sub/router');
  const { default: top } = await import('../test/fixtures/routing/moved/tree/top/router');
  // By itself, the subrouter is under its parent, and its parent where its base path says.
  expect(pathsOf(await sub)).toEqual(['top/sub/view']);
  // The app has a router above them, which gives the parent another place.
  await expect(router({ baseRoute: 'api', externalRouters: [top] })).rejects.toThrow(
    /moved[/\\]tree[/\\]top[/\\]router\.ts is under "\/api\/top" in this app, and was under "\/top" for a subrouter of it that was loaded before/,
  );
});

test("a subrouter's subrouter loads without the routers above it, with the URL it has under them", async () => {
  const { default: items } = await import('../test/fixtures/routing/context/deep/$id/items/router');
  const [list] = (await items).controllers as [new () => { invoke: (o: object) => unknown }];
  // Its base path comes from its parents', whether or not an app has them.
  expect(pathOf(list)).toBe('deep/:id/items/list');
  await expect(
    Object.assign(new list(), { access: { granted: true } }).invoke({ path: { id: '4' } }),
  ).resolves.toEqual({ id: 4, granted: true });
});

describe("a router's providers and imports", () => {
  test('are those of the routers made with its subrouter(), as the same instances', async () => {
    const { default: shared } = await import('../test/fixtures/routing/context/shared/router');
    const at = await endpointsOf(shared);
    expect(at['shared/list'].access).toBeInstanceOf(Access);
    // A provider of the subrouter is made from what its parent provides and imports.
    expect(at['shared/:id/view'].visits.access).toBe(at['shared/list'].access);
    expect(at['shared/:id/view'].visits.clock).toBeInstanceOf(Clock);
  });

  test('give way to a provider a subrouter lists itself: its own instance, and that of the routers under it', async () => {
    const { default: shared } = await import('../test/fixtures/routing/context/shared/router');
    const at = await endpointsOf(shared);
    expect(at['shared/:id/own/list'].access).toBeInstanceOf(Access);
    expect(at['shared/:id/own/list'].access).not.toBe(at['shared/list'].access);
    expect(at['shared/:id/own/deeper/list'].access).toBe(at['shared/:id/own/list'].access);
  });

  test('come with a subrouter that an app loads without its parent', async () => {
    const { default: child } = await import('../test/fixtures/routing/context/solo/$id/router');
    const at = await endpointsOf(child);
    expect(at['solo/:id/view'].access).toBeInstanceOf(Access);
    expect(at['solo/:id/view'].clock).toBeInstanceOf(Clock);
  });

  test("come with a subrouter's subrouter that an app loads without the routers above it", async () => {
    const { default: items } =
      await import('../test/fixtures/routing/context/deep/$id/items/router');
    expect((await endpointsOf(items))['deep/:id/items/list'].access).toBeInstanceOf(Access);
  });

  test('come with a subrouter loaded alone though a router above it imports another router', async () => {
    // The subrouter is no router of the app's own: the imported one is its only one.
    const imported = router({ baseRoute: 'imported' });
    const t = await tree({
      'router.ts': { router: { imports: [imported], providers: [Access] } },
      'child/router.ts': { subrouter: {} },
      'child/granted.endpoint.ts': {
        query: {
          inject: { access: Access },
          handler() {
            return this.access.granted;
          },
        },
      },
    });
    const app = await start((await t.load('child/router.ts')).default);
    const granted = await t.endpoint('child/granted.endpoint.ts');
    await expect(app.get(granted, { strict: false }).invoke()).resolves.toBe(true);
    await app.close();
  });

  test('include a module a subrouter imports again, which is the same module', async () => {
    const { default: shared } = await import('../test/fixtures/routing/context/shared/router');
    const at = await endpointsOf(shared);
    expect(at['shared/:id/own/list'].clock).toBe(at['shared/:id/view'].visits.clock);
  });

  test('are found by a ModuleRef an endpoint of the router injects', async () => {
    const t = await tree({
      'router.ts': { router: { providers: [Access] } },
      'module-ref.endpoint.ts': {
        query: {
          inject: { moduleRef: decorated<ModuleRef>(Inject(ModuleRef)) },
          handler: () => null,
        },
      },
    });
    const at = await endpointsOf((await t.load('router.ts')).default);
    const [{ moduleRef }] = Object.values(at) as [{ moduleRef: ModuleRef }];
    expect(moduleRef.get(Access)).toBeInstanceOf(Access);
  });

  test('are not exported: a router has no `exports`, however it is made', () => {
    // Options in a variable pass the compiler with a key the type lacks: the call refuses it.
    const options = { providers: [], exports: [Access] };
    expect(() => router(options)).toThrow(
      /^nestjs-endpoints: router\(\) in [\s\S]*`exports` is not a router option/,
    );
    expect(() => router().subrouter(options)).toThrow(
      /^nestjs-endpoints: subrouter\(\) in [\s\S]*`exports` is not a router option/,
    );
    // A key that is there and unset, as spreading a module's metadata leaves it, is no export.
    const unset = { providers: [], exports: undefined };
    expect(() => router(unset)).not.toThrow();
    expect(() => router({ exports: [Access] } as never)).toThrow(
      /router\(\) in [\s\S]*endpoint-router\.spec[\s\S]*`exports` is not a router option/,
    );
  });

  test('stay inside the router and the routers under it', async () => {
    const inside = router({ providers: [Access] });
    class Outside {}
    Module({
      imports: [inside],
      providers: [{ provide: 'outside', useFactory: (access: Access) => access, inject: [Access] }],
    })(Outside);
    await expect(start(Outside)).rejects.toThrow(/Nest can't resolve dependencies of the outside/);
  });

  test('take a provider for the whole app, and an import that is a promise', async () => {
    const guard = { canActivate: () => true };
    const parent = router({
      imports: [Promise.resolve({ module: ClockModule })],
      providers: [Access, { provide: APP_GUARD, useValue: guard }],
    });
    const child = parent.subrouter({
      providers: [{ provide: 'clock', useExisting: Clock }],
    });
    const app = await start(child);
    expect(app.get('clock', { strict: false })).toBeInstanceOf(Clock);
    await app.close();
  });
});

describe('a router with subrouters', () => {
  // Its providers are in a module of their own, which its subrouters import.
  const withChild = (files: Record<string, TreeFile>) =>
    tree({ ...files, 'child/router.ts': { subrouter: {} } });

  test('starts when it imports the router it is nested under', async () => {
    const { default: cycle } = await import('../test/fixtures/routing/context/cycle/router');
    const started = start(cycle).then(async (app) => {
      const found = app.get<unknown>('inner', { strict: false });
      await app.close();
      return found;
    });
    const hung = new Promise((resolve) => setTimeout(resolve, 2000, 'hung'));
    await expect(Promise.race([started, hung])).resolves.toBe(true);
  });

  test('has what it lists before what its parent does: a provider, then an import', async () => {
    const who = (value: string) => ({ provide: 'who', useValue: value });
    const exporting = (value: string) => {
      class Exporting {}
      Module({ providers: [who(value)], exports: ['who'] })(Exporting);
      return Exporting;
    };
    const seen = { provide: 'seen', useFactory: (value: string) => value, inject: ['who'] };
    const top = router({
      imports: [exporting("top's import")],
      providers: [who('top')],
    });
    const byImport = top.subrouter({ imports: [exporting("child's import")] });
    const under = byImport.subrouter({ providers: [seen] });
    const byProvider = top.subrouter({ providers: [who('child'), seen] });
    const plain = top.subrouter({ providers: [seen] });
    for (const [routed, expected] of [
      [under, "child's import"],
      [byProvider, 'child'],
      [plain, 'top'],
    ] as const) {
      const app = await start(routed);
      expect(app.get('seen', { strict: false })).toBe(expected);
      await app.close();
    }
  });

  test('makes each provider once, and registers one for the whole app once', async () => {
    let made = 0;
    class Counted {
      constructor() {
        made++;
      }
    }
    const guard = { canActivate: () => true };
    const parent = router({
      providers: [Counted, { provide: APP_GUARD, useValue: guard }],
    });
    const child = parent.subrouter({
      providers: [{ provide: 'uses', useExisting: Counted }],
    });
    const app = await start(NestjsEndpoints.forRoot(), parent, child);
    expect(made).toBe(1);
    expect(app.get(ApplicationConfig, { strict: false }).getGlobalGuards()).toEqual([guard]);
    await app.close();
  });

  test('is not one because of a subrouter() call that fails', async () => {
    const parent = router({ providers: [Access] });
    const transformed = z.object({ id: z.string() }).transform((x) => x) as never;
    expect(() =>
      parent.subrouter({
        context: {
          path: transformed,
        },
      }),
    ).toThrow(/`context\.path` must be a plain/);
    expect((await parent).providers).toContain(Access);
  });

  test('keeps its providers to itself and the routers under it', async () => {
    const t = await withChild({ 'router.ts': { router: { providers: [Access] } } });
    class Outside {}
    Module({
      imports: [(await t.load('router.ts')).default],
      providers: [{ provide: 'outside', useFactory: (access: Access) => access, inject: [Access] }],
    })(Outside);
    await expect(start(Outside)).rejects.toThrow(/Nest can't resolve dependencies of the outside/);
  });

  test("has its providers found by an endpoint's ModuleRef that is not strict", async () => {
    const t = await withChild({
      'router.ts': { router: { providers: [Access] } },
      'module-ref-of-parent.endpoint.ts': {
        query: {
          inject: { moduleRef: decorated<ModuleRef>(Inject(ModuleRef)) },
          handler: () => null,
        },
      },
    });
    const at = await endpointsOf((await t.load('router.ts')).default);
    const [{ moduleRef }] = Object.values(at) as [{ moduleRef: ModuleRef }];
    expect(moduleRef.get(Access, { strict: false })).toBeInstanceOf(Access);
    expect(() => moduleRef.get(Access)).toThrow(/could not find Access/);
  });

  test('fails an app that has it and a subrouter made after it was loaded', async () => {
    const parent = router({ providers: [Access] });
    const loaded = await parent;
    const child = parent.subrouter();
    // By itself, the subrouter has an instance of each of its parent's providers.
    await expect(start(child).then((app) => app.close())).resolves.toBeUndefined();
    // With its parent, which has made its own: the app would have two of each.
    await expect(start(NestjsEndpoints.forRoot(), loaded, child)).rejects.toThrow(
      /subrouter\(\) was called[\s\S]*endpoint-router\.spec[\s\S]*after an app had loaded it/,
    );
  });

  test('takes a subrouter made after it was loaded when it has no providers to make twice', async () => {
    const parent = router({ imports: [ClockModule] });
    const loaded = await parent;
    const child = parent.subrouter({
      providers: [{ provide: 'clock', useExisting: Clock }],
    });
    const app = await start(NestjsEndpoints.forRoot(), loaded, child);
    expect(app.get('clock', { strict: false })).toBeInstanceOf(Clock);
    await app.close();
  });
});

describe('a router in a folder that names a path parameter', () => {
  const nested = async () => {
    const { default: params } = await import('../test/fixtures/routing/params/router');
    const [subrouter] = nestedIn(await params);
    return subrouter.controllers![0]!;
  };

  test('has the parameter in its base path, and keeps a `_` folder above it', async () => {
    expect(pathOf(await nested())).toBe('params/_internal/:id/view/show');
  });

  test('is in the namespace of the router above when it names none of its own', async () => {
    expect(descriptorOf(await nested())?.namespaceChain).toEqual(['params']);
  });
});

describe("a router's lifecycle hooks", () => {
  class Stamp {
    constructor(readonly at = 7) {}
  }
  const HOOKS = [
    'onModuleInit',
    'onApplicationBootstrap',
    'onModuleDestroy',
    'beforeApplicationShutdown',
    'onApplicationShutdown',
  ] as const;

  test("are called by NestJS as a module's are, with what the router injects into itself on `this`", async () => {
    const calls: string[] = [];
    const hooked = router({
      providers: [Clock, Stamp],
      inject: { clock: Clock, stamp: Stamp },
      context: {
        injectOnRequest: { req: decorated<{ url: string }>(Req()) },
      },
      lifecycle: {
        onModuleInit() {
          expectTypeOf(this.clock).toEqualTypeOf<Clock>();
          // Not injected, and given to a handler per request.
          expectTypeOf(this).not.toHaveProperty('access');
          expectTypeOf(this).not.toHaveProperty('req');
          calls.push(`init ${this.clock instanceof Clock} ${this.stamp.at}`);
        },
        async onApplicationBootstrap() {
          await Promise.resolve();
          calls.push(`bootstrap ${this.stamp.at}`);
        },
        onModuleDestroy() {
          calls.push(`destroy ${this.stamp.at}`);
        },
        beforeApplicationShutdown(signal) {
          expectTypeOf(signal).toEqualTypeOf<string | undefined>();
          calls.push(`before shutdown ${this.stamp.at} ${signal}`);
        },
        onApplicationShutdown(signal) {
          calls.push(`shutdown ${this.stamp.at} ${signal}`);
        },
      },
    });
    const app = await start(hooked);
    expect(calls).toEqual(['init true 7', 'bootstrap 7']);
    await app.close();
    expect(calls.slice(2)).toEqual([
      'destroy 7',
      'before shutdown 7 undefined',
      'shutdown 7 undefined',
    ]);
  });

  test("have what the router's own `inject` gives, and not what its `context` gives its endpoints", async () => {
    // Its hooks and its endpoint, `read.endpoint.ts`, record what is on their `this`.
    const { default: hooks } = await import('../test/fixtures/routing/context/hooks/router');
    const app = await start(hooks);
    expect(probe.values.get('hooks')).toEqual([true, false]);
    const { default: read } = await import('../test/fixtures/routing/context/hooks/read.endpoint');
    await expect(app.get(read, { strict: false }).invoke()).resolves.toEqual([true, false]);
    await app.close();
  });

  test("of a subrouter have its own `inject` alone: not its parent's, nor a `context`", async () => {
    const seen: unknown[] = [];
    const parent = router({
      providers: [Clock, Access],
      inject: { clock: Clock },
      context: { inject: { access: Access } },
    });
    const child = parent.subrouter({
      inject: { mine: Clock },
      lifecycle: {
        onModuleInit() {
          expectTypeOf(this.mine).toEqualTypeOf<Clock>();
          // The parent's own, and what the routers give their endpoints.
          expectTypeOf(this).not.toHaveProperty('clock');
          expectTypeOf(this).not.toHaveProperty('access');
          seen.push(this.mine instanceof Clock, 'clock' in this, 'access' in this);
        },
      },
    });
    const app = await start(child);
    expect(seen).toEqual([true, false, false]);
    await app.close();
  });

  test.each([[null], [1], [[]], ['x']])('refuses a context given as %j', (context) => {
    expect(() => router({ context } as any)).toThrow(
      /router\(\) in .*: `context` must be an object of `path`, `inject`, and `injectOnRequest`\./,
    );
  });

  test('refuses a name in its context that a context does not have, in its types too', () => {
    expect(() => router({ context: { providers: [] } } as never)).toThrow(
      '`context.providers` is not a key of a context: it takes `path`, `inject`, and `injectOnRequest`.',
    );
  });

  test('of a router with subrouters have its providers', async () => {
    const seen: unknown[] = [];
    const parent = router({
      providers: [Clock],
      inject: { clock: Clock },
      lifecycle: {
        onModuleInit() {
          seen.push(this.clock);
        },
      },
    });
    const child = parent.subrouter({
      inject: { clock: Clock },
      lifecycle: {
        onModuleInit() {
          seen.push(this.clock);
        },
      },
    });
    const app = await start(NestjsEndpoints.forRoot(), parent, child);
    expect(seen).toEqual([app.get(Clock, { strict: false }), app.get(Clock, { strict: false })]);
    await app.close();
  });

  test('are those of the root router too', async () => {
    const calls: string[] = [];
    const root = NestjsEndpoints.forRoot({
      router: router({
        providers: [Clock],
        inject: { clock: Clock },
        lifecycle: {
          onModuleInit() {
            calls.push(`init ${this.clock instanceof Clock}`);
          },
        },
      }),
    });
    const app = await start(root);
    await app.close();
    expect(calls).toEqual(['init true']);
  });

  test('written as arrow functions are called, with no `this`', async () => {
    const calls: string[] = [];
    const app = await start(
      router({
        lifecycle: {
          onModuleInit: () => void calls.push('init'),
        },
      }),
    );
    await app.close();
    expect(calls).toEqual(['init']);
  });

  test('a router with none has nothing injected into it', async () => {
    // Nothing provides `Stamp`: only an endpoint or a hook would ask for it.
    const app = await start(
      router({
        context: {
          inject: { stamp: Stamp },
        },
      }),
    );
    await app.close();
    await expect(
      start(
        router({
          inject: { stamp: Stamp },
          lifecycle: {
            onModuleInit() {},
          },
        }),
      ),
    ).rejects.toThrow(/Stamp/);
  });

  test('have the properties and methods the router declares', async () => {
    const log: string[] = [];
    const declaring = router({
      providers: [Clock],
      inject: { clock: Clock },
      properties: () => ({
        notes: [] as string[],
        connection: undefined as { open: boolean } | undefined,
      }),
      methods: {
        note(what: string) {
          this.notes.push(`${what} ${this.clock instanceof Clock} ${this.connection?.open}`);
          return this.notes.length;
        },
      },
      lifecycle: {
        onModuleInit() {
          expectTypeOf<typeof this.note>().toEqualTypeOf<(what: string) => number>();
          expectTypeOf(this).not.toHaveProperty('missing');
          expectTypeOf<Parameters<typeof this.note>[0]>().toEqualTypeOf<string>();
          this.connection = { open: true };
          this.note('init');
        },
        onModuleDestroy() {
          this.note('destroy');
          log.push(...this.notes);
        },
      },
    });
    const app = await start(declaring);
    await app.close();
    expect(log).toEqual(['init true true', 'destroy true true']);
  });

  test('have the getters the router declares in its properties', async () => {
    const seen: unknown[] = [];
    const declaring = router({
      providers: [Clock],
      inject: { clock: Clock },
      properties: () => ({
        starts: 0,
        get started(): boolean {
          return this.starts > 0 && this.clock instanceof Clock;
        },
      }),
      lifecycle: {
        onModuleInit() {
          seen.push(this.started);
          this.starts++;
          seen.push(this.started);
        },
      },
    });
    await (await start(declaring)).close();
    expect(seen).toEqual([false, true]);
  });

  test('keep a getter that calls a method, and a setter, with the instance as their `this`', async () => {
    const seen: unknown[] = [];
    const declaring = router({
      providers: [Clock],
      inject: { clock: Clock },
      properties: () => ({
        starts: 0,
        get label(): string {
          return this.describe(this.starts);
        },
        set label(value: string) {
          this.starts = value.length;
        },
      }),
      methods: {
        describe(n: number) {
          return `${n} with a clock: ${this.clock instanceof Clock}`;
        },
      },
      lifecycle: {
        onModuleInit() {
          expectTypeOf<typeof this.label>().toEqualTypeOf<string>();
          seen.push(this.label);
          this.label = 'three';
          seen.push(this.starts, this.label);
        },
      },
    });
    await (await start(declaring)).close();
    expect(seen).toEqual(['0 with a clock: true', 5, '5 with a clock: true']);
  });

  test("each app has its own of a router's properties", async () => {
    const seen: number[] = [];
    const counting = router({
      properties: () => ({ starts: 0 }),
      lifecycle: {
        onModuleInit() {
          seen.push(++this.starts);
        },
      },
    });
    await (await start(counting)).close();
    await (await start(counting)).close();
    expect(seen).toEqual([1, 1]);
  });

  test('keep its properties and methods to the router: its endpoints and subrouters have none', async () => {
    // Its endpoint, `seen.endpoint.ts`, and its subrouter, `child/router.ts`, record what is on
    // their `this`.
    const { default: members } = await import('../test/fixtures/routing/context/members/router');
    const app = await start(members);
    expect(probe.values.get('child')).toEqual([false, false]);
    const { default: seen } =
      await import('../test/fixtures/routing/context/members/seen.endpoint');
    await expect(app.get(seen, { strict: false }).invoke()).resolves.toEqual([false, false]);
    await app.close();
  });

  test('are those of the root router too, with its properties and methods', async () => {
    const calls: string[] = [];
    const root = NestjsEndpoints.forRoot({
      router: router({
        properties: () => ({ name: 'root' }),
        methods: {
          named(what: string) {
            return `${what} ${this.name}`;
          },
        },
        lifecycle: {
          onModuleInit() {
            calls.push(this.named('init'));
          },
        },
      }),
    });
    await (await start(root)).close();
    expect(calls).toEqual(['init root']);
  });

  describe('have one member of each name on `this`', () => {
    test.each([
      [
        "a method named as the router's own",
        { methods: { configure() {} } },
        '`methods` declares `configure`, a name the router has',
      ],
      [
        'what it injects named as its own',
        { inject: { configure: Clock } },
        '`inject` declares `configure`, a name the router has',
      ],
      [
        'what it injects named as a lifecycle hook',
        { inject: { onModuleInit: Clock } },
        '`inject` declares `onModuleInit`, a lifecycle hook',
      ],
    ])('refuses %s', (_, options, message) => {
      expect(() => router({ ...options } as any)).toThrow(message);
    });

    test('fails the app as it starts for a property named as what is injected', async () => {
      type Injects = { clock: typeof Clock };
      expectTypeOf<() => { clock: number }>().not.toExtend<
        OptionsWith<undefined, Injects, { clock: number }>['properties']
      >();
      expectTypeOf<() => { count: number }>().toExtend<
        OptionsWith<undefined, Injects, { count: number }>['properties']
      >();
      const declaring = router({
        providers: [Clock],
        inject: { clock: Clock },
        properties: (() => ({ clock: 1 })) as never,
      });
      await expect(start(declaring)).rejects.toThrow(
        /router\(\) in .*: `properties` declares `clock`, which is injected/,
      );
    });

    test('refuses what it injects into itself named as its own, or as a lifecycle hook, in its types too', () => {
      type Own = { configure: typeof Clock };
      type Hook = { onApplicationShutdown: typeof Clock };
      type Named = { clock: typeof Clock };
      expectTypeOf<Own>().not.toExtend<OptionsWith<undefined, Own>['inject']>();
      expectTypeOf<Hook>().not.toExtend<OptionsWith<undefined, Hook>['inject']>();
      expectTypeOf<Named>().toExtend<OptionsWith<undefined, Named>['inject']>();
      expect(() =>
        router({
          inject: { configure: Clock, onApplicationShutdown: Clock, clock: Clock } as never,
        }),
      ).toThrow('`inject` declares `configure`, a name the router has');
    });

    test("refuses what its context injects named as a member of each endpoint's `this`, in its types too", () => {
      const create = (inject: object) => () => router({ context: { inject } } as any);
      expect(create({ handler: Clock })).toThrow(
        /`context\.inject` declares `handler`, a name each endpoint has: `this` has one member of each name/,
      );
      expect(create({ invoke: Clock })).toThrow(
        '`context.inject` declares `invoke`, a name each endpoint has',
      );
      expect(create({ onModuleInit: Clock })).toThrow(
        '`context.inject` declares `onModuleInit`, a lifecycle hook',
      );
      // A lifecycle hook, and each endpoint's own: what a subrouter takes too.
      type Hook = { onApplicationShutdown: typeof Clock };
      type Handler = { handler: typeof Clock };
      type Invoke = { invoke: typeof Clock };
      type Named = { clock: typeof Clock };
      expectTypeOf<{ inject: Hook }>().not.toExtend<OptionsWith<Hook>['context']>();
      expectTypeOf<{ inject: Handler }>().not.toExtend<OptionsWith<Handler>['context']>();
      expectTypeOf<{ inject: Invoke }>().not.toExtend<OptionsWith<Invoke>['context']>();
      expectTypeOf<{ inject: Named }>().toExtend<OptionsWith<Named>['context']>();
      expect(() =>
        router({
          context: { inject: { onApplicationShutdown: Clock, handler: Clock, clock: Clock } },
        } as never),
      ).toThrow('`context.inject` declares `onApplicationShutdown`');
      const parent = router();
      expect(() => parent.subrouter({ context: { inject: { invoke: Clock } } } as never)).toThrow(
        '`context.inject` declares `invoke`',
      );
    });

    test("takes in its context a name of the router's own: the router's `this` does not have it", () => {
      const taking = router({
        context: { inject: { configure: Clock, note: Clock } },
        methods: { note() {} },
      });
      expect(taking).toBeInstanceOf(Promise);
    });

    test("lets a subrouter's members take the names its parent injects: the subrouter's `this` has none of them", () => {
      const parent = router({
        inject: { clock: Clock },
        context: { inject: { access: Clock } },
      });
      // A lifecycle hook is no property; the names its parent injects are.
      type Methods = { clock(): void; access(): void };
      expectTypeOf<() => { onModuleInit: number }>().not.toExtend<
        OptionsWith<undefined, undefined, { onModuleInit: number }, Methods>['properties']
      >();
      expectTypeOf<Methods>().toExtend<
        OptionsWith<undefined, undefined, object, Methods>['methods']
      >();
      expect(() =>
        parent.subrouter({
          properties: (() => ({ onModuleInit: 1 })) as never,
          methods: { clock() {}, access() {} },
        }),
      ).not.toThrow();
    });
  });

  test('options typed with the exported types are taken as they were', () => {
    const ofRouter: EndpointRouterOptions<undefined, undefined, undefined> = { providers: [] };
    const ofRoot: NestjsEndpointsOptions = { watch: false };
    const ofInjectingRoot: NestjsEndpointsOptions = {
      router: router({
        context: {
          inject: { clock: Clock },
        },
      }),
    };
    expect(router(ofRouter)).toBeInstanceOf(Promise);
    expect(NestjsEndpoints.forRoot(ofRoot)).toBeInstanceOf(Promise);
    expect(NestjsEndpoints.forRoot(ofInjectingRoot)).toBeInstanceOf(Promise);
  });

  // Neither is an option the types have (see router-options.spec-d.ts). A hook is refused at
  // runtime too, as the types cannot catch it in an object made elsewhere.
  test('a hook it does not know throws', () => {
    expect(() => router({ lifecycle: { onInit() {} } } as never)).toThrow(
      '`lifecycle.onInit` is not a lifecycle hook',
    );
    expect(() => router().subrouter({ lifecycle: { onInit() {} } } as never)).toThrow(
      '`lifecycle.onInit` is not a lifecycle hook',
    );
  });

  test.each(HOOKS)('%s must be a function', (hook) => {
    expect(() => router({ lifecycle: { [hook]: 1 } } as any)).toThrow(
      new RegExp(`router\\(\\) in .*: \`lifecycle\\.${hook}\` must be a function\\.`),
    );
  });
});

describe('a lifecycle hook on what NestJS makes for each request', () => {
  // NestJS calls lifecycle hooks only on what it makes once.
  @Injectable({ scope: Scope.REQUEST })
  class PerRequest {}

  test('of an endpoint fails the app as it starts', async () => {
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest] } },
      'hooked.endpoint.ts': {
        query: {
          inject: { perRequest: PerRequest },
          lifecycle: {
            onModuleInit() {},
            onModuleDestroy() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(
      /the endpoint of .*hooked\.endpoint\.ts declares onModuleInit and onModuleDestroy, but NestJS makes it for each request/,
    );
  });

  test('of an endpoint whose request-scoped dependency is one of its provider fails the app as it starts', async () => {
    // Not request-scoped itself: NestJS makes it for each request for what it depends on.
    @Injectable()
    class UsesPerRequest {
      constructor(@Inject(PerRequest) readonly perRequest: PerRequest) {}
    }
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest, UsesPerRequest] } },
      'transitive.endpoint.ts': {
        query: {
          inject: { uses: UsesPerRequest },
          lifecycle: {
            onApplicationBootstrap() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(
      /the endpoint of .* declares onApplicationBootstrap, but NestJS makes it for each request/,
    );
  });

  test("of an endpoint that injects NestJS's REQUEST fails the app as it starts", async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'request.endpoint.ts': {
        query: {
          inject: { request: decorated<{ url: string }>(Inject(REQUEST)) },
          lifecycle: {
            onModuleDestroy() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(
      /the endpoint of .* declares onModuleDestroy, but NestJS makes it for each request/,
    );
  });

  test('of a router whose request-scoped dependency is one of its provider fails the app as it starts', async () => {
    @Injectable()
    class UsesPerRequest {
      constructor(@Inject(PerRequest) readonly perRequest: PerRequest) {}
    }
    const hooked = router({
      providers: [PerRequest, UsesPerRequest],
      inject: { uses: UsesPerRequest },
      lifecycle: {
        onModuleInit() {},
      },
    });
    await expect(start(hooked)).rejects.toThrow(
      /the router of .* declares onModuleInit, but NestJS makes it for each request/,
    );
  });

  test('of a router fails the app as it starts', async () => {
    const hooked = router({
      providers: [PerRequest],
      inject: { perRequest: PerRequest },
      lifecycle: {
        onApplicationShutdown() {},
      },
    });
    await expect(start(hooked)).rejects.toThrow(
      /the router of .*endpoint-router\.spec\.ts declares onApplicationShutdown, but NestJS makes it for each request/,
    );
  });

  test('of an endpoint in a module of its own fails an app that has a root', async () => {
    const Hooked = router().query({
      route: 'per-request/in-a-module',
      inject: { perRequest: PerRequest },
      lifecycle: {
        onModuleInit() {},
      },
      handler: () => null,
    });
    @Module({ controllers: [Hooked], providers: [PerRequest] })
    class OwnModule {}
    await expect(start(NestjsEndpoints.forRoot(), OwnModule)).rejects.toThrow(
      /the endpoint of .* declares onModuleInit/,
    );
  });

  test('of an endpoint in an app with no router and no root fails each request for it', async () => {
    // Nothing of this package starts with such an app: the endpoint tells when it is made.
    const Hooked = router().query({
      route: 'per-request/no-root',
      inject: { perRequest: PerRequest },
      lifecycle: {
        onModuleInit() {},
      },
      handler: () => null,
    });
    @Module({ controllers: [Hooked], providers: [PerRequest] })
    class OwnModule {}
    const app = await start(OwnModule);
    await expect(app.resolve(Hooked, undefined, { strict: false })).rejects.toThrow(
      /the endpoint of .* declares onModuleInit, but NestJS makes it for each request/,
    );
    await app.close();
  });

  test('is called when a guard of its router is made for each request: the endpoint is not', async () => {
    class PerRequestGuard implements CanActivate {
      constructor(readonly perRequest: PerRequest) {}

      canActivate() {
        return true;
      }
    }
    Inject(PerRequest)(PerRequestGuard, undefined, 0);
    let initialized = 0;
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest], guards: [PerRequestGuard] } },
      'guarded.endpoint.ts': {
        query: {
          lifecycle: {
            onModuleInit() {
              initialized++;
            },
          },
          handler: () => null,
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    expect(initialized).toBe(1);
    await app.close();
  });

  test('is not asked of a router with none, which starts with its properties and methods', async () => {
    const declaring = router({
      providers: [PerRequest],
      context: {
        inject: { perRequest: PerRequest },
      },
      properties: () => ({ starts: 0 }),
      methods: { started() {} },
    });
    await expect(start(declaring).then((app) => app.close())).resolves.toBeUndefined();
  });

  test('is not asked of one with none: it has its properties and methods, for each request', async () => {
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest] } },
      'counted.endpoint.ts': {
        query: {
          inject: { perRequest: PerRequest },
          properties: () => ({ calls: 0 }),
          methods: {
            count() {
              return ++this.calls;
            },
          },
          handler() {
            return this.count();
          },
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    const counted = await t.endpoint('counted.endpoint.ts');
    const made = () => app.resolve(counted, undefined, { strict: false });
    const [one, other] = [await made(), await made()];
    expect(one).not.toBe(other);
    await one.invoke();
    await expect(one.invoke()).resolves.toBe(2);
    await expect(other.invoke()).resolves.toBe(1);
    await app.close();
  });
});

describe("what a subrouter's endpoints get from the routers above it", () => {
  const WHICH = Symbol('which');
  const valued = (value: string) => ({ provide: WHICH, useValue: value });
  /** A module that exports `WHICH` as `value`. */
  const exporting = (value: string) => {
    class Exporting {}
    Module({ providers: [valued(value)], exports: [WHICH] })(Exporting);
    return Exporting;
  };

  test.each([
    [
      'its own provider',
      { child: true, childImport: true, parent: true, parentImport: true },
      'child provider',
    ],
    ['its own import', { childImport: true, parent: true, parentImport: true }, 'child import'],
    ["its parent's provider", { parent: true, parentImport: true }, 'parent provider'],
    ["its parent's import", { parentImport: true }, 'parent import'],
  ])('is %s before what is further up', async (_, levels, expected) => {
    const t = await tree({
      'router.ts': {
        router: {
          providers: 'parent' in levels ? [valued('parent provider')] : [],
          imports: 'parentImport' in levels ? [exporting('parent import')] : [],
        },
      },
      'child/router.ts': {
        subrouter: {
          providers: 'child' in levels ? [valued('child provider')] : [],
          imports: 'childImport' in levels ? [exporting('child import')] : [],
        },
      },
      'child/which.endpoint.ts': {
        query: {
          inject: { which: decorated<string>(Inject(WHICH)) },
          handler() {
            return this.which;
          },
        },
      },
    });
    const parent = (await t.load('router.ts')).default;
    const child = (await t.load('child/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot(), parent, child);
    const which = await t.endpoint('child/which.endpoint.ts');
    await expect(app.get(which, { strict: false }).invoke()).resolves.toBe(expected);
    await app.close();
  });

  describe('when one of them, three levels up, injects a request-scoped provider', () => {
    @Injectable({ scope: Scope.REQUEST })
    class PerRequest {
      static made = 0;
      readonly id = ++PerRequest.made;
    }
    /** Routers, from the top: the top injects `PerRequest`; each has one endpoint. */
    const lineage = async (bottom: { lifecycle?: { onModuleInit?: () => void } } = {}) => {
      const handler = function (this: { perRequest: PerRequest }) {
        return this.perRequest.id;
      };
      const t = await tree({
        'router.ts': {
          router: {
            providers: [PerRequest],
            context: {
              inject: { perRequest: PerRequest },
            },
          },
        },
        'top.endpoint.ts': { query: { handler } },
        'one/router.ts': { subrouter: {} },
        'one/two/router.ts': { subrouter: {} },
        'one/two/two.endpoint.ts': { query: { handler } },
        'one/two/three/router.ts': { subrouter: { ...bottom } },
        'one/two/three/three.endpoint.ts': { query: { handler } },
      });
      const routers: Promise<DynamicModule>[] = [];
      for (const file of [
        'router.ts',
        'one/router.ts',
        'one/two/router.ts',
        'one/two/three/router.ts',
      ]) {
        routers.push((await t.load(file)).default);
      }
      /** Its endpoints, from the top, once an app has loaded them. */
      const endpoints = async () => [
        await t.endpoint('top.endpoint.ts'),
        await t.endpoint('one/two/two.endpoint.ts'),
        await t.endpoint('one/two/three/three.endpoint.ts'),
      ];
      return { routers, endpoints };
    };

    test('every endpoint under it is made for each request, as NestJS makes what depends on one', async () => {
      const { routers, endpoints } = await lineage();
      const app = await start(NestjsEndpoints.forRoot(), ...routers);
      const classes = await endpoints();
      for (const cls of classes) {
        // NestJS has no instance made once to give.
        expect(() => app.get(cls, { strict: false })).toThrow(/scoped/);
      }
      const request = ContextIdFactory.create();
      const other = ContextIdFactory.create();
      const resolve = (cls: Type, contextId: ContextId) =>
        app.resolve<{ invoke: () => Promise<number> }>(cls, contextId, { strict: false });
      const [top, , three] = classes as [Type, Type, Type];
      const inRequest = [await resolve(top, request), await resolve(three, request)];
      const inOther = await resolve(three, other);
      // One provider for each request, which every endpoint in it shares.
      const [a, b, c] = await Promise.all([...inRequest, inOther].map((e) => e.invoke()));
      expect(a).toBe(b);
      expect(c).not.toBe(a);
      // And an endpoint instance for each request.
      expect(inOther).not.toBe(inRequest[1]);
      await app.close();
    });

    test("a router under it that declares a lifecycle hook starts, and calls it: the provider is its endpoints', not its own", async () => {
      const calls: string[] = [];
      const { routers, endpoints } = await lineage({
        lifecycle: {
          onModuleInit: () => void calls.push('init'),
        },
      });
      const app = await start(NestjsEndpoints.forRoot(), ...routers);
      expect(calls).toEqual(['init']);
      const atThree = await app.resolve<{ invoke: () => Promise<number> }>(
        (await endpoints())[2]!,
        ContextIdFactory.create(),
        { strict: false },
      );
      await expect(atThree.invoke()).resolves.toBeTypeOf('number');
      await app.close();
    });
  });

  test('a transient provider of a router above is made for each endpoint that injects it', async () => {
    @Injectable({ scope: Scope.TRANSIENT })
    class Each {
      static made = 0;
      readonly id = ++Each.made;
    }
    const handler = function (this: { each: Each }) {
      return this.each.id;
    };
    const t = await tree({
      'router.ts': {
        router: {
          providers: [Each],
          context: {
            inject: { each: Each },
          },
        },
      },
      'middle/router.ts': { subrouter: {} },
      'middle/middle.endpoint.ts': { query: { handler } },
      'middle/bottom/router.ts': { subrouter: {} },
      'middle/bottom/bottom.endpoint.ts': { query: { handler } },
    });
    const top = (await t.load('router.ts')).default;
    const middle = (await t.load('middle/router.ts')).default;
    const bottom = (await t.load('middle/bottom/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot(), top, middle, bottom);
    const atMiddle = await t.endpoint('middle/middle.endpoint.ts');
    const atBottom = await t.endpoint('middle/bottom/bottom.endpoint.ts');
    const ids = await Promise.all(
      [atMiddle, atBottom].map((cls) =>
        app.get<{ invoke: () => Promise<number> }>(cls, { strict: false }).invoke(),
      ),
    );
    // Made once for each, as the app starts: both are made once.
    expect(new Set(ids).size).toBe(2);
    await app.close();
  });
});
