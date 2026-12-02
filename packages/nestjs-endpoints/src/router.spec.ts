import { CanActivate, Injectable, Module, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { z } from 'zod';
import { probe, resetProbe } from '../test/probe';
import { guardsOf, pathOf, start, tree, type TreeFile } from '../test/routing';
import { descriptorOf } from './descriptors';
import { endpointsUnder } from './endpoint-router';
import { NestjsEndpoints } from './nestjs-endpoints';

beforeEach(resetProbe);

@Injectable()
class Db {}

@Injectable()
class Mailer {}

@Injectable()
class G implements CanActivate {
  canActivate() {
    return true;
  }
}

/** The instance an app made of an endpoint, to invoke. */
const instanceOf = (app: { get: (cls: Type, o: object) => unknown }, cls: Type) =>
  app.get(cls, { strict: false }) as { invoke: (request?: object) => Promise<unknown> };

/** A root router at `endpoints/`, with teams, a team and its members under it. */
const teams = (): Record<string, TreeFile> => ({
  'endpoints/router.ts': {
    router: { providers: [Db], context: { inject: { db: Db } }, guards: [G] },
  },
  'endpoints/ping.endpoint.ts':
    "import { probe } from '$probe';\nimport router from './router.ts';\n\n" +
    "probe.calls.push('ping');\n\nexport default router.query({ handler: () => 'ping' });\n",
  'endpoints/teams/router.ts': { subrouter: {} },
  'endpoints/teams/list.endpoint.ts': { query: { handler: () => [] } },
  'endpoints/teams/$teamId/router.ts': {
    subrouter: { context: { path: z.object({ teamId: z.uuid() }) } },
  },
  'endpoints/teams/$teamId/view.endpoint.ts': { query: { handler: () => null } },
  'endpoints/teams/$teamId/members/router.ts': {
    subrouter: { providers: [Mailer], context: { inject: { mailer: Mailer } } },
  },
  'endpoints/teams/$teamId/members/invite.endpoint.ts': {
    mutation: {
      input: z.object({ email: z.email() }),
      handler: ({ path, input, db, mailer }: Record<string, any>) => ({
        teamId: path.teamId,
        email: input.email,
        db: db instanceof Db,
        mailer: mailer instanceof Mailer,
      }),
    },
  },
});

const teamId = '00000000-0000-4000-8000-000000000000';

describe('router()', () => {
  test('a root router file named router.ts is served at /', async () => {
    const t = await tree({
      'endpoints/router.ts': { router: {} },
      'endpoints/orders/create.endpoint.ts': { mutation: { handler: () => null } },
    });
    const app = await start(
      NestjsEndpoints.forRoot({ router: (await t.load('endpoints/router.ts')).default }),
    );
    expect(pathOf(await t.endpoint('endpoints/orders/create.endpoint.ts'))).toBe('orders/create');
    await app.close();
  });

  test("a subrouter has its parent's providers, context and guards", async () => {
    const t = await tree({
      'router.ts': { router: { providers: [Db], context: { inject: { db: Db } }, guards: [G] } },
      '$teamId/router.ts': { subrouter: { context: { path: z.object({ teamId: z.string() }) } } },
      '$teamId/view.endpoint.ts': {
        query: {
          handler: ({ db, path }: Record<string, any>) => ({
            db: db instanceof Db,
            teamId: path.teamId,
          }),
        },
      },
    });
    const app = await start((await t.load('router.ts')).default);
    const view = await t.endpoint('$teamId/view.endpoint.ts');
    expect(pathOf(view)).toBe(':teamId/view');
    expect(guardsOf(view)).toContain('G');
    await expect(instanceOf(app, view).invoke({ path: { teamId: 't1' } })).resolves.toEqual({
      db: true,
      teamId: 't1',
    });
    await app.close();
  });

  test('forRoot takes a router made with router() only', () => {
    expect(() => NestjsEndpoints.forRoot({ router: {} as never })).toThrow(
      'nestjs-endpoints: NestjsEndpoints.forRoot({ router }) takes a router made with router(), imported from its file.',
    );
  });

  test('forRoot refuses a router an earlier version of the package made, saying so', () => {
    const earlier = Object.assign(Promise.resolve({}), {
      [Symbol('nestjs-endpoints:router')]: { file: '/app/router.ts' },
    });
    expect(() => NestjsEndpoints.forRoot({ router: earlier as never })).toThrow(
      "nestjs-endpoints: NestjsEndpoints.forRoot({ router }) is given a router made by another version of nestjs-endpoints, which this one can't use. Every package that makes or lists routers uses the same version of it.",
    );
  });

  test('forRoot refuses a subrouter', async () => {
    const t = await tree({ 'router.ts': { router: {} }, 'a/router.ts': { subrouter: {} } });
    const subrouter = (await t.load('a/router.ts')).default;
    expect(() => NestjsEndpoints.forRoot({ router: subrouter })).toThrow(
      /^nestjs-endpoints: NestjsEndpoints\.forRoot\(\) is given the router of .*a\/router\.ts, which is a subrouter of .*[0-9a-f]\/router\.ts: forRoot takes the top of a tree, made with router\(\)\.$/,
    );
  });

  test('a router() never infers a base path from its folder', async () => {
    const inferred = await tree({
      'shop/router.ts': { router: {} },
      'shop/list.endpoint.ts': { query: { handler: () => [] } },
    });
    const app = await start((await inferred.load('shop/router.ts')).default);
    expect(pathOf(await inferred.endpoint('shop/list.endpoint.ts'))).toBe('list');
    await app.close();
    const set = await tree({
      'shop/router.ts': { router: { baseRoute: 'shop' } },
      'shop/list.endpoint.ts': { query: { handler: () => [] } },
    });
    const other = await start((await set.load('shop/router.ts')).default);
    expect(pathOf(await set.endpoint('shop/list.endpoint.ts'))).toBe('shop/list');
    await other.close();
  });

  test('a subrouter loaded alone keeps its parent chain and its URL', async () => {
    const t = await tree(teams());
    const members = (await t.load('endpoints/teams/$teamId/members/router.ts')).default;
    const app = await start(members);
    const invite = await t.endpoint('endpoints/teams/$teamId/members/invite.endpoint.ts');
    expect(pathOf(invite)).toBe('teams/:teamId/members/invite');
    expect(guardsOf(invite)).toContain('G');
    await expect(
      instanceOf(app, invite).invoke({ path: { teamId }, input: { email: 'a@b.co' } }),
    ).resolves.toEqual({ teamId, email: 'a@b.co', db: true, mailer: true });
    // None of the endpoints of the routers above it.
    expect(endpointsUnder(await members)).toEqual([invite]);
    expect(probe.calls).not.toContain('ping');
    await app.close();
  });

  test("an endpoint loaded as a controller keeps its routers' context and path", async () => {
    const t = await tree(teams());
    const invite = await t.endpoint('endpoints/teams/$teamId/members/invite.endpoint.ts');
    @Module({ controllers: [invite], providers: [Db, Mailer] })
    class TestingModule {}
    const app = await NestFactory.createApplicationContext(TestingModule, { logger: false });
    const endpoint = instanceOf(app, invite);
    await expect(
      endpoint.invoke({ path: { teamId }, input: { email: 'a@b.co' } }),
    ).resolves.toEqual({ teamId, email: 'a@b.co', db: true, mailer: true });
    // Its routers' schema validates `path`.
    await expect(
      endpoint.invoke({ path: { teamId: 'nope' }, input: { email: 'a@b.co' } }),
    ).rejects.toThrow(/Validation failed/);
    await app.close();
  });
});

describe('`namespace: true` on a router made with router()', () => {
  const namespaceOf = (cls: Type) => descriptorOf(cls)!.namespaceChain;

  test('is `root` for a router at /', async () => {
    const t = await tree({
      'router.ts': { router: { namespace: true } },
      'list.endpoint.ts': { query: { handler: () => [] } },
    });
    await (
      await t.load('router.ts')
    ).default;
    expect(namespaceOf(await t.endpoint('list.endpoint.ts'))).toEqual(['root']);
  });

  test('is its base path, or the one the router that lists it gives it', async () => {
    const own = await tree({
      'router.ts': { router: { baseRoute: 'shop', namespace: true } },
      'list.endpoint.ts': { query: { handler: () => [] } },
    });
    await (
      await own.load('router.ts')
    ).default;
    expect(namespaceOf(await own.endpoint('list.endpoint.ts'))).toEqual(['shop']);
    const listed = await tree({
      'lib/router.ts': { router: { namespace: true } },
      'lib/list.endpoint.ts': { query: { handler: () => [] } },
    });
    const lib = (await listed.load('lib/router.ts')).default;
    const app = await tree({
      'app/router.ts': { router: { externalRouters: [lib.register({ baseRoute: 'tools' })] } },
    });
    await (
      await app.load('app/router.ts')
    ).default;
    expect(namespaceOf(await listed.endpoint('lib/list.endpoint.ts'))).toEqual(['tools']);
  });

  test('is the last segment of a base path of several', async () => {
    const own = await tree({
      'router.ts': { router: { baseRoute: 'api/shop', namespace: true } },
      'list.endpoint.ts': { query: { handler: () => [] } },
    });
    await (
      await own.load('router.ts')
    ).default;
    expect(namespaceOf(await own.endpoint('list.endpoint.ts'))).toEqual(['shop']);
    const listed = await tree({
      'lib/router.ts': { router: { baseRoute: 'shared', namespace: true } },
      'lib/list.endpoint.ts': { query: { handler: () => [] } },
    });
    const lib = (await listed.load('lib/router.ts')).default;
    const app = await tree({
      'app/router.ts': { router: { externalRouters: [lib.register({ baseRoute: 'v1/common' })] } },
    });
    await (
      await app.load('app/router.ts')
    ).default;
    const list = await listed.endpoint('lib/list.endpoint.ts');
    expect(descriptorOf(list)!.url).toBe('/v1/common/list');
    expect(namespaceOf(list)).toEqual(['common']);
  });

  test('is set only by that option: a router at / without it gives its endpoints no namespace', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'endpoint.ts': { query: { handler: () => [] } },
    });
    await (
      await t.load('router.ts')
    ).default;
    const root = await t.endpoint('endpoint.ts');
    expect(namespaceOf(root)).toEqual([]);
    expect(descriptorOf(root)!.operationId).toBe('Root');
  });
});
