import { execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  type CallHandler,
  type CanActivate,
  Inject,
  Injectable,
  Logger,
  Module,
  type NestInterceptor,
  ParseIntPipe,
  Query,
  Req,
  Scope,
  UseGuards,
} from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { APP_GUARD } from '@nestjs/core';
import { z } from 'zod';
import { Access } from '../test/fixtures/routing/rules/access';
import { pathOf, pathsOf, start, type Tree, tree, type TreeFile } from '../test/routing';
import { tagDescriptions } from './codegen/hash';
import { descriptorOf } from './descriptors';
import { router } from './endpoint-router';
import * as publicExports from './index';
import { decorated } from './injections';
import { NestjsEndpoints } from './nestjs-endpoints';
import { shown } from './routing-files';

const execFileAsync = promisify(execFile);

/** A file of a tree as the errors name it: from the working directory. */
const named = (t: Tree, rel: string) => shown(t.path(rel));

describe('what a router gives the endpoints built with its `query()`', () => {
  test("a key a subrouter takes from the request replaces its parent's provider, which no one asks for then", async () => {
    const { default: child } =
      await import('../test/fixtures/routing/rules/from-request/child/router');
    const app = await start(child);
    const { default: View } =
      await import('../test/fixtures/routing/rules/from-request/child/view.endpoint');
    expect(app.get(View, { strict: false })).not.toHaveProperty('tenant');
    await app.close();
  });

  test('fails an endpoint whose URL lacks a parameter of a router two levels up', async () => {
    const t = await tree({
      'router.ts': {
        router: { baseRoute: 'clinics', context: { path: z.object({ clinicId: z.string() }) } },
      },
      'visits/router.ts': { subrouter: { baseRoute: 'clinics/visits' } },
      'visits/notes/router.ts': { subrouter: { baseRoute: 'clinics/visits/notes' } },
      'visits/notes/list.endpoint.ts': { query: { route: 'list', handler: () => null } },
    });
    const bottom = (await t.load('visits/notes/router.ts')).default;
    await expect(bottom).rejects.toThrow(
      /the `path` of its router includes the path parameter `clinicId`, but its URL, \/clinics\/visits\/notes\/list, has no `:clinicId`\. Put the endpoint under a `\$clinicId` folder/,
    );
  });

  test('leaves the path of an endpoint as it is when the router has none: a transform too', async () => {
    const t = await tree({
      'router.ts': { router: { context: { inject: { access: Access } } } },
      'view.endpoint.ts': {
        query: {
          route: ':id/view',
          path: z.object({ id: z.string() }).transform(({ id }) => ({ id: Number(id) })),
          handler: ({ path }: Record<string, any>) => path.id,
        },
      },
    });
    const View = await t.endpoint('view.endpoint.ts');
    await expect(new View().invoke({ path: { id: '4' } })).resolves.toBe(4);
  });

  test("is given by the app's root router to the endpoints built with its own `query()`", async () => {
    const { default: root } = await import('../test/fixtures/routing/rules/root-gives/router');
    const app = await start(NestjsEndpoints.forRoot({ router: root }));
    const { default: Granted } =
      await import('../test/fixtures/routing/rules/root-gives/granted.endpoint');
    await expect(
      app.get(Granted, { strict: false }).invoke({ path: { tenant: 't1' } }),
    ).resolves.toEqual(['t1', true]);
    await app.close();
  });
});

