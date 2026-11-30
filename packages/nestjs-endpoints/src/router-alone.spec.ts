import { Inject, type Type } from '@nestjs/common';
import { APP_GUARD, ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import { Access } from '../test/fixtures/routing/context/access';
import { pathOf, start, tree } from '../test/routing';
import { descriptorOf } from './descriptors';
import { decorated } from './injections';
import { shown } from './routing-files';

const describedAs = (cls: Type) => descriptorOf(cls)!;

describe('a subrouter an app loads by itself', () => {
  test('is where its parents place it: their base paths and namespaces above its own', async () => {
    const t = await tree({
      'router.ts': { router: { baseRoute: 'api', namespace: 'api' } },
      'clinics/router.ts': { subrouter: { namespace: 'clinics' } },
      'clinics/visits/router.ts': { subrouter: { namespace: 'visits' } },
      'clinics/visits/list.endpoint.ts': { query: { route: 'list', handler: () => null } },
    });
    await (
      await t.load('clinics/visits/router.ts')
    ).default;
    const List = await t.endpoint('clinics/visits/list.endpoint.ts');
    expect(pathOf(List)).toBe('api/clinics/visits/list');
    expect(describedAs(List).namespaceChain).toEqual(['api', 'clinics', 'visits']);
  });

  test('made by the root router of an app, has what the root gives', async () => {
    const t = await tree({
      'router.ts': {
        router: {
          baseRoute: 'api',
          providers: [Access],
          context: {
            inject: { access: Access },
          },
        },
      },
      'granted/router.ts': { subrouter: { baseRoute: 'api' } },
      'granted/granted.endpoint.ts': {
        query: {
          route: 'granted',
          handler(this: { access: Access }) {
            return this.access.granted;
          },
        },
      },
    });
    const app = await start((await t.load('granted/router.ts')).default);
    const Granted = await t.endpoint('granted/granted.endpoint.ts');
    expect(pathOf(Granted)).toBe('api/granted');
    await expect(app.get(Granted, { strict: false }).invoke()).resolves.toBe(true);
    await app.close();
  });

  test('leaves its parent where an app then places it, when that is where it took it to be', async () => {
    const t = await tree({
      'router.ts': { router: { baseRoute: 'same', namespace: 'same' } },
      'kid/router.ts': { subrouter: {} },
    });
    await (
      await t.load('kid/router.ts')
    ).default;
    await expect((await t.load('router.ts')).default).resolves.toMatchObject({ controllers: [] });
  });

  test('fails an app that places its parent in another namespace, telling both', async () => {
    const { default: sub } =
      await import('../test/fixtures/routing/moved-namespace/tree/top/sub/router');
    await sub;
    const { default: top } =
      await import('../test/fixtures/routing/moved-namespace/tree/top/router');
    const app = await tree({
      'router.ts': { router: { namespace: 'api', externalRouters: [top] } },
    });
    await expect((await app.load('router.ts')).default).rejects.toThrow(
      /top[/\\]router\.ts is under "\/v" in the namespace "api" in this app, and was under "\/v" in the namespace ""/,
    );
  });

  test("fails outside its parent's folder when it sets no base path, naming both", async () => {
    const t = await tree({
      'teams/router.ts': { router: {} },
      'members/router.ts': { subrouter: {}, of: 'teams/router.ts' },
    });
    await expect((await t.load('members/router.ts')).default).rejects.toThrow(
      `${shown(t.path('members/router.ts'))} is a subrouter of ${shown(t.path('teams/router.ts'))} outside ` +
        "that router's folder, which gives a subrouter its base path. Move it into a folder " +
        'under its parent, or set its `baseRoute`.',
    );
  });
});

describe('a router that declares a hook, a property or a method', () => {
  test('has its providers in a module of their own: an endpoint finds them through ModuleRef across the app', async () => {
    const t = await tree({
      'router.ts': {
        router: {
          providers: [Access],
          lifecycle: {
            onModuleInit() {},
          },
        },
      },
      'finds.endpoint.ts': {
        query: {
          inject: { moduleRef: decorated<ModuleRef>(Inject(ModuleRef)) },
          handler(this: { moduleRef: ModuleRef }) {
            return this.moduleRef;
          },
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    const Finds = await t.endpoint('finds.endpoint.ts');
    const moduleRef = (await app.get(Finds, { strict: false }).invoke()) as ModuleRef;
    expect(() => moduleRef.get(Access)).toThrow(/Nest could not find Access element/);
    expect(moduleRef.get(Access, { strict: false })).toBeInstanceOf(Access);
    await app.close();
  });

  test('makes a provider it registers for the whole app once', async () => {
    let made = 0;
    const t = await tree({
      'router.ts': {
        router: {
          providers: [
            {
              provide: APP_GUARD,
              useFactory: () => {
                made++;
                return { canActivate: () => true };
              },
            },
          ],
          properties: () => ({ ready: false }),
          lifecycle: {
            onModuleInit(this: { ready: boolean }) {
              this.ready = true;
            },
          },
        },
      },
    });
    await (await start((await t.load('router.ts')).default)).close();
    expect(made).toBe(1);
  });

  test('keeps its hooks when a subrouter is made after it registered', async () => {
    const calls: string[] = [];
    const t = await tree({
      'parent/router.ts': {
        router: {
          lifecycle: {
            onModuleInit: () => void calls.push('parent'),
          },
        },
      },
      // Outside its parent's folder, which does not find it: made once the parent has
      // registered.
      'child/router.ts': {
        subrouter: {
          baseRoute: 'child',
          lifecycle: {
            onModuleInit: () => void calls.push('child'),
          },
        },
        of: 'parent/router.ts',
      },
    });
    await (
      await t.load('parent/router.ts')
    ).default;
    const child = (await t.load('child/router.ts')).default;
    await (await start(child)).close();
    expect(calls).toEqual(['parent', 'child']);
  });
});

describe('an endpoint whose path names what its URL does not', () => {
  test('fails the router that finds its file', async () => {
    const { default: found } = await import('../test/fixtures/routing/own-params/router');
    await expect(found).rejects.toThrow(
      /own-params[/\\]visits[/\\]list\.endpoint\.ts: its `path` includes `clinicId`, but its URL, \/visits\/list, has no `:clinicId`/,
    );
  });

  test('fails the router that serves it, unless the base path names the parameter', async () => {
    /** A router at `baseRoute`, with the endpoint `view`, which declares `clinicId`. */
    const serving = async (baseRoute: string) => {
      const t = await tree({
        'router.ts': { router: { baseRoute } },
        'view.endpoint.ts': {
          query: { route: 'view', path: z.object({ clinicId: z.string() }), handler: () => null },
        },
      });
      return { router: (await t.load('router.ts')).default };
    };
    await expect((await serving('clinics')).router).rejects.toThrow(
      'its `path` includes `clinicId`, but its URL, /clinics/view',
    );
    await expect((await serving('clinics/:clinicId')).router).resolves.toBeDefined();
  });
});
