import path from 'node:path';
import { Module } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { z } from 'zod';
import basicRouter from '../test/fixtures/routing/basic/router';
import shopRouter from '../test/fixtures/routing/basic/shop/router';
import { fixtures, start, tree } from '../test/routing';
import { rootOf } from './app-root';
import { descriptorOf } from './descriptors';
import { router } from './endpoint-router';
import { setupOf } from './endpoint-setups';
import { NestjsEndpoints } from './nestjs-endpoints';
import { handleOf } from './router-handle';
import { PROTOCOL, sharedState } from './shared-state';

// What the copies of the package a process loaded share, and read of each other. A change here
// that a copy of another version would misread takes a new `PROTOCOL`.

const KEY = Symbol.for('nestjs-endpoints/3');
const held = () => (globalThis as unknown as Record<symbol, unknown>)[KEY];

// Builds the spec's endpoints, each set up as it is built: the router itself is never loaded.
const root = router();

describe('the state the copies of the package share', () => {
  test('is under one registered symbol, named by the protocol', () => {
    expect(PROTOCOL).toBe(3);
    expect(held()).toBe(sharedState);
  });

  test('has these parts', () => {
    expect(Object.keys(sharedState).sort()).toEqual([
      'AppRoot',
      'DeclaresHooks',
      'MountedEndpoint',
      'TopLevelRouter',
      'descriptions',
      'nullBodies',
      'router',
      'routerFolders',
      'setups',
      'subtree',
      'swaggerApps',
    ]);
  });

  test('is the one a copy loaded later uses, part for part', async () => {
    const parts = { ...sharedState };
    vi.resetModules();
    const later = await import('./shared-state');
    expect(later.sharedState).toBe(sharedState);
    expect({ ...later.sharedState }).toEqual(parts);
    for (const key of Object.keys(parts) as (keyof typeof parts)[]) {
      expect(later.sharedState[key]).toBe(parts[key]);
    }
  });

  test('is completed by a copy with a part the first one loaded lacked', async () => {
    const { setups, descriptions } = sharedState;
    delete (sharedState as Partial<typeof sharedState>).descriptions;
    vi.resetModules();
    const later = await import('./shared-state');
    expect(later.sharedState.descriptions).toBeInstanceOf(Map);
    expect(later.sharedState.setups).toBe(setups);
    sharedState.descriptions = descriptions;
  });
});