describe('the errors of a router name the call that made it', () => {
  const parent = router();
  const made = {
    'router()': (options: object) => router(options as never),
    'subrouter()': (options: object) => parent.subrouter(options as never),
  };
  const calls = Object.entries(made);
  const here = String.raw`router-rules\.spec\.ts`;

  test.each(calls)('%s: a key in both inject and injectOnRequest', (call, make) => {
    expect(() =>
      make({ context: { inject: { user: Access }, injectOnRequest: { user: decorated(Req()) } } }),
    ).toThrow(
      new RegExp(
        `${call.replace(/[.()]/g, String.raw`\$&`)} in .*${here}: \`user\` is in both \`context\\.inject\` and \`context\\.injectOnRequest\`\\.`,
      ),
    );
  });

  test.each(calls)('%s: a namespace that is not a name', (call, make) => {
    expect(() => make({ namespace: 'a/b' })).toThrow(
      new RegExp(
        `${call.replace(/[.()]/g, String.raw`\$&`)} in .*${here}: \`namespace\`, "a/b", is not a name`,
      ),
    );
  });

  test.each(calls)('%s: a description with no namespace', (call, make) => {
    expect(() => make({ description: 'About' })).toThrow(
      `${call} in ${shown(import.meta.filename)}: \`description\` documents a namespace`,
    );
  });

  test.each(calls)('%s: a member named twice', (call, make) => {
    expect(() => make({ methods: { configure() {} } })).toThrow(
      `${call} in ${shown(import.meta.filename)}: \`methods\` declares \`configure\`, a name the router has`,
    );
  });

  test('middleware options anywhere but last', () => {
    const fn = (_req: unknown, _res: unknown, next: () => void) => next();
    expect(() => router({ middleware: [{ exclude: ['a'] }, fn] as never })).toThrow(
      "a router's `middleware` takes its options object last.",
    );
    expect(() => router({ middleware: [fn, { exclude: ['a'] }] })).not.toThrow();
  });
});

