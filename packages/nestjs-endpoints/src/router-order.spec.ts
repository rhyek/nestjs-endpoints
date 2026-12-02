import type { CanActivate, DynamicModule, INestApplicationContext } from '@nestjs/common';
import { GUARDS_METADATA, INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { log } from '../test/fixtures/routing/order/log';
import order from '../test/fixtures/routing/order/router';
import { pathOf, start, tree } from '../test/routing';
import { endpointsUnder } from './endpoint-router';
import { NestjsEndpoints } from './nestjs-endpoints';

/** The names of what a class has under a class metadata key of NestJS, in order. */
const named = (key: string, target: object) =>
  ((Reflect.getMetadata(key, target) as { name: string }[] | undefined) ?? []).map((g) => g.name);

/** Every endpoint under a router, by its path. */
async function endpointsOf(router: Promise<DynamicModule>) {
  return Object.fromEntries(endpointsUnder(await router).map((cls) => [pathOf(cls), cls]));
}

// `order/` is a tree of routers under the root: `outer` and, under it, `inner` and `plain`;
// `inner/kid` under `inner`; `plain` declares no hook, and has `leaf` under it, which does.
describe('a tree of routers the root router of an app finds', () => {
  const root = NestjsEndpoints.forRoot({ router: order });
  let app: INestApplicationContext;
  let closed: Promise<void> | undefined;
  beforeAll(async () => {
    app = await start(root);
  });

  /** Each one above, and what is under it: a router, or one of its own endpoints. */
  const under = [
    ['root', 'outer', 'a router it finds'],
    ['outer', 'inner', 'a subrouter of a subrouter'],
    ['inner', 'kid', 'a subrouter three routers down'],
    ['outer', 'leaf', 'a router under one between them that declares no hook'],
    ['outer', 'outer endpoint', 'its own endpoint, with routers under it'],
    ['inner', 'inner endpoint', 'its own endpoint, with a subrouter under it'],
    ['leaf', 'leaf endpoint', 'its own endpoint, with no router under it'],
  ] as const;

  test.each(under)('%s starts before %s: %s', (above, below) => {
    expect(log).toContain(`${above} init`);
    expect(log.indexOf(`${above} init`)).toBeLessThan(log.indexOf(`${below} init`));
  });

  test('each starts once', () => {
    const starts = log.filter((entry) => entry.endsWith(' init'));
    expect(starts.toSorted()).toEqual([...new Set(starts)].toSorted());
    expect(starts).toHaveLength(8);
  });

  test.each([
    ['outer/list', ['RootGuard', 'OuterGuard']],
    ['outer/inner/view', ['RootGuard', 'OuterGuard', 'InnerGuard']],
    ['outer/inner/kid/list', ['RootGuard', 'OuterGuard', 'InnerGuard', 'KidGuard']],
    ['outer/plain/leaf/list', ['RootGuard', 'OuterGuard']],
  ])(
    'the endpoint %s has the guards of the routers above it, the outermost first',
    async (at, guards) => {
      const endpoints = await endpointsOf(order);
      expect(named(GUARDS_METADATA, endpoints[at]!)).toEqual(guards);
    },
  );

  test("an endpoint with a path parameter has the guard that refuses a name beside it first, before its routers'", async () => {
    const endpoints = await endpointsOf(order);
    expect(named(GUARDS_METADATA, endpoints['outer/inner/kid/:item']!)).toEqual([
      'NamesBesideGuard',
      'RootGuard',
      'OuterGuard',
      'InnerGuard',
      'KidGuard',
    ]);
  });

  test.each([
    ['outer/list', ['OuterInterceptor']],
    ['outer/inner/view', ['OuterInterceptor']],
    ['outer/inner/kid/list', ['OuterInterceptor', 'KidInterceptor']],
  ])('the endpoint %s has their interceptors, the outermost first', async (at, interceptors) => {
    const endpoints = await endpointsOf(order);
    expect(named(INTERCEPTORS_METADATA, endpoints[at]!)).toEqual(interceptors);
  });

  test("an endpoint's own guard stays its handler's, after its routers'", async () => {
    const view = (await endpointsOf(order))['outer/inner/view']!;
    expect(named(GUARDS_METADATA, (view.prototype as { handler: object }).handler)).toEqual([
      'MethodGuard',
    ]);
  });

  test.each(under)('%s stops after %s: %s', async (above, below) => {
    // Closed by the first of these tests to run.
    await (closed ??= app.close());
    expect(log).toContain(`${above} destroy`);
    expect(log.indexOf(`${below} destroy`)).toBeLessThan(log.indexOf(`${above} destroy`));
  });
});

describe('subrouters, each loaded by an app as itself', () => {
  const guard = (name: string) => {
    class Guard implements CanActivate {
      canActivate() {
        return true;
      }
    }
    Object.defineProperty(Guard, 'name', { value: name });
    return Guard;
  };

  /** Notes `name` as it starts and stops, in `calls`. */
  const noting = (calls: string[], name: string) => ({
    lifecycle: {
      onModuleInit: () => void calls.push(`${name} init`),
      onModuleDestroy: () => void calls.push(`${name} destroy`),
    },
  });

  test('a router with no hook between two that have one leaves them in order', async () => {
    const calls: string[] = [];
    const t = await tree({
      'router.ts': { router: noting(calls, 'top') },
      'middle/router.ts': { subrouter: {} },
      'middle/bottom/router.ts': { subrouter: noting(calls, 'bottom') },
    });
    const top = (await t.load('router.ts')).default;
    const middle = (await t.load('middle/router.ts')).default;
    const bottom = (await t.load('middle/bottom/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot(), bottom, middle, top);
    await app.close();
    expect(calls).toEqual(['top init', 'bottom init', 'bottom destroy', 'top destroy']);
  });

  test('two subrouters without their parent: the parent starts once, before both, and stops after', async () => {
    const calls: string[] = [];
    const t = await tree({
      'router.ts': { router: noting(calls, 'parent') },
      'one/router.ts': { subrouter: noting(calls, 'one') },
      'other/router.ts': { subrouter: noting(calls, 'other') },
    });
    const one = (await t.load('one/router.ts')).default;
    const other = (await t.load('other/router.ts')).default;
    const app = await start(NestjsEndpoints.forRoot(), one, other);
    await app.close();
    expect(calls.filter((call) => call.startsWith('parent'))).toEqual([
      'parent init',
      'parent destroy',
    ]);
    expect(calls[0]).toBe('parent init');
    expect(calls.at(-1)).toBe('parent destroy');
    expect(calls.toSorted()).toEqual(
      ['one', 'other', 'parent'].flatMap((name) => [`${name} destroy`, `${name} init`]),
    );
  });

  test('a router starts after its providers, and stops before them', async () => {
    const calls: string[] = [];
    class Connection {
      onModuleInit() {
        calls.push('provider init');
      }

      onModuleDestroy() {
        calls.push('provider destroy');
      }
    }
    const t = await tree({
      'router.ts': {
        router: {
          providers: [Connection],
          context: {
            inject: { connection: Connection },
          },
          ...noting(calls, 'router'),
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    await app.close();
    expect(calls).toEqual(['provider init', 'router init', 'router destroy', 'provider destroy']);
  });

  test('a router starts before its own endpoint, and stops after it', async () => {
    const calls: string[] = [];
    const t = await tree({
      'router.ts': { router: noting(calls, 'router') },
      'listed.endpoint.ts': { query: { ...noting(calls, 'endpoint'), handler: () => null } },
    });
    const app = await start((await t.load('router.ts')).default);
    await app.close();
    expect(calls).toEqual(['router init', 'endpoint init', 'endpoint destroy', 'router destroy']);
  });

  test('a subrouter gives its endpoints the guards of its lineage itself, once, whether or not its parents register', async () => {
    const [Top, Middle, Bottom] = [guard('Top'), guard('Middle'), guard('Bottom')];
    const t = await tree({
      'router.ts': { router: { guards: [Top] } },
      'top.endpoint.ts': { query: { handler: () => null } },
      'middle/router.ts': { subrouter: { guards: [Middle] } },
      'middle/bottom/router.ts': { subrouter: { guards: [Bottom] } },
      'middle/bottom/bottom.endpoint.ts': { query: { handler: () => null } },
    });
    const top = (await t.load('router.ts')).default;
    const middle = (await t.load('middle/router.ts')).default;
    const bottom = (await t.load('middle/bottom/router.ts')).default;
    // By itself first: no router above it has registered.
    await bottom;
    const OfBottom = await t.endpoint('middle/bottom/bottom.endpoint.ts');
    expect(named(GUARDS_METADATA, OfBottom)).toEqual(['Top', 'Middle', 'Bottom']);
    await middle;
    await top;
    expect(named(GUARDS_METADATA, OfBottom)).toEqual(['Top', 'Middle', 'Bottom']);
    expect(named(GUARDS_METADATA, await t.endpoint('top.endpoint.ts'))).toEqual(['Top']);
  });
});