describe('what a copy reads of what another wrote', () => {
  // These trees' files are written out in full: the tests above reset the module registry, so a
  // file evaluated since imports a probe of its own, without the options `tree()` keeps.
  const endpointFile =
    "import router from './router.ts';\n\nexport default router.query({ handler: () => null });\n";

  test("an endpoint's descriptor", () => {
    const cls = root.mutation({
      route: '/clinics/:clinicId/visits/book',
      summary: 'Book a visit',
      tags: ['visits'],
      path: z.object({ clinicId: z.string() }),
      query: z.object({ dryRun: z.boolean().optional() }),
      input: z.object({ at: z.string() }),
      output: z.object({ id: z.number() }).meta({ description: 'Booked' }),
      handler: () => ({ id: 1 }),
    });
    expect(descriptorOf(cls)).toMatchInlineSnapshot(`
      {
        "input": {
          "components": {
            "ClinicsVisitsBookInput": {
              "properties": {
                "at": {
                  "type": "string",
                },
              },
              "required": [
                "at",
              ],
              "type": "object",
            },
          },
          "json": {
            "$ref": "#/components/schemas/ClinicsVisitsBookInput",
          },
        },
        "kind": "mutation",
        "method": "post",
        "namespaceChain": [],
        "operationId": "ClinicsVisitsBook",
        "output": {
          "components": {
            "ClinicsVisitsBookOutput": {
              "additionalProperties": false,
              "description": "Booked",
              "properties": {
                "id": {
                  "type": "number",
                },
              },
              "required": [
                "id",
              ],
              "type": "object",
            },
          },
          "description": "Booked",
          "json": {
            "$ref": "#/components/schemas/ClinicsVisitsBookOutput",
          },
        },
        "path": {
          "components": {},
          "json": {
            "properties": {
              "clinicId": {
                "type": "string",
              },
            },
            "required": [
              "clinicId",
            ],
            "type": "object",
          },
        },
        "pathParams": [
          {
            "name": "clinicId",
            "schema": {
              "type": "string",
            },
          },
        ],
        "query": {
          "components": {},
          "json": {
            "properties": {
              "dryRun": {
                "type": "boolean",
              },
            },
            "type": "object",
          },
          "parameters": [
            {
              "name": "dryRun",
              "required": false,
              "schema": {
                "type": "boolean",
              },
              "shape": "value",
            },
          ],
        },
        "status": 200,
        "summary": "Book a visit",
        "tags": [
          "clinics/visits",
          "visits",
        ],
        "url": "/clinics/{clinicId}/visits/book",
      }
    `);
  });

  test("the options of an endpoint's setup", async () => {
    const t = await tree({
      'router.ts':
        "import { router } from '$lib';\n\n" +
        "export default router({ baseRoute: 'api', namespace: 'api' });\n",
      'found.endpoint.ts': 'export default class Found {}\n',
    });
    // What tells an endpoint is a setup of its class, whichever copy recorded it.
    const Found = await t.endpoint('found.endpoint.ts');
    const setup = vi.fn();
    sharedState.setups.set(Found, setup);
    expect(setupOf(Found)).toBe(setup);
    const api = (await t.load('router.ts')).default;
    await api;
    expect(setup.mock.calls).toEqual([
      [
        {
          routerFile: t.path('router.ts'),
          // Where in its file the router is made.
          routerSite: handleOf(api).site,
          folder: t.dir,
          basePath: 'api',
          namespaceChain: ['api'],
        },
      ],
    ]);
  });

  test("an app's root options", async () => {
    const clients = () => [];
    const app = await start(NestjsEndpoints.forRoot({ clients }));
    expect(rootOf(app.get(ModulesContainer))).toEqual({
      watch: false,
      clients,
      generateClientsOnStart: false,
    });
  });

  test("a router's subtree, on its module", async () => {
    const t = await tree({
      'app/router.ts':
        "import { router } from '$lib';\nimport listed from '../listed/router.ts';\n\n" +
        'export default router({ externalRouters: [listed] });\n',
      'app/own.endpoint.ts': endpointFile,
      'app/sub/router.ts':
        "import router from '../router.ts';\n\nexport default router.subrouter();\n",
      'app/sub/view.endpoint.ts': endpointFile,
      'listed/router.ts': "import { router } from '$lib';\n\nexport default router();\n",
      'listed/ping.endpoint.ts': endpointFile,
    });
    const top = (await t.load('app/router.ts')).default;
    const loaded = await top;
    const [own, view, ping] = await Promise.all(
      ['app/own.endpoint.ts', 'app/sub/view.endpoint.ts', 'listed/ping.endpoint.ts'].map((rel) =>
        t.endpoint(rel),
      ),
    );
    const carried = (module: object) => (module as Record<symbol, unknown>)[sharedState.subtree];
    // Every endpoint under it: its own, then those of the routers nested under it and listed.
    expect(carried(loaded)).toEqual({ endpoints: [own, view, ping], found: true });
    expect(carried(await (await t.load('app/sub/router.ts')).default)).toEqual({
      endpoints: [view],
      found: true,
    });
    expect(carried(await (await t.load('listed/router.ts')).default)).toEqual({
      endpoints: [ping],
      found: true,
    });
    expect(sharedState.router in top).toBe(true);
  });

  test('what a router carries for the router that lists it', () => {
    const handle = (r: object) =>
      (r as Record<symbol, Record<string, unknown>>)[sharedState.router];
    expect(Object.keys(handle(basicRouter)!).sort()).toEqual([
      'file',
      'listedBy',
      'loaded',
      'parent',
      'placedUnder',
      'site',
    ]);
    // The router whose `subrouter()` made it, which the router that finds its file reads.
    const basicFile = path.join(fixtures, 'basic/router.ts');
    expect(handle(basicRouter)).toMatchObject({ file: basicFile, parent: undefined });
    expect(handle(shopRouter)).toMatchObject({
      file: path.join(fixtures, 'basic/shop/router.ts'),
      parent: basicFile,
    });
    expect(Object.keys(basicRouter.register({ baseRoute: 'x' })).sort()).toEqual([
      'baseRoute',
      'router',
    ]);
  });

  test('the apps an OpenAPI document describes', async () => {
    const { swaggerApps } = sharedState;
    const setups = swaggerApps.setups;
    const cls = root.query({ route: 'documented', handler: () => null });
    expect(swaggerApps.setups).toBe(setups + 1);

    @Module({ controllers: [cls] })
    class Documented {}
    const app = await start(Documented);
    const modules = app.get(ModulesContainer);
    // Every copy registers the app its endpoint is instantiated in, oldest first.
    expect(swaggerApps.known.has(modules)).toBe(true);
    expect(swaggerApps.created.at(-1)?.deref()).toBe(modules);
  });

  test('the hooks a class declares', () => {
    const cls = root.query({
      route: 'hooked',
      lifecycle: { onModuleInit() {} },
      handler: () => null,
    });
    expect(Reflect.getMetadata(sharedState.DeclaresHooks.KEY, cls)).toEqual({
      hooks: ['onModuleInit'],
      by: expect.stringMatching(/^the endpoint of .*shared-state\.spec\.ts$/),
    });
  });
});