describe("a router's providers and imports, for the routers under it", () => {
  class Db {
    readonly name = 'db';
  }
  @Module({ providers: [Db], exports: [Db] })
  class DbModule {}
  class Repo {
    constructor(readonly db: Db) {}
  }
  Inject(Db)(Repo, undefined, 0);

  test('a provider of a router with subrouters is made from a module that router imports', async () => {
    const t = await tree({
      'router.ts': { router: { imports: [DbModule], providers: [Repo] } },
      'child/router.ts': { subrouter: { context: { inject: { repo: Repo } } } },
      'child/uses.endpoint.ts': {
        query: {
          handler() {
            return this.repo.db.name;
          },
        },
      },
    });
    const parent = (await t.load('router.ts')).default;
    const child = (await t.load('child/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot(), parent, child);
    const Uses = await t.endpoint('child/uses.endpoint.ts');
    await expect(app.get(Uses, { strict: false }).invoke()).resolves.toBe('db');
    await app.close();
  });

  test('a provider of a router with a hook, and no router under it, is made from a module it imports', async () => {
    const seen: string[] = [];
    const t = await tree({
      'router.ts': {
        router: {
          imports: [DbModule],
          providers: [Repo],
          inject: { repo: Repo },
          lifecycle: {
            onModuleInit() {
              seen.push(this.repo.db.name);
            },
          },
        },
      },
    });
    await (await start((await t.load('router.ts')).default)).close();
    expect(seen).toEqual(['db']);
  });

  test('two subrouters an app loads without their parent share one instance of each of its providers', async () => {
    let made = 0;
    class Counted {
      readonly id = ++made;
    }
    const of: TreeFile = {
      query: {
        handler() {
          return this.counted.id;
        },
      },
    };
    const t = await tree({
      'router.ts': { router: { providers: [Counted] } },
      'one/router.ts': { subrouter: { context: { inject: { counted: Counted } } } },
      'one/of.endpoint.ts': of,
      'two/router.ts': { subrouter: { context: { inject: { counted: Counted } } } },
      'two/of.endpoint.ts': of,
    });
    const app = await start(
      (await t.load('one/router.ts')).default,
      (await t.load('two/router.ts')).default,
    );
    const endpoints = [
      await t.endpoint('one/of.endpoint.ts'),
      await t.endpoint('two/of.endpoint.ts'),
    ];
    const ids = await Promise.all(
      endpoints.map((endpoint) => app.get(endpoint, { strict: false }).invoke()),
    );
    expect(ids).toEqual([1, 1]);
    expect(made).toBe(1);
    await app.close();
  });

  test("a parent's provider with hooks of its own runs them once in an app that has only a subrouter", async () => {
    const calls: string[] = [];
    class Pool {
      onModuleInit() {
        calls.push('pool init');
      }

      onModuleDestroy() {
        calls.push('pool destroy');
      }
    }
    const t = await tree({
      'router.ts': { router: { providers: [Pool] } },
      'child/router.ts': { subrouter: {} },
    });
    await (await start((await t.load('child/router.ts')).default)).close();
    expect(calls).toEqual(['pool init', 'pool destroy']);
  });
});

describe("a router's async interceptors, and the pipes of what its context takes from a request", () => {
  const withPage = (pipe: unknown, interceptors: unknown[]) => ({
    'router.ts': {
      router: {
        context: { injectOnRequest: { page: decorated(Query('page', pipe as never)) } },
        interceptors,
      },
    },
    'list.endpoint.ts': { query: { handler: () => null } },
  });
  const around = async ({ next }: { next: () => Promise<unknown> }) => {
    await next();
  };

  test('refuse a pipe given as a class as the router loads, naming its key and the fix', async () => {
    const t = await tree(withPage(ParseIntPipe, [around]));
    await expect((await t.load('router.ts')).default).rejects.toThrow(
      `${named(t, 'router.ts')}: \`context.injectOnRequest.page\` has a pipe given as a class, ` +
        'ParseIntPipe',
    );
    await expect((await t.load('router.ts')).default).rejects.toThrow(
      'Pass an instance: `new ParseIntPipe()`.',
    );
  });

  test('refuse one a router above it was given, in the subrouter that has the async interceptor', async () => {
    const t = await tree({
      'router.ts': {
        router: { context: { injectOnRequest: { page: decorated(Query('page', ParseIntPipe)) } } },
      },
      'under/router.ts': { subrouter: { interceptors: [around] } },
      'under/list.endpoint.ts': { query: { handler: () => null } },
    });
    await expect((await t.load('under/router.ts')).default).rejects.toThrow(
      `${named(t, 'under/router.ts')}: \`context.injectOnRequest.page\` has a pipe given as a class`,
    );
  });

  test('take a pipe given as an instance, and one given as a class where the router has none', async () => {
    const instance = await tree(withPage(new ParseIntPipe(), [around]));
    await expect((await instance.load('router.ts')).default).resolves.toBeDefined();
    const none = await tree(withPage(ParseIntPipe, []));
    await expect((await none.load('router.ts')).default).resolves.toBeDefined();
  });
});

describe("a router's guards and interceptors, given as instances", () => {
  test('are applied as they are, in the order of the lineage', async () => {
    const guard = (name: string): CanActivate & { name: string } => ({
      name,
      canActivate: () => true,
    });
    const interceptor = (name: string): NestInterceptor & { name: string } => ({
      name,
      intercept: (_context: unknown, next: CallHandler) => next.handle(),
    });
    const [outer, inner] = [guard('outer'), guard('inner')];
    const [around, within] = [interceptor('around'), interceptor('within')];
    const t = await tree({
      'router.ts': { router: { guards: [outer], interceptors: [around] } },
      'child/router.ts': { subrouter: { guards: [inner], interceptors: [within] } },
      'child/guarded.endpoint.ts': { query: { handler: () => null } },
    });
    const child = (await t.load('child/router.ts')).default;
    await child;
    const Guarded = await t.endpoint('child/guarded.endpoint.ts');
    expect(Reflect.getMetadata(GUARDS_METADATA, Guarded)).toEqual([outer, inner]);
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, Guarded)).toEqual([around, within]);
  });
});

