import {
  type CallHandler,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Headers,
  Injectable,
  Module,
  type NestInterceptor,
  Req,
  Scope,
} from '@nestjs/common';
import {
  INTERCEPTORS_METADATA,
  PROPERTY_DEPS_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants';
import { z } from 'zod';
import type { AppUser, Db } from '../test/fixtures/routing/expecting/router';
import { guardsOf, pathOf, start, tree, type TreeFile } from '../test/routing';
import { tagDescriptions } from './codegen/hash';
import { descriptorOf } from './descriptors';
import { endpointsUnder, router } from './endpoint-router';
import { decorated, given } from './injections';
import { NestjsEndpoints } from './nestjs-endpoints';

// A router an app does not find in its folders, as one a library of its monorepo exports, is
// nested under the router that lists it in `externalRouters`, and has what that router gives.

@Injectable()
class Clock {
  now() {
    return 42;
  }
}

@Injectable()
class OtherClock extends Clock {}

@Injectable()
class AboveGuard implements CanActivate {
  canActivate() {
    return true;
  }
}

@Injectable()
class LibraryGuard implements CanActivate {
  canActivate() {
    return true;
  }
}

/**
 * A router as a library exports one, `lib/router.ts` in a tree of its own, with the endpoint
 * `ping` beside it, and the other files of `files`.
 */
async function library(options: Record<string, any> = {}, files: Record<string, TreeFile> = {}) {
  const t = await tree({
    'lib/router.ts': { router: { baseRoute: 'shared', namespace: 'shared', ...options } },
    // The names its handler is given, and what it is given as `clock`.
    'lib/ping.endpoint.ts': {
      query: {
        route: 'ping',
        handler: (given: object) => ({
          given: Object.keys(given).sort(),
          now: (given as { clock?: Clock }).clock?.now(),
        }),
      },
    },
    ...files,
  });
  return {
    t,
    lib: (await t.load('lib/router.ts')).default,
    ping: await t.endpoint('lib/ping.endpoint.ts'),
  };
}

/** The router of an app, `app/router.ts` in a tree of its own, which lists a library's. */
async function appRouter(options: Record<string, any>) {
  const t = await tree({ 'app/router.ts': { router: options } });
  return { above: (await t.load('app/router.ts')).default };
}

describe('a router another lists in `externalRouters`', () => {
  test('is under its base path and in its namespace', async () => {
    const { lib, ping } = await library();
    const { above } = await appRouter({
      baseRoute: 'api',
      namespace: 'api',
      externalRouters: [lib],
    });
    const module = await above;
    expect(pathOf(ping)).toBe('api/shared/ping');
    expect(descriptorOf(ping)?.namespaceChain).toEqual(['api', 'shared']);
    expect(endpointsUnder(module)).toEqual([ping]);
  });

  test('is at the base path it is registered with, in place of its own', async () => {
    const { lib, ping } = await library();
    const { above } = await appRouter({
      baseRoute: 'api',
      externalRouters: [lib.register({ baseRoute: 'v1/common' })],
    });
    await above;
    expect(pathOf(ping)).toBe('api/v1/common/ping');
  });

  test('with no base path of its own, is at that of the router that lists it', async () => {
    const { lib, ping } = await library({ baseRoute: undefined });
    const { above } = await appRouter({ baseRoute: 'api', externalRouters: [lib] });
    await above;
    expect(pathOf(ping)).toBe('api/ping');
  });

  test('has the guards of the router that lists it, before its own', async () => {
    const { lib, ping } = await library({ guards: [LibraryGuard] });
    const { above } = await appRouter({ guards: [AboveGuard], externalRouters: [lib] });
    await above;
    expect(guardsOf(ping)).toEqual(['AboveGuard', 'LibraryGuard']);
  });

  test('resolves what the router that lists it provides', async () => {
    const { lib, ping } = await library({ context: { inject: { clock: Clock } } });
    const { above } = await appRouter({ providers: [Clock], externalRouters: [lib] });
    const app = await start(above);
    expect(await app.get(ping, { strict: false }).invoke()).toEqual({
      given: ['clock', 'schemas'],
      now: 42,
    });
  });

  test('gives its endpoints the context of the router that lists it', async () => {
    const { lib, ping } = await library();
    const { above } = await appRouter({
      providers: [Clock],
      context: { inject: { clock: Clock } },
      externalRouters: [lib],
    });
    const app = await start(above);
    expect(await app.get(ping, { strict: false }).invoke()).toEqual({
      given: ['clock', 'schemas'],
      now: 42,
    });
  });

  test('keeps what its own context declares under a name both have', async () => {
    @Injectable()
    class Late extends OtherClock {
      override now() {
        return 7;
      }
    }
    const { lib, ping } = await library({
      context: { inject: { clock: Late } },
      providers: [Late],
    });
    const { above } = await appRouter({
      providers: [Clock],
      context: { inject: { clock: Clock } },
      externalRouters: [lib],
    });
    const app = await start(above);
    expect(await app.get(ping, { strict: false }).invoke()).toMatchObject({ now: 7 });
  });

  test("has an endpoint's own async interceptors built again with what that router gives", async () => {
    const { t, lib } = await library(
      {},
      {
        'lib/timed.endpoint.ts': {
          query: {
            route: 'timed',
            interceptors: [async ({ next }: { next: () => Promise<unknown> }) => next()],
            handler: () => null,
          },
        },
      },
    );
    const timed = await t.endpoint('lib/timed.endpoint.ts');
    /** The endpoint's async interceptor as its last setup made it, and what it injects. */
    const host = () => {
      const handler = (timed.prototype as { handler: object }).handler;
      const [first] = Reflect.getMetadata(INTERCEPTORS_METADATA, handler) as {
        name: string;
      }[];
      const injected = (Reflect.getMetadata(PROPERTY_DEPS_METADATA, first!) ?? []) as {
        key: string;
      }[];
      return { host: first, injected: injected.map((d) => d.key) };
    };
    // Set up as the spec imports its file, with its router's own context: nothing to inject.
    const before = host();
    expect(before.host!.name).toMatch(/^AsyncInterceptors\(.*timed\.endpoint\.ts\)$/);
    expect(before.injected).toEqual([]);
    const { above } = await appRouter({
      providers: [Clock],
      context: { inject: { clock: Clock } },
      externalRouters: [lib],
    });
    await above;
    // Then again as its router loads under the one that lists it: a host of its own, given the
    // provider that router gives.
    const after = host();
    expect(after.host).not.toBe(before.host);
    expect(after.injected).toEqual(['context:clock']);
  });

  test('has NestJS inject each name once, whichever router gives it', async () => {
    const { lib, ping } = await library({
      context: {
        inject: { clock: Clock },
        injectOnRequest: { request: decorated(Req()) },
      },
    });
    // Set up as the spec imports its file, with its router's own context, then again as that
    // router loads under the one that lists it.
    const injected = () =>
      (Reflect.getMetadata(PROPERTY_DEPS_METADATA, ping) as { key: string }[]).map((d) => d.key);
    const onRequest = () =>
      Object.keys(Reflect.getMetadata(ROUTE_ARGS_METADATA, ping, 'handler') as object).length;
    expect([injected(), onRequest()]).toEqual([['clock'], 2]);
    const { above } = await appRouter({
      providers: [Clock, OtherClock],
      context: {
        inject: { other: OtherClock },
        injectOnRequest: { headers: decorated(Headers()) },
      },
      externalRouters: [lib],
    });
    await above;
    expect([injected().sort(), onRequest()]).toEqual([['clock', 'other'], 3]);
  });

  test('gives it to the endpoints its folder holds, and to those of its subrouters', async () => {
    const found = (await import('../test/fixtures/routing/library/router')).default;
    const { above } = await appRouter({
      baseRoute: 'api',
      namespace: 'api',
      providers: [Clock],
      context: { inject: { clock: Clock } },
      guards: [AboveGuard],
      externalRouters: [found],
    });
    const app = await start(NestjsEndpoints.forRoot({ router: above }));
    // Its own endpoint, and that of the subrouter it makes in a folder under it.
    const under = Object.fromEntries(endpointsUnder(await found).map((cls) => [pathOf(cls), cls]));
    expect(Object.keys(under).sort()).toEqual(['api/library/inner/view', 'api/library/list']);
    expect(descriptorOf(under['api/library/list']!)?.namespaceChain).toEqual(['api', 'library']);
    expect(descriptorOf(under['api/library/inner/view']!)?.namespaceChain).toEqual([
      'api',
      'library',
      'inner',
    ]);
    for (const cls of Object.values(under)) {
      expect(guardsOf(cls)).toEqual(['AboveGuard']);
      expect(await app.get(cls, { strict: false }).invoke()).toEqual(['clock', 'schemas']);
    }
  });

  test('gives a router made with its subrouter() the guards above it, wherever an app loads that one', async () => {
    const { t, lib } = await library(
      { guards: [LibraryGuard] },
      {
        'lib/kid/router.ts': { subrouter: {} },
        'lib/kid/view.endpoint.ts': { query: { route: 'view', handler: () => null } },
      },
    );
    const kid = (await t.load('lib/kid/router.ts')).default;
    const { above } = await appRouter({ guards: [AboveGuard], externalRouters: [lib] });
    // Loaded by the app before the routers above it, which then find it where it took them to
    // be: the router above places its library under no base path of its own.
    await start(kid, above);
    const view = await t.endpoint('lib/kid/view.endpoint.ts');
    expect(pathOf(view)).toBe('shared/kid/view');
    expect(guardsOf(view)).toEqual(['AboveGuard', 'LibraryGuard']);
  });

  test('is not one made with subrouter(): that one is under its parent', async () => {
    const { lib } = await library();
    const kid = lib.subrouter();
    expect(() => router({ externalRouters: [kid] })).toThrow(
      /router-routers\.spec\.ts lists the router of .*router-routers\.spec\.ts in `externalRouters`, which is a subrouter of .*lib[/\\]router\.ts: it is under that router\./,
    );
  });

  test('lists routers of its own, each under it and given what is above both', async () => {
    const { lib: inner, ping } = await library({ baseRoute: 'inner', namespace: 'inner' });
    const between = await tree({
      'middle/router.ts': {
        router: {
          baseRoute: 'middle',
          namespace: 'middle',
          guards: [LibraryGuard],
          externalRouters: [inner],
        },
      },
    });
    const middle = (await between.load('middle/router.ts')).default;
    const { above } = await appRouter({
      baseRoute: 'api',
      providers: [Clock],
      context: { inject: { clock: Clock } },
      guards: [AboveGuard],
      externalRouters: [middle],
    });
    const app = await start(above);
    expect(pathOf(ping)).toBe('api/middle/inner/ping');
    expect(descriptorOf(ping)?.namespaceChain).toEqual(['middle', 'inner']);
    expect(guardsOf(ping)).toEqual(['AboveGuard', 'LibraryGuard']);
    expect(await app.get(ping, { strict: false }).invoke()).toMatchObject({ now: 42 });
  });

  test('has the path parameters of the router that lists it, validated', async () => {
    const { t, lib } = await library(
      {},
      {
        'lib/where.endpoint.ts': {
          query: { route: 'where', handler: (given: Record<string, any>) => given.path },
        },
      },
    );
    const { above } = await appRouter({
      baseRoute: 'clinics/:clinicId',
      context: { path: z.object({ clinicId: z.coerce.number() }) },
      externalRouters: [lib],
    });
    const app = await start(above);
    const where = await t.endpoint('lib/where.endpoint.ts');
    expect(pathOf(where)).toBe('clinics/:clinicId/shared/where');
    expect(descriptorOf(where)?.pathParams).toEqual([
      { name: 'clinicId', schema: { type: 'number' } },
    ]);
    const mounted = app.get(where, { strict: false });
    expect(await mounted.invoke({ path: { clinicId: '7' } })).toEqual({ clinicId: 7 });
    await expect(mounted.invoke({ path: { clinicId: 'seven' } })).rejects.toThrow(
      'Validation failed',
    );
  });

  test('resolves what the router that lists it imports', async () => {
    @Module({ providers: [Clock], exports: [Clock] })
    class ClockModule {}
    const { lib, ping } = await library({ context: { inject: { clock: Clock } } });
    const { above } = await appRouter({ imports: [ClockModule], externalRouters: [lib] });
    const app = await start(above);
    expect(await app.get(ping, { strict: false }).invoke()).toMatchObject({ now: 42 });
  });

  test('has the interceptors of the router that lists it, before its own', async () => {
    @Injectable()
    class AboveInterceptor implements NestInterceptor {
      intercept(_: ExecutionContext, next: CallHandler) {
        return next.handle();
      }
    }
    @Injectable()
    class LibraryInterceptor extends AboveInterceptor {}
    const { lib, ping } = await library({ interceptors: [LibraryInterceptor] });
    const { above } = await appRouter({
      interceptors: [AboveInterceptor],
      externalRouters: [lib],
    });
    await above;
    expect(
      (Reflect.getMetadata(INTERCEPTORS_METADATA, ping) as { name: string }[]).map((i) => i.name),
    ).toEqual(['AboveInterceptor', 'LibraryInterceptor']);
  });

  test('starts after the router that lists it, and its endpoints after it', async () => {
    const started: string[] = [];
    const hook = (name: string) => ({
      lifecycle: {
        onModuleInit() {
          started.push(name);
        },
      },
    });
    const t = await tree({
      'lib/router.ts': { router: { baseRoute: 'shared', ...hook('library') } },
      'lib/hooked.endpoint.ts': {
        query: { route: 'hooked', ...hook('endpoint'), handler: () => null },
      },
    });
    const { above } = await appRouter({
      externalRouters: [(await t.load('lib/router.ts')).default],
      ...hook('above'),
    });
    await start(above);
    expect(started).toEqual(['above', 'library', 'endpoint']);
  });

  test('fails an app for a lifecycle hook on an endpoint the listing router makes per request', async () => {
    @Injectable({ scope: Scope.REQUEST })
    class PerRequest {}
    const t = await tree({
      'lib/router.ts': { router: { baseRoute: 'shared' } },
      // Nothing of its own is per request: what the listing router gives it is.
      'lib/hooked-per-request.endpoint.ts': {
        query: {
          route: 'hooked-per-request',
          lifecycle: { onModuleInit() {} },
          handler: () => null,
        },
      },
    });
    const { above } = await appRouter({
      providers: [PerRequest],
      context: { inject: { perRequest: PerRequest } },
      externalRouters: [(await t.load('lib/router.ts')).default],
    });
    await expect(start(above)).rejects.toThrow(
      /the endpoint of .*lib[/\\]hooked-per-request\.endpoint\.ts declares onModuleInit, but NestJS makes it for each request/,
    );
  });

  test("has its description on its namespace, under the listing router's", async () => {
    const { lib } = await library({ namespace: 'shared', description: 'What the apps share' });
    const { above } = await appRouter({ namespace: 'api', externalRouters: [lib] });
    await above;
    expect(tagDescriptions().get('api/shared')).toBe('What the apps share');
  });

  test.each([
    ['nothing', {}, 'api/shared/ping'],
    ['an empty base path', { baseRoute: '' }, 'api/ping'],
    ['a base path with slashes around it', { baseRoute: '/v2/common/' }, 'api/v2/common/ping'],
  ])('registered with %s, is under the router that lists it', async (_, listing, path) => {
    const { lib, ping } = await library();
    const { above } = await appRouter({
      baseRoute: '/api/',
      externalRouters: [lib.register(listing)],
    });
    await above;
    expect(pathOf(ping)).toBe(path);
  });

  test('is at the root with the router that lists it, when neither has a base path', async () => {
    const { lib, ping } = await library({ baseRoute: undefined });
    const { above } = await appRouter({ externalRouters: [lib] });
    await above;
    expect(pathOf(ping)).toBe('ping');
  });

  test('is not a router of the app in its own right: an app with one root has one', async () => {
    const { lib } = await library();
    const { lib: another } = await library({ baseRoute: 'another' });
    // Two routers with no root fail an app; the two listed are under the one that lists them.
    const { above } = await appRouter({ externalRouters: [lib, another] });
    await expect(start(above)).resolves.toBeDefined();
  });

  test('is listed once by a router too: twice in one `externalRouters` fails', async () => {
    const { lib } = await library();
    expect(() => router({ externalRouters: [lib, lib.register({ baseRoute: 'again' })] })).toThrow(
      /lists the router of .* in `externalRouters`, which .* lists already/,
    );
  });

  test('alone, has only its own: nothing gave it more', async () => {
    const { lib, ping } = await library();
    const app = await start(lib);
    expect(pathOf(ping)).toBe('shared/ping');
    expect(await app.get(ping, { strict: false }).invoke()).toEqual({
      given: ['schemas'],
      now: undefined,
    });
  });

  test('is listed by one router: a second that lists it fails, naming both', async () => {
    const { lib } = await library();
    // Listed as the router that lists it is made, not as it loads.
    void router({ externalRouters: [lib] });
    expect(() => router({ externalRouters: [lib] })).toThrow(
      /router-routers\.spec\.ts lists the router of .*lib[/\\]router\.ts in `externalRouters`, which .*router-routers\.spec\.ts lists already/,
    );
  });

  test('is listed before it loads: one an app has loaded fails, naming it', async () => {
    const { lib } = await library();
    await lib;
    expect(() => router({ externalRouters: [lib] })).toThrow(
      /router-routers\.spec\.ts lists the router of .*lib[/\\]router\.ts in `externalRouters`, which has loaded already: where it is, and what its endpoints are given, are settled as it loads\./,
    );
  });

  describe('one of whose subrouters has loaded already, as a test loads one by itself', () => {
    const subrouterLoaded = async () => {
      const made = await library(
        {},
        {
          'lib/under/router.ts': { subrouter: {} },
          'lib/under/list.endpoint.ts': { query: { handler: () => null } },
        },
      );
      // Its parent, the library's router, has not loaded.
      await (
        await made.t.load('lib/under/router.ts')
      ).default;
      return made;
    };
    const refusal =
      /router-routers\.spec\.ts lists the router of .*lib[/\\]router\.ts in `externalRouters`, and .*lib[/\\]under[/\\]router\.ts, a router under it, has loaded already: what its endpoints are given, and the guards and interceptors that run for them, were settled as it loaded, without those of this router\. List the router before an app loads a router under it\./;

    test.each([
      ['a context', { providers: [Clock], context: { inject: { clock: Clock } } }],
      ['a guard', { guards: [AboveGuard] }],
      [
        'an interceptor',
        { interceptors: [{ intercept: (_: unknown, next: any) => next.handle() }] },
      ],
      ['an async interceptor', { interceptors: [({ next }: { next: () => unknown }) => next()] }],
    ])(
      'is refused by a router that gives its endpoints %s, which that subrouter would be without',
      async (_, gives) => {
        const { lib } = await subrouterLoaded();
        expect(() => router({ ...gives, externalRouters: [lib] })).toThrow(refusal);
      },
    );

    test('is listed by a router that gives its endpoints nothing', async () => {
      const { lib } = await subrouterLoaded();
      expect(() =>
        router({ providers: [Clock], namespace: 'api', externalRouters: [lib] }),
      ).not.toThrow();
    });

    test('is refused by a subrouter of a router that gives them something, too', async () => {
      const { lib } = await subrouterLoaded();
      const parent = router({ guards: [AboveGuard] });
      expect(() => parent.subrouter({ externalRouters: [lib] })).toThrow(refusal);
    });
  });

  test('that lists a router which has loaded already is refused by a router that gives something, naming that one', async () => {
    const { lib } = await library();
    const { above: middle } = await appRouter({ baseRoute: 'middle', externalRouters: [lib] });
    // The library's router, by itself: the router that lists it has not loaded.
    await lib;
    expect(() => router({ guards: [AboveGuard], externalRouters: [middle] })).toThrow(
      /lists the router of .*app[/\\]router\.ts in `externalRouters`, and .*lib[/\\]router\.ts, a router under it, has loaded already/,
    );
  });

  test('is a router: anything else listed fails, naming what lists it', () => {
    expect(() => router({ externalRouters: [class NotARouter {} as never] })).toThrow(
      /router-routers\.spec\.ts: `externalRouters` lists NotARouter, which is not a router/,
    );
  });

  test('is a router of this version: one an earlier version of the package made fails, saying so', () => {
    // What an earlier version's router carries: the key that tells one, of its own state.
    const earlier = Object.assign(Promise.resolve({}), {
      [Symbol('nestjs-endpoints:router')]: { file: '/lib/router.ts' },
    });
    expect(() => router({ externalRouters: [earlier as never] })).toThrow(
      /router-routers\.spec\.ts: `externalRouters` lists a router made by another version of nestjs-endpoints, which this one can't use\. Every package that makes or lists routers uses the same version of it\.$/,
    );
  });

  test('loaded by itself before the router that lists it places it elsewhere, fails, naming both places', async () => {
    const { lib } = await library();
    const { above } = await appRouter({ externalRouters: [lib.register({ baseRoute: 'v1' })] });
    await lib;
    await expect(above).rejects.toThrow(
      /^nestjs-endpoints: the router of .*lib[/\\]router\.ts is under "\/v1" in this app, and was under "\/shared" as it loaded before, without the router that lists it\. A router registers once in a process, so that one keeps the first place\. Load it by itself in another test file\.$/,
    );
  });

  test('loaded by itself before the router that lists it, where that router places it too, is under it', async () => {
    const { lib, ping } = await library();
    const { above } = await appRouter({ externalRouters: [lib] });
    await lib;
    const module = await above;
    expect(endpointsUnder(module)).toContain(ping);
    expect(pathOf(ping)).toBe('shared/ping');
  });

  test('a router in the externalRouters of a subrouter has its guards and context', async () => {
    interface User {
      id: string;
    }
    @Injectable()
    class AdminGuard implements CanActivate {
      canActivate() {
        return true;
      }
    }
    // What NestJS gives a handler as `user` at a request.
    const currentUser = (_: unknown, context: ExecutionContext) =>
      context.switchToHttp().getRequest<{ user?: User }>().user;
    // Another package: its router is not in a folder of the app's routers.
    const lib = await tree({
      'lib/router.ts': { router: { expects: { user: given<User>() } } },
      'lib/whoami.endpoint.ts': {
        query: { handler: ({ user }: Record<string, any>) => user },
      },
    });
    const app = await tree({
      'app/router.ts': { router: {} },
      'app/admin/router.ts': {
        subrouter: {
          guards: [AdminGuard],
          context: {
            injectOnRequest: { user: decorated<User>(createParamDecorator(currentUser)()) },
          },
          externalRouters: [
            (await lib.load('lib/router.ts')).default.register({ baseRoute: 'tools' }),
          ],
        },
      },
    });
    // It loads only if what it `expects` is given, by the subrouter's context.
    await start((await app.load('app/router.ts')).default);
    const whoami = await lib.endpoint('lib/whoami.endpoint.ts');
    expect(pathOf(whoami)).toBe('admin/tools/whoami');
    expect(guardsOf(whoami)).toContain('AdminGuard');
    // What NestJS gives its handler at a request, besides the response: the subrouter's `user`.
    const onRequest = Object.values(
      Reflect.getMetadata(ROUTE_ARGS_METADATA, whoami, 'handler') as Record<
        string,
        { factory?: unknown }
      >,
    );
    expect(onRequest.map((arg) => arg.factory).filter(Boolean)).toEqual([currentUser]);
  });
});

describe('a router that expects names from the router that lists it', () => {
  @Injectable()
  class PgDb implements Db {
    query(sql: string) {
      return [sql];
    }
  }

  /** What a library's router names as it is given. */
  const expects = () => ({ db: given<Db>(), user: given<AppUser>() });

  test('types them in its handlers, and is given them by that router', async () => {
    // Real files, which the compiler checks: the types are its endpoint's.
    const { default: lib } = await import('../test/fixtures/routing/expecting/router');
    const { above } = await appRouter({
      providers: [PgDb],
      context: { inject: { db: PgDb, user: PgDb } },
      externalRouters: [lib],
    });
    const app = await start(above);
    const { default: rows } = await import('../test/fixtures/routing/expecting/rows.endpoint');
    expect(await app.get(rows, { strict: false }).invoke()).toEqual(['select 1']);
  });

  test('fails as it loads when the router that lists it gives it none of one', async () => {
    const { lib } = await library({ expects: expects() });
    const { above } = await appRouter({
      providers: [PgDb],
      context: { inject: { db: PgDb } },
      externalRouters: [lib],
    });
    await expect(above).rejects.toThrow(
      /router\(\) in .*lib[/\\]router\.ts: `expects` names `user`, which .*app[/\\]router\.ts, the router that lists it in `externalRouters`, does not give its endpoints\. Add `user` to the `context` of that router\./,
    );
  });

  test('fails as it loads when no router lists it', async () => {
    const { lib } = await library({ expects: expects() });
    await expect(lib).rejects.toThrow(
      /`expects` names `db` and `user`, and no router lists it in `externalRouters`: an app lists it in the `externalRouters` of a router whose `context` gives them\./,
    );
  });

  // Built here, for the compiler to check, and never loaded.
  test('types a name its own context declares too as its own context does', () => {
    const typed = router({ expects: expects(), context: { inject: { db: PgDb } } });
    typed.query({
      route: 'typed',
      handler: ({ db, user }) => {
        expectTypeOf(db).toEqualTypeOf<PgDb>();
        expectTypeOf(user).toEqualTypeOf<AppUser>();
        return null;
      },
    });
  });

  test('without it, a handler has no name its router does not declare', () => {
    const untyped = router({ context: { inject: { clock: Clock } } });
    untyped.query({
      route: 'untyped',
      handler: (given) => {
        expectTypeOf(given).toHaveProperty('clock');
        expectTypeOf(given).not.toHaveProperty('db');
        return null;
      },
    });
  });

  test('passes what it expects on to a router made with its subrouter()', () => {
    const typed = router({ expects: { db: given<Db>() } });
    typed.subrouter().query({
      route: 'child-typed',
      handler: ({ db }) => {
        expectTypeOf(db).toEqualTypeOf<Db>();
        return null;
      },
    });
  });

  test('is satisfied by a name its own context declares', async () => {
    const t = await tree({
      'lib/router.ts': {
        router: {
          expects: { db: given<Db>() },
          context: { inject: { db: PgDb } },
          providers: [PgDb],
        },
      },
    });
    await expect((await t.load('lib/router.ts')).default).resolves.toBeDefined();
  });
});
