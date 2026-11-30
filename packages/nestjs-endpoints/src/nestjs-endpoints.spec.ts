import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DynamicModule, Logger, Module } from '@nestjs/common';
import { AbstractHttpAdapter, NestFactory } from '@nestjs/core';
import basicRouter from '../test/fixtures/routing/basic/router';
import blogRouter from '../test/fixtures/routing/siblings/blog/router';
import teamRouter from '../test/fixtures/routing/siblings/team/router';
import { probe, resetProbe } from '../test/probe';
import { fixtures, pathsOf, tree } from '../test/routing';
import type { ClientOptions } from './codegen/clients';
import { hashHeader } from './codegen/hash';
import { generateClient } from './codegen/kubb/generate';
import { NestjsEndpoints } from './nestjs-endpoints';
import { shown, stripExtension } from './routing-files';
import { closeRoutingFileWatchers } from './watch';

vi.mock('./codegen/kubb/generate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./codegen/kubb/generate')>()),
  generateClient: vi.fn(),
}));

const generate = vi.mocked(generateClient);

beforeEach(resetProbe);

/**
 * An HTTP adapter of no platform's: a server that answers every request with a `404`, and
 * routes nothing. What else NestJS asks of an adapter does nothing.
 */
function bareAdapter(): AbstractHttpAdapter {
  const server = http.createServer((_, response) => {
    response.statusCode = 404;
    response.end();
  });
  const own: Record<PropertyKey, unknown> = {
    getHttpServer: () => server,
    getInstance: () => server,
    getType: () => 'bare',
    listen: (...args: Parameters<typeof server.listen>) => server.listen(...args),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    createMiddlewareFactory: () => () => {},
    applyVersionFilter: (handler: unknown) => handler,
  };
  return new Proxy(own, {
    get: (target, key) => (key in target ? target[key] : () => undefined),
  }) as unknown as AbstractHttpAdapter;
}

/** Starts an app made of `imports`, which listens, then stops it. */
async function start(...imports: Promise<DynamicModule>[]) {
  @Module({ imports })
  class AppModule {}
  const app = await NestFactory.create(AppModule, bareAdapter(), {
    logger: false,
    abortOnError: false,
  });
  try {
    await app.listen(0, '127.0.0.1');
  } finally {
    await app.close();
  }
  return app;
}

describe('NestjsEndpoints.forRoot', () => {
  test('returns a module that imports the root router, which loads as NestJS awaits it', async () => {
    const t = await tree({
      'router.ts': { router: {} },
      'ping.endpoint.ts':
        "import { probe } from '$probe';\nimport router from './router.ts';\n\n" +
        "probe.calls.push('ping');\n\nexport default router.query({ handler: () => 'ping' });\n",
    });
    const router = (await t.load('router.ts')).default;
    const root = NestjsEndpoints.forRoot({ router });
    expect(probe.calls).toEqual([]);
    const { imports } = await root;
    expect(probe.calls).toEqual(['ping']);
    expect(imports).toHaveLength(1);
    expect(imports![0]).toBe(await router);
    expect(pathsOf(await router)).toEqual(['ping']);
    await expect(start(root)).resolves.toBeDefined();
  });

  test('leaves the routers an app imports beside it as they are', async () => {
    await expect(
      start(NestjsEndpoints.forRoot({ router: basicRouter }), blogRouter, teamRouter),
    ).resolves.toBeDefined();
  });

  test('needs no router of its own in an app made of routers it imports', async () => {
    const root = NestjsEndpoints.forRoot();
    expect((await root).controllers ?? []).toEqual([]);
    await expect(start(root, blogRouter, teamRouter)).resolves.toBeDefined();
  });

  test('called twice in an app, fails the start', async () => {
    await expect(
      start(NestjsEndpoints.forRoot({ router: basicRouter }), NestjsEndpoints.forRoot()),
    ).rejects.toThrow(
      'nestjs-endpoints: NestjsEndpoints.forRoot() is called more than once. An app calls it once, in its root module.',
    );
  });

  test('called twice in an app, fails the start, with no router in either call too', async () => {
    await expect(start(NestjsEndpoints.forRoot(), NestjsEndpoints.forRoot())).rejects.toThrow(
      'nestjs-endpoints: NestjsEndpoints.forRoot() is called more than once. An app calls it once, in its root module.',
    );
  });

  test('is counted per app: two apps in one process each have their own', async () => {
    await expect(start(NestjsEndpoints.forRoot({ router: basicRouter }))).resolves.toBeDefined();
    await expect(start(NestjsEndpoints.forRoot(), blogRouter)).resolves.toBeDefined();
  });
});