describe("a router's namespace", () => {
  test('takes a base path without the slashes around it', async () => {
    const t = await tree({
      'router.ts': { router: { baseRoute: '/shop/', namespace: true } },
      'list.endpoint.ts': { query: { route: 'list', handler: () => null } },
    });
    const shop = (await t.load('router.ts')).default;
    await shop;
    const List = await t.endpoint('list.endpoint.ts');
    expect(descriptorOf(List)?.namespaceChain).toEqual(['shop']);
    expect(pathOf(List)).toBe('shop/list');
  });

  test("fails a subrouter loaded alone whose parent's `namespace: true` has no name, naming the parent", async () => {
    // A subrouter made in this file, which is no router file, with no base path: no name to take.
    const parent = router().subrouter({ namespace: true });
    const child = parent.subrouter();
    await expect(child).rejects.toThrow(
      /router-rules\.spec\.ts: `namespace: true` has no name to take/,
    );
  });

  test('has the description of the last router that describes it', async () => {
    const name = `described${Math.random().toString(36).slice(2)}`;
    const describedAs = () => tagDescriptions().get(`${name}/inner`);
    const t = await tree({
      'router.ts': { router: { baseRoute: name, namespace: name } },
      'first/router.ts': { subrouter: { namespace: 'inner', description: 'The first' } },
      'second/router.ts': { subrouter: { namespace: 'inner', description: 'The second' } },
    });
    const first = (await t.load('first/router.ts')).default;
    await first;
    expect(describedAs()).toBe('The first');
    const second = (await t.load('second/router.ts')).default;
    await second;
    expect(describedAs()).toBe('The second');
  });
});

describe('a lifecycle hook, and what NestJS makes for each request', () => {
  @Injectable({ scope: Scope.REQUEST })
  class PerRequest {}
  @Injectable({ scope: Scope.TRANSIENT })
  class Each {}

  /** A router with `options`, whose one endpoint declares a hook. */
  const hookedEndpoint = async (options: object = {}) => {
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest, Each], ...options } },
      'hooked.endpoint.ts': {
        query: {
          lifecycle: {
            onModuleInit() {},
          },
          handler: () => null,
        },
      },
    });
    // Off its module: an async function that returns a router would load it.
    return { router: (await t.load('router.ts')).default };
  };
  const failure = /declares onModuleInit, but NestJS makes it for each request/;

  test('fails an app whose guard for every endpoint is made for each request', async () => {
    @Injectable({ scope: Scope.REQUEST })
    class EveryRequestGuard implements CanActivate {
      canActivate() {
        return true;
      }
    }
    const hooked = await hookedEndpoint({
      providers: [{ provide: APP_GUARD, useClass: EveryRequestGuard }],
    });
    await expect(start(hooked.router)).rejects.toThrow(failure);
  });

  test("starts where an interceptor of the endpoint's router depends on a request-scoped provider", async () => {
    class PerRequestInterceptor implements NestInterceptor {
      constructor(readonly perRequest: PerRequest) {}

      intercept(_context: unknown, next: CallHandler) {
        return next.handle();
      }
    }
    Inject(PerRequest)(PerRequestInterceptor, undefined, 0);
    const hooked = await hookedEndpoint({ interceptors: [PerRequestInterceptor] });
    await expect(start(hooked.router).then((app) => app.close())).resolves.toBeUndefined();
  });

  test("fails where a guard of the endpoint's own does", async () => {
    class PerRequestGuard implements CanActivate {
      constructor(readonly perRequest: PerRequest) {}

      canActivate() {
        return true;
      }
    }
    Inject(PerRequest)(PerRequestGuard, undefined, 0);
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest] } },
      'hooked.endpoint.ts': {
        query: {
          decorators: [UseGuards(PerRequestGuard)],
          lifecycle: {
            onModuleInit() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(failure);
  });

  test('fails an endpoint made for each request by what its router injects', async () => {
    const t = await tree({
      'router.ts': {
        router: { providers: [PerRequest], context: { inject: { perRequest: PerRequest } } },
      },
      'hooked.endpoint.ts': {
        query: {
          lifecycle: {
            onModuleInit() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(
      /the endpoint of .* declares onModuleInit/,
    );
  });

  test('fails an endpoint in a module of its own, in an app whose only router is its root', async () => {
    const t = await tree({
      'app/router.ts': { router: {} },
      // A router no app has: its endpoint is in a module of its own.
      'other/router.ts': { router: {} },
      'other/hooked.endpoint.ts': {
        query: {
          inject: { perRequest: PerRequest },
          lifecycle: {
            onModuleInit() {},
          },
          handler: () => null,
        },
      },
    });
    const Hooked = await t.endpoint('other/hooked.endpoint.ts');
    @Module({ controllers: [Hooked], providers: [PerRequest] })
    class OwnModule {}
    await expect(start((await t.load('app/router.ts')).default, OwnModule)).rejects.toThrow(
      failure,
    );
  });

  test('names every hook the endpoint declares', async () => {
    const t = await tree({
      'router.ts': { router: { providers: [PerRequest] } },
      'hooked.endpoint.ts': {
        query: {
          inject: { perRequest: PerRequest },
          lifecycle: {
            onModuleInit() {},
            onApplicationBootstrap() {},
            onModuleDestroy() {},
          },
          handler: () => null,
        },
      },
    });
    await expect(start((await t.load('router.ts')).default)).rejects.toThrow(
      'declares onModuleInit, onApplicationBootstrap, and onModuleDestroy, but NestJS makes it',
    );
  });

  test('starts an endpoint and a router that inject a transient provider, and calls their hooks', async () => {
    const calls: string[] = [];
    const t = await tree({
      'router.ts': {
        router: {
          providers: [Each],
          // Into itself, and into its endpoints.
          inject: { each: Each },
          context: { inject: { each: Each } },
          lifecycle: {
            onModuleInit() {
              calls.push(`router ${this.each instanceof Each}`);
            },
          },
        },
      },
      'hooked.endpoint.ts': {
        query: {
          lifecycle: {
            onModuleInit() {
              calls.push(`endpoint ${this.each instanceof Each}`);
            },
          },
          handler: () => null,
        },
      },
    });
    await (await start((await t.load('router.ts')).default)).close();
    expect(calls).toEqual(['router true', 'endpoint true']);
  });

  test('starts a router with a hook whose guard is made for each request, when its endpoints declare none', async () => {
    class PerRequestGuard implements CanActivate {
      constructor(readonly perRequest: PerRequest) {}

      canActivate() {
        return true;
      }
    }
    Inject(PerRequest)(PerRequestGuard, undefined, 0);
    const calls: string[] = [];
    const t = await tree({
      'router.ts': {
        router: {
          providers: [PerRequest],
          guards: [PerRequestGuard],
          lifecycle: {
            onModuleInit: () => void calls.push('router'),
          },
        },
      },
      'plain.endpoint.ts': { query: { handler: () => null } },
    });
    await (await start((await t.load('router.ts')).default)).close();
    expect(calls).toEqual(['router']);
  });
});

describe("a router's lifecycle hooks, in an app", () => {
  test('a router under another starts once the one above it has finished starting', async () => {
    const calls: string[] = [];
    const t = await tree({
      'router.ts': {
        router: {
          lifecycle: {
            async onModuleInit() {
              calls.push('parent starts');
              await new Promise((resolve) => setTimeout(resolve, 20));
              calls.push('parent started');
            },
          },
        },
      },
      'child/router.ts': {
        subrouter: {
          lifecycle: {
            onModuleInit: () => void calls.push('child starts'),
          },
        },
      },
      'child/listed.endpoint.ts': {
        query: {
          lifecycle: {
            onModuleInit: () => void calls.push('endpoint starts'),
          },
          handler: () => null,
        },
      },
    });
    await (await start((await t.load('child/router.ts')).default)).close();
    expect(calls).toEqual(['parent starts', 'parent started', 'child starts', 'endpoint starts']);
  });

  test('are given the signal the app shuts down on', async () => {
    const signals: unknown[] = [];
    const t = await tree({
      'router.ts': {
        router: {
          lifecycle: {
            beforeApplicationShutdown: (signal: unknown) => void signals.push(signal),
            onApplicationShutdown: (signal: unknown) => void signals.push(signal),
          },
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    // NestJS passes on the signal it shuts down on; its types have `close()` take none.
    await (app as unknown as { close(signal: string): Promise<void> }).close('SIGTERM');
    expect(signals).toEqual(['SIGTERM', 'SIGTERM']);
  });

  test('have what the router injects into itself by a token, through decorated()', async () => {
    const { default: token, seen } = await import('../test/fixtures/routing/rules/token/router');
    await (await start(token)).close();
    expect(seen).toEqual(['eu']);
  });

  test('give the function that makes its properties no `this`, and its getters the instance', async () => {
    const { default: properties, seen } =
      await import('../test/fixtures/routing/rules/properties/router');
    await (await start(properties)).close();
    expect(seen).toEqual([undefined, 'router 1', 'router 4']);
  });

  test('fail the app as it starts when its properties are not an object, or name a member twice', async () => {
    const madeWith = async (properties: () => unknown) => {
      const t = await tree({ 'router.ts': { router: { properties } } });
      // Off its module: an async function that returns a router would load it.
      return { router: (await t.load('router.ts')).default };
    };
    await expect(start((await madeWith(() => null)).router)).rejects.toThrow(
      /router\(\) in .*: `properties` must return an object\./,
    );
    await expect(start((await madeWith(() => ({ configure: 1 }))).router)).rejects.toThrow(
      '`properties` declares `configure`, a name the router has',
    );
    await expect(start((await madeWith(() => ({ onModuleInit: 1 }))).router)).rejects.toThrow(
      '`properties` declares `onModuleInit`, a lifecycle hook',
    );
  });
});

describe('routers made with subrouter(), in an app without the routers above them', () => {
  test('two of one parent start with no root: neither is a router of the app in its own right', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'one/router.ts': { subrouter: {} },
      'two/router.ts': { subrouter: {} },
    });
    const app = await start(
      (await t.load('one/router.ts')).default,
      (await t.load('two/router.ts')).default,
    );
    await app.close();
    // Where two routers made with router() ask for one.
    const two = await tree({ 'one/router.ts': { router: {} }, 'two/router.ts': { router: {} } });
    await expect(
      start((await two.load('one/router.ts')).default, (await two.load('two/router.ts')).default),
    ).rejects.toThrow('this app has 2 routers made with router() and no root');
  });
});

describe("a file in a router's folder belongs to that router", () => {
  // The package's, from a tree's folder in `test/.trees`, with Node's resolution: the imports it
  // suggests end in `.js`.
  const tsconfig = JSON.stringify({
    extends: '../../../tsconfig.json',
    compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext' },
  });

  test('an endpoint built with the router of a folder above fails, with the import of its own', async () => {
    const t = await tree({
      'tsconfig.json': tsconfig,
      'teams/router.ts': { router: {} },
      'teams/$teamId/router.ts': { subrouter: {} },
      'teams/$teamId/invite.endpoint.ts': {
        mutation: { handler: () => null },
        of: 'teams/router.ts',
      },
    });
    const teams = (await t.load('teams/router.ts')).default;
    await expect(teams).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${named(t, 'teams/$teamId/invite.endpoint.ts')} is in the folder of ` +
        `${named(t, 'teams/$teamId/router.ts')} but is built with ${named(t, 'teams/router.ts')}. ` +
        'Build it with the router of its folder:\n\n' +
        "  import router from './router.js';\n\n" +
        '  export default router.mutation({ ... });',
    );
  });

  test('a router made with router() fails: it is a subrouter of that router', async () => {
    const t = await tree({
      'tsconfig.json': tsconfig,
      'teams/router.ts': { router: {} },
      'teams/$teamId/router.ts': { router: {} },
    });
    const teams = (await t.load('teams/router.ts')).default;
    await expect(teams).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${named(t, 'teams/$teamId/router.ts')} is made with router() but is in ` +
        `the folder of ${named(t, 'teams/router.ts')}. A router inside another router's folder ` +
        'is its subrouter:\n\n' +
        "  import router from '../router.js';\n\n" +
        '  export default router.subrouter({ ... });\n\n' +
        "A router a module imports goes outside the folders of the app's routers.",
    );
  });

  test('a subrouter of another router fails, with the import of the router of its folder', async () => {
    const t = await tree({
      'tsconfig.json': tsconfig,
      'a/router.ts': { router: {} },
      'b/router.ts': { router: {} },
      'b/x/router.ts': { subrouter: {}, of: 'a/router.ts' },
    });
    const b = (await t.load('b/router.ts')).default;
    await expect(b).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${named(t, 'b/x/router.ts')} is a subrouter of ` +
        `${named(t, 'a/router.ts')} but is in the folder of ${named(t, 'b/router.ts')}. Make it ` +
        'with the subrouter() of the router of its folder:\n\n' +
        "  import router from '../router.js';\n\n" +
        '  export default router.subrouter({ ... });',
    );
  });

  test('a router file that exports its router by name fails', async () => {
    const t = await tree({
      'tsconfig.json': tsconfig,
      'router.ts': { router: {} },
      'kept/router.ts': "import { router } from '$lib';\n\nexport const kept = router();\n",
    });
    const root = (await t.load('router.ts')).default;
    await expect(root).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${named(t, 'kept/router.ts')} exports a router by name, in the folder ` +
        `of ${named(t, 'router.ts')}. A router file default-exports its router, a subrouter of ` +
        'the router of the folder above:\n\n' +
        "  import router from '../router.js';\n\n" +
        '  export default router.subrouter({ ... });',
    );
  });

  test("an endpoint built with another router its folder's router file makes fails", async () => {
    const t = await tree({
      'tsconfig.json': tsconfig,
      // A second router beside the default one, which would give the endpoint its guard.
      'router.ts':
        "import { router } from '$lib';\n\nconst root = router();\n\n" +
        'class Deny {\n  canActivate() {\n    return false;\n  }\n}\n\n' +
        'export const admin = root.subrouter({ guards: [Deny] });\n\nexport default root;\n',
      'secret.endpoint.ts':
        "import { admin } from './router.ts';\n\n" +
        "export default admin.query({ handler: () => 'secret' });\n",
    });
    const root = (await t.load('router.ts')).default;
    await expect(root).rejects.toHaveProperty(
      'message',
      `nestjs-endpoints: ${named(t, 'secret.endpoint.ts')} is in the folder of ` +
        `${named(t, 'router.ts')} but is built with another router that file makes. Build it ` +
        'with the router of its folder, the one that file default-exports:\n\n' +
        "  import router from './router.js';\n\n" +
        '  export default router.query({ ... });',
    );
  });

  test("an endpoint built with its router is that router's however many times its router file is evaluated", async () => {
    // On Node, where a URL's query loads a file again under the same file name, with the package
    // as it was: the built package, as an app runs it.
    const lib = pathToFileURL(path.resolve(import.meta.dirname, '../dist/index.js')).href;
    const t = await tree({
      'router.mjs': `import { router } from '${lib}';\n\nexport default router();\n`,
      'ping.endpoint.mjs':
        "import router from './router.mjs';\n\nexport default router.query({ handler: () => 'pong' });\n",
      'main.mjs':
        "const { default: ping } = await import('./ping.endpoint.mjs');\n" +
        // The router file evaluated again, as a module runner does after a change: the endpoint
        // file holds the router of its first evaluation, which is the same router of that file.
        "const { default: again } = await import('./router.mjs?again');\n" +
        'const module = await again;\n' +
        'console.log(module.controllers.includes(ping));\n',
    });
    const { stdout, stderr } = await execFileAsync(process.execPath, [t.path('main.mjs')]).catch(
      (error: unknown) => error as { stdout: string; stderr: string },
    );
    expect({ stdout, error: /nestjs-endpoints: .*/.exec(stderr)?.[0] }).toEqual({
      stdout: 'true\n',
      error: undefined,
    });
  });

  test('an endpoint file that default-exports no endpoint is warned of, and serves nothing', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const t = await tree({
      'router.ts': { router: {} },
      'foo.endpoint.ts': 'export default { foo: 1 };\n',
    });
    const module = await (await t.load('router.ts')).default;
    expect(pathsOf(module)).toEqual([]);
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      `${named(t, 'foo.endpoint.ts')} default-exports no endpoint, so it serves nothing.`,
    ]);
  });

  test('an import cycle through a router file fails, naming the file and the router that found it', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'admin/router.ts':
        "import root from '../router.ts';\nimport { AdminGuard } from './admin.guard.ts';\n\n" +
        'export default root.subrouter({ guards: [AdminGuard] });\n',
      'admin/admin.guard.ts':
        "import { UsersService } from './users.service.ts';\n\n" +
        'export class AdminGuard {\n  canActivate() {\n    return UsersService !== undefined;\n  }\n}\n',
      'admin/users.service.ts':
        "import list from './list.endpoint.ts';\n\n" +
        'export class UsersService {\n  readonly list = list;\n}\n',
      // Imports the router file that imports it, through the guard and the service.
      'admin/list.endpoint.ts':
        "import router from './router.ts';\n\nexport default router.query({ handler: () => [] });\n",
    });
    const root = (await t.load('router.ts')).default;
    const error = await root.catch((error: unknown) => error);
    // Vitest's module runner, as CommonJS, gives the endpoint `undefined` for the router whose
    // module is still being evaluated, where Node's ES modules throw a ReferenceError.
    expect(error).toMatchObject({
      message: threwAsImported(
        t,
        'admin/router.ts',
        "Cannot read properties of undefined (reading 'query')",
      ),
      cause: expect.objectContaining({
        message: "Cannot read properties of undefined (reading 'query')",
      }),
    });
    expect((error as Error).cause).toBeInstanceOf(TypeError);
  });

  test("a router file that imports its parent by a name the parent's file doesn't export fails, with how a router is exported and imported", async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'admin/router.ts':
        "import { router } from '../router.ts';\n\nexport default router.subrouter({});\n",
    });
    const root = (await t.load('router.ts')).default;
    await expect(root).rejects.toHaveProperty(
      'message',
      threwAsImported(
        t,
        'admin/router.ts',
        "Cannot read properties of undefined (reading 'subrouter')",
      ),
    );
  });

  test("an endpoint file that imports its router by a name the router's file doesn't export fails, with how a router is exported and imported", async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'list.endpoint.ts':
        "import { router } from './router.ts';\n\nexport default router.query({ handler: () => [] });\n",
    });
    const root = (await t.load('router.ts')).default;
    await expect(root).rejects.toHaveProperty(
      'message',
      threwAsImported(
        t,
        'list.endpoint.ts',
        "Cannot read properties of undefined (reading 'query')",
      ),
    );
  });

  test('a binding read before its module is evaluated, as Node throws it in an import cycle, fails with the same message', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'list.endpoint.ts':
        'throw new ReferenceError("Cannot access \'router\' before initialization");\n',
    });
    const root = (await t.load('router.ts')).default;
    await expect(root).rejects.toMatchObject({
      message: threwAsImported(
        t,
        'list.endpoint.ts',
        "Cannot access 'router' before initialization",
      ),
      cause: expect.any(ReferenceError),
    });
  });

  test("an endpoint file's own error of that form, which read no router, is its own", async () => {
    const t = await tree({
      'router.ts': { router: {} },
      // It imports its router, as every endpoint file does, and reads `query` off another value.
      'list.endpoint.ts':
        "import router from './router.ts';\n\nconst settings = { options: undefined as any };\n" +
        'const limit = settings.options.query;\n\n' +
        'export default router.query({ handler: () => limit });\n',
    });
    const root = (await t.load('router.ts')).default;
    const error = await root.catch((error: unknown) => error);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toHaveProperty(
      'message',
      "Cannot read properties of undefined (reading 'query')",
    );
  });
});

/**
 * What a file a router found is told when it throws, as it is imported, what reading a router
 * that is not there yet throws: its own error, then what holds if it read a router.
 */
function threwAsImported(t: Tree, rel: string, thrown: string): string {
  return (
    `nestjs-endpoints: ${named(t, rel)}, found by ${named(t, 'router.ts')}, threw as it was ` +
    `imported: ${thrown}. If what it read is a router: a router file imports nothing that ` +
    'imports its own endpoints or subrouters (an import cycle), and a router file ' +
    'default-exports its router, which the files built with it import as their default.'
  );
}

describe('what the package exports', () => {
  test('has the router under its name, and none of the names it had', () => {
    expect(typeof publicExports.router).toBe('function');
    expect(typeof publicExports.given).toBe('function');
    expect(publicExports).not.toHaveProperty('EndpointRouter');
    expect(publicExports).not.toHaveProperty('EndpointRouterModule');
    expect(publicExports).not.toHaveProperty('EndpointsRouterModule');
    expect(publicExports).not.toHaveProperty('endpoint');
  });
});