describe('an endpoint file no router of the app serves', () => {
  /**
   * An app module that calls `forRoot` with `options` (the source of an object literal), a root
   * router at `endpoints/` with one endpoint, and an endpoint file outside its folder.
   */
  const app = (options: string) =>
    tree({
      'app.module.ts':
        "import { NestjsEndpoints } from '$lib';\nimport router from './endpoints/router.ts';\n\n" +
        `export default NestjsEndpoints.forRoot(${options});\n`,
      'endpoints/router.ts': { router: {} },
      'endpoints/list.endpoint.ts': { query: { handler: () => [] } },
      // Built with the root, outside its folder: no router finds it.
      'health/health.endpoint.ts':
        "import router from '../endpoints/router.ts';\n\n" +
        'export default router.query({ handler: () => ({ ok: true }) });\n',
    });
  const unserved = (file: string) =>
    `${shown(file)} is in the folder of no router of this app, so it serves nothing: a router ` +
    'serves the endpoint files in its folder and the folders below it. Move it into the folder ' +
    "of the router it is built with, or give the app that router: NestjsEndpoints.forRoot({ router }) for the app's root.";

  const warnings = () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    return () => warn.mock.calls.map(([message]) => String(message));
  };

  test('is warned of as the app starts', async () => {
    const t = await app('{ router, warnOfUnservedEndpoints: true }');
    const warned = warnings();
    await start((await t.load('app.module.ts')).default);
    expect(warned()).toEqual([unserved(t.path('health/health.endpoint.ts'))]);
  });

  test('is not warned of under NODE_ENV test unless the app asks', async () => {
    const t = await app('{ router }');
    const warned = warnings();
    await start((await t.load('app.module.ts')).default);
    expect(warned()).toEqual([]);
  });

  /** Whether the root module `forRoot` returned looks for endpoint files as the app starts. */
  const scans = async (root: Promise<DynamicModule>) =>
    ((await root).providers ?? []).some(
      (provider) =>
        typeof provider === 'object' &&
        'provide' in provider &&
        typeof provider.provide === 'symbol' &&
        provider.provide.description === 'nestjs-endpoints:unserved-endpoints',
    );

  test.each([
    ['development', '{ router }', true],
    // `nest start` sets none.
    [undefined, '{ router }', true],
    ['production', '{ router }', false],
    ['production', '{ router, warnOfUnservedEndpoints: true }', true],
    ['development', '{ router, warnOfUnservedEndpoints: false }', false],
  ])('under NODE_ENV %s, with %s, is warned of: %s', async (env, options, warns) => {
    vi.stubEnv('NODE_ENV', env);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const t = await app(options);
    const root = (await t.load('app.module.ts')).default as Promise<DynamicModule>;
    // Where it isn't, the app never looks through its folder.
    expect(await scans(root)).toBe(warns);
    const warned = warnings();
    await start(root);
    expect(warned()).toEqual(warns ? [unserved(t.path('health/health.endpoint.ts'))] : []);
  });

  test('includes every endpoint file of a root router the app is not given', async () => {
    const t = await app('{ warnOfUnservedEndpoints: true }');
    const warned = warnings();
    await start((await t.load('app.module.ts')).default);
    expect(warned().sort()).toEqual(
      [
        unserved(t.path('endpoints/list.endpoint.ts')),
        unserved(t.path('health/health.endpoint.ts')),
      ].sort(),
    );
  });
});

describe('watch', () => {
  // Where an app under this package keeps the file `node --watch` restarts for.
  const cache = path.resolve(import.meta.dirname, '../node_modules/.cache/nestjs-endpoints');
  const watched = () =>
    fs.existsSync(cache)
      ? fs.readdirSync(cache).flatMap((name) => fs.readFileSync(path.join(cache, name), 'utf8'))
      : [];

  beforeEach(() => {
    fs.rmSync(cache, { recursive: true, force: true });
  });

  afterEach(() => {
    closeRoutingFileWatchers();
    fs.rmSync(cache, { recursive: true, force: true });
  });

  test('is off unless the app turns it on: nothing is watched or written', async () => {
    await start(NestjsEndpoints.forRoot({ router: basicRouter }), blogRouter);
    await start(blogRouter);
    expect(watched()).toEqual([]);
  });

  test('turned on, watches the root router and the routers beside it', async () => {
    await start(NestjsEndpoints.forRoot({ router: basicRouter, watch: true }), blogRouter);
    const files = watched().join('\n');
    expect(files).toContain(path.join(fixtures, 'basic/a.endpoint.ts'));
    expect(files).toContain(path.join(fixtures, 'basic/shop/router.ts'));
    expect(files).toContain(path.join(fixtures, 'siblings/blog/list.endpoint.ts'));
    expect(files).not.toContain(path.join(fixtures, 'siblings/team/list.endpoint.ts'));
  });

  test("turned on, watches the folders of a router the root's router lists, which are not under its own", async () => {
    const t = await tree({
      'router.ts':
        "import { router } from '$lib';\n" +
        "import library from '$test/fixtures/routing/library/router.ts';\n\n" +
        'export default router({ externalRouters: [library] });\n',
      'a.endpoint.ts': { query: { handler: () => 'a' } },
    });
    await start(
      NestjsEndpoints.forRoot({ router: (await t.load('router.ts')).default, watch: true }),
    );
    const files = watched().join('\n');
    expect(files).toContain(t.path('a.endpoint.ts'));
    expect(files).toContain(path.join(fixtures, 'library/list.endpoint.ts'));
    expect(files).toContain(path.join(fixtures, 'library/inner/view.endpoint.ts'));
  });

  test('turned off, watches no folder of a router that is listed either', async () => {
    const t = await tree({
      'app/router.ts':
        "import { router } from '$lib';\nimport listed from '../listed/router.ts';\n\n" +
        'export default router({ externalRouters: [listed] });\n',
      'app/a.endpoint.ts': { query: { handler: () => 'a' } },
      'listed/router.ts': { router: { baseRoute: 'listed-team' } },
      'listed/list.endpoint.ts': { query: { handler: () => [] } },
    });
    await start(NestjsEndpoints.forRoot({ router: (await t.load('app/router.ts')).default }));
    expect(watched()).toEqual([]);
  });

  test('turned on in a root with no router, watches the routers beside it alone', async () => {
    await start(NestjsEndpoints.forRoot({ watch: true }), blogRouter);
    expect(watched()).toEqual([
      expect.stringContaining(path.join(fixtures, 'siblings/blog/list.endpoint.ts')),
    ]);
  });
});

describe('clients', () => {
  let dir: string;
  let client: ClientOptions;

  beforeEach(() => {
    // As `nest start` runs the app: it sets no NODE_ENV, which Vitest sets to `test`.
    vi.stubEnv('NODE_ENV', undefined);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-endpoints-root-'));
    client = { type: 'axios', outputFile: path.join(dir, 'client.ts') };
    generate.mockReset();
    // What a build writes: the wrapper with its hash, and the output directory.
    generate.mockImplementation(async ({ outputFile, hash }) => {
      fs.mkdirSync(stripExtension(outputFile), { recursive: true });
      fs.writeFileSync(outputFile, hashHeader(hash) + 'export {};\n');
    });
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  /** The paths of the endpoints each client was generated from. */
  const generated = () =>
    generate.mock.calls.map(([{ outputFile, descriptors }]) => ({
      outputFile,
      paths: descriptors.map((d) => d.url),
    }));

  test('given as a list, are generated as the app starts', async () => {
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
    expect(generated().map(({ outputFile }) => outputFile)).toEqual([client.outputFile]);
  });

  /** An app of `forRoot({ router: basicRouter, clients: [client] })`, made, not yet started. */
  const appOfClient = async () => {
    @Module({ imports: [NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] })] })
    class AppModule {}
    return NestFactory.create(AppModule, bareAdapter(), { logger: false, abortOnError: false });
  };

  test('are written once the app listens, when it answers requests', async () => {
    const app = await appOfClient();
    const answered: number[] = [];
    generate.mockImplementation(async () => {
      answered.push((await fetch(await app.getUrl())).status);
    });
    await app.init();
    expect(generate).not.toHaveBeenCalled();
    await app.listen(0, '127.0.0.1');
    // Closing the app waits for the write it began.
    await app.close();
    expect(answered).toEqual([404]);
  });

  test('are not written by an app that never listens', async () => {
    const app = await appOfClient();
    await app.init();
    await app.close();
    expect(generate).not.toHaveBeenCalled();
  });

  test('that fail to be written are logged, and the app keeps listening', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    generate.mockRejectedValue(new Error('disk full'));
    const app = await appOfClient();
    await app.listen(0, '127.0.0.1');
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    expect(String(error.mock.calls[0][0])).toMatch(
      /failed to generate the axios client .*disk full/,
    );
    expect((await fetch(await app.getUrl())).status).toBe(404);
    await app.close();
  });

  test('given as a function, are what it returns, and it is called once', async () => {
    const clients = vi.fn(() => [client]);
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients }));
    expect(clients).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  test('given as a function, may be a promise of them', async () => {
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: async () => [client] }));
    expect(generate).toHaveBeenCalledTimes(1);
  });

  test('with `generateClientsOnStart` off, are not generated, and the function is not called', async () => {
    const clients = vi.fn(() => [client]);
    await start(
      NestjsEndpoints.forRoot({ router: basicRouter, clients, generateClientsOnStart: false }),
    );
    expect(clients).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  describe('are generated as the app starts by default', () => {
    test.each([
      ['unset', undefined],
      ['development', 'development'],
    ])('when NODE_ENV is %s', async (_, value) => {
      vi.stubEnv('NODE_ENV', value);
      await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
      expect(generate).toHaveBeenCalledTimes(1);
    });

    test.each(['test', 'production', 'staging', ''])(
      'and not when NODE_ENV is %j, which calls no `clients` function',
      async (value) => {
        vi.stubEnv('NODE_ENV', value);
        const clients = vi.fn(() => [client]);
        await start(NestjsEndpoints.forRoot({ router: basicRouter, clients }));
        expect(clients).not.toHaveBeenCalled();
        expect(generate).not.toHaveBeenCalled();
      },
    );

    test('unless `generateClientsOnStart` is on', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      await start(
        NestjsEndpoints.forRoot({
          router: basicRouter,
          clients: [client],
          generateClientsOnStart: true,
        }),
      );
      expect(generate).toHaveBeenCalledTimes(1);
    });

    test('or off', async () => {
      vi.stubEnv('NODE_ENV', 'development');
      await start(
        NestjsEndpoints.forRoot({
          router: basicRouter,
          clients: [client],
          generateClientsOnStart: false,
        }),
      );
      expect(generate).not.toHaveBeenCalled();
    });
  });

  test('are written once: an app that starts again with nothing changed writes none', async () => {
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
    expect(generate).toHaveBeenCalledTimes(1);
  });

  test('are generated in a root with no router, from the routers beside it', async () => {
    await start(NestjsEndpoints.forRoot({ clients: [client] }), blogRouter);
    expect(generated()).toEqual([{ outputFile: client.outputFile, paths: ['/blog/list'] }]);
  });

  test('are logged as they are written, and not when they are up to date', async () => {
    const log = vi.spyOn(Logger.prototype, 'log');
    const written = () => log.mock.calls.filter(([message]) => /client/.test(String(message)));
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
    expect(written()).toEqual([[`Generated the axios client ${shown(client.outputFile)}`]]);
    log.mockClear();
    await start(NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] }));
    expect(written()).toEqual([]);
  });

  test('are not generated as the app is created: what `main.ts` sets on it comes first', async () => {
    @Module({ imports: [NestjsEndpoints.forRoot({ router: basicRouter, clients: [client] })] })
    class AppModule {}
    // `NestFactory.create` takes an object with `patch` for an HTTP adapter.
    const adapter = { patch() {}, initHttpServer() {}, getHttpServer: () => ({}) };
    await NestFactory.create(AppModule, adapter as unknown as AbstractHttpAdapter, {
      logger: false,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  test('given as a function that throws, fail the start, and say whose it is', async () => {
    const clients = () => {
      throw new Error('no such folder');
    };
    await expect(start(NestjsEndpoints.forRoot({ router: basicRouter, clients }))).rejects.toThrow(
      'nestjs-endpoints: the `clients` of NestjsEndpoints.forRoot() threw: no such folder',
    );
  });

  test('that are not a list fail the start', async () => {
    const clients = (() => ({ type: 'axios' })) as unknown as () => ClientOptions[];
    await expect(start(NestjsEndpoints.forRoot({ router: basicRouter, clients }))).rejects.toThrow(
      'nestjs-endpoints: the `clients` of NestjsEndpoints.forRoot() are not a list of clients.',
    );
  });
});

describe('an app with no NestjsEndpoints.forRoot', () => {
  test('starts with one router, which acts as its root', async () => {
    await expect(start(blogRouter)).resolves.toBeDefined();
  });

  test('starts with one router that has nested routers: only the top one counts', async () => {
    // `basic/shop` has a router module of its own.
    await expect(start(basicRouter)).resolves.toBeDefined();
  });

  test('fails the start with two routers, asking for forRoot', async () => {
    await expect(start(blogRouter, teamRouter)).rejects.toThrow(
      "nestjs-endpoints: this app has 2 routers made with router() and no root. Add NestjsEndpoints.forRoot() to its root module, with the app's root router if it has one: NestjsEndpoints.forRoot({ router }).",
    );
  });
});
