import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Opened, openBrowser } from './browser';
import { API_PORT, assertPortsFree, WEB_PORT } from './ports';
import { plain, type Ran, type Running } from './processes';
import { runner } from './runner';
import { type ClientFile, contentsOf, createSandbox, type Sandbox } from './sandbox';
import {
  addEndpoint,
  addingHomePage,
  appModule,
  emptyHomePage,
  farewellEndpoint,
  fruitsHomePage,
  fruitsStore,
  greetingsEndpoint,
  greetingsHomePage,
  healthEndpoint,
  libraryIndex,
  libraryPackage,
  libraryRouter,
  libraryTsconfig,
  listEndpoint,
  namespacedRouter,
  rootRoute,
  rootRouter,
  storedListEndpoint,
  journeyViteConfig,
  unrelatedCode,
} from './sources';

// A developer's first day with nestjs-endpoints, start to finish: a new monorepo with an empty
// NestJS API and an empty TanStack Router app, the package added to the API with a root router,
// a React Query client generated into the web app, and then an endpoint written, changed, given
// a namespace, renamed and deleted, with the API's dev server and `vite dev` running throughout.
// Then a library joins the monorepo: a package that builds to a folder of its own, with a copy of
// nestjs-endpoints of its own and a router the API lists. Its endpoint files are added, changed
// and deleted too. The Nest CLI restarts an app for its own files, not for those of a package it
// depends on, so the API is restarted by hand for each. `node --watch` restarts it for a built
// file of the library's it loaded, and `watch` for a new one, so it is restarted by hand only for
// what changes neither.
//
// The API's dev server is one of the Development guide's commands, which `JOURNEY_RUNNER` picks
// (./runner.ts): `nest start --watch`, or `node --watch` with the oxc or the SWC loader.
//
// The steps are one story: each `test` picks up the project where the last one left it, and
// the run stops at the first that fails (`bail` in vitest.config.ts).

/** The built package, which the API installs as a `file:` dependency. */
const library = path.resolve(import.meta.dirname, '../../../nestjs-endpoints');

// The packages the developer adds, at set versions: this suite is part of the checks a pull
// request must pass, which a release published that morning must not fail.
const ZOD = 'zod@4.6.7';
const REACT_QUERY = '@tanstack/react-query@5.102.8';
// What the library pins for itself: not the API's, so the library gets its own copy of the package.
const LIBRARY_ZOD = '4.6.6';

const API = `http://localhost:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;

const APP_MODULE = 'apps/api/src/app.module.ts';
const ENDPOINTS = 'apps/api/src/endpoints';
/** The API's root router: the endpoints folder is its folder. */
const API_ROUTER = `${ENDPOINTS}/router.ts`;
const ROOT_ROUTE = 'apps/web/src/routes/__root.tsx';
const HOME_PAGE = 'apps/web/src/routes/index.tsx';
const CLIENT = 'apps/web/src/api-client.tsx';
const LIBRARY = 'libs/shared-backend';
const LIBRARY_SOURCES = `${LIBRARY}/src/endpoints`;
const LIBRARY_BUILT = `${LIBRARY}/dist/endpoints`;

const WAIT = { timeout: 60_000, interval: 100 };

let sandbox: Sandbox;
let api: Running | undefined;
let web: Running | undefined;
/** The library's own compiler, watching its sources. */
let shared: Running | undefined;
let browser: Opened | undefined;

beforeAll(async () => {
  await assertPortsFree('journey-api', 'journey-web');
  sandbox = await createSandbox();
});

afterAll(async () => {
  await browser?.close();
  await web?.stop();
  await api?.stop();
  await shared?.stop();
  await sandbox?.destroy();
});

/** Fails with what a command printed, if it failed. */
function passed({ failed, output }: Ran) {
  expect(failed, output).toBe(false);
}

/** Fails unless an app's type check failed with an error that matches `error`. */
function failedWith({ failed, output }: Ran, error: RegExp) {
  expect(failed, output).toBe(true);
  expect(output).toMatch(error);
}

// How many times the API has started: Nest prints the line once the app has initialized, which
// is after it wrote its clients.
const STARTED = 'Nest application successfully started';
// What the API's dev server prints as it begins to compile, or restart for, a change it saw.
const CHANGE_DETECTED = runner.changeDetected;
const starts = () => plain(api!.output()).split(STARTED).length - 1;

/** What the API prints once it has written the web app's client. */
const GENERATED = 'Generated the react-query client ../web/src/api-client.tsx';

/**
 * Waits until the API accepts a connection. NestJS prints `STARTED` once the app is initialized,
 * before it listens.
 */
async function apiUp() {
  await vi.waitFor(async () => {
    await fetch(API);
  }, WAIT);
}

/**
 * The client once no write of it is under way: two reads a moment apart that are the same, with
 * none of the files a write leaves until it is done. A build writes the client's files one by
 * one, each to a file beside it renamed over it, then the wrapper, then removes what earlier
 * builds left.
 */
async function settledClient(): Promise<Record<string, ClientFile>> {
  return vi.waitFor(async () => {
    const first = await sandbox.client();
    await sleep(300);
    const second = await sandbox.client();
    expect(Object.keys(second).filter((file) => file.endsWith('.tmp'))).toEqual([]);
    expect(second).toEqual(first);
    return second;
  }, WAIT);
}

/**
 * The client, once it is what `expected` asserts, and no write of it is under way. The API
 * writes it once it listens, a moment after it starts, or a start of its own the dev server made
 * before may have written it already: what is on disk is waited for, not what the API printed.
 */
async function writtenClient(expected: (client: Record<string, ClientFile>) => void) {
  return vi.waitFor(async () => {
    const client = await settledClient();
    expected(client);
    return client;
  }, WAIT);
}

/**
 * Whether the dev server has taken every change it saw, and the app it started is up: the app
 * started after the last change, and, where the dev server compiles first, after the compile
 * that took it.
 */
function settled() {
  const output = plain(api!.output());
  const changed = output.lastIndexOf(CHANGE_DETECTED);
  const compiled = runner.compiled ? output.lastIndexOf(runner.compiled) : changed;
  return compiled >= changed && output.lastIndexOf(STARTED) > compiled;
}

/**
 * Makes a change to the API's files, and waits for the dev server to have taken it and
 * restarted the app. A watcher can miss what happens in its first moments, so a restart that
 * does not come is asked for again, by saving the app module as it is.
 */
async function apiRestartsAfter(change: () => Promise<unknown>) {
  const before = starts();
  await change();
  for (let attempt = 1; ; attempt++) {
    try {
      await vi.waitFor(
        () => {
          expect(starts()).toBeGreaterThan(before);
          expect(settled()).toBe(true);
        },
        { timeout: 20_000, interval: 100 },
      );
      break;
    } catch (error) {
      if (attempt === 4) {
        console.error(plain(api!.output()));
        throw error;
      }
      await sandbox.touch(APP_MODULE);
    }
  }
  // Nothing more is on its way: a second compile would have begun by now.
  await sleep(500);
  await vi.waitFor(() => expect(settled()).toBe(true), WAIT);
  await apiUp();
}

/**
 * The lines of what a dev server printed since `mark` that report an error. A compile error the
 * compiler got past by itself is not one: a file that is renamed is deleted and then added, and
 * a compiler that looks between the two reports the first as missing, then compiles again.
 */
/**
 * Whether `line` is one of what the web app's dev server prints for a failure to show: the
 * journey's own Vite plugin's (`[journey-…]`), and Vite's debug log (`vite:…`).
 */
const isDiagnostic = (line: string) =>
  /\[journey-\w+\]|\bvite:(?:hmr|transform|cache|load)\b/.test(line);

/** What `server` printed since `mark`, but for the lines that are diagnostics. */
const printedSince = (server: Running, mark: number) =>
  plain(server.since(mark))
    .split('\n')
    .filter((line) => !isDiagnostic(line))
    .join('\n');

/**
 * What the web app's dev server and the page logged of hot updates since `mark`: the lines that
 * name the client, then the last 200.
 */
function hotUpdatesSince(mark: number): string {
  const lines = plain(web!.since(mark)).split('\n').filter(isDiagnostic);
  return [
    `the dev server's hot updates of the client:\n${lines.filter((line) => line.includes('api-client')).join('\n')}`,
    `the dev server's last diagnostics:\n${lines.slice(-200).join('\n')}`,
    `the page's Vite client:\n${browser!.vite().slice(-200).join('\n')}`,
  ].join('\n\n');
}

const errorsSince = (server: Running, mark: number) => {
  // What the Nest CLI's compiler printed for each compilation, the last of them last.
  const compilations = printedSince(server, mark).split(CHANGE_DETECTED);
  return compilations.flatMap((printed, index) =>
    printed
      .split('\n')
      .filter((line) => /error TS\d+|\bERROR\b|\berror\b|Error:/.test(line))
      .filter(
        (line) =>
          index === compilations.length - 1 || !/error TS\d+|Found \d+ errors?\./.test(line),
      ),
  );
};

/** What the API warns of the list's endpoint file while it has no endpoint in it. */
const LIST_SERVES_NOTHING =
  'src/endpoints/fruits/list.endpoint.ts default-exports no endpoint, so it serves nothing.';

/** What the library's endpoint answers, where the API has the library's router. */
const greetings = async (basePath: string) =>
  (await (await fetch(`${API}/${basePath}/greetings`, { method: 'POST' })).json()) as unknown;

// How many times the library's compiler has compiled what it watches, with no error.
const builds = () => plain(shared!.output()).split('Found 0 errors').length - 1;

/** Makes a change to the library's files, and waits for its own compiler to have compiled it. */
async function libraryBuildsAfter(change: () => Promise<unknown>) {
  const before = builds();
  await change();
  await vi.waitFor(() => {
    expect(builds(), plain(shared!.output())).toBeGreaterThan(before);
  }, WAIT);
}

/**
 * Stops the API's dev server and starts it again, as the developer does for a change it does not
 * restart for: one in a package the API depends on.
 */
async function restartApi() {
  await api!.stop();
  api = sandbox.startScript('api', 'start:dev', [], { PORT: String(API_PORT) });
  await vi.waitFor(() => {
    expect(starts(), plain(api!.output())).toBe(1);
  }, WAIT);
  await apiUp();
}

/** The status the API answers a `POST` to `route` with. */
const post = async (route: string) => (await fetch(`${API}/${route}`, { method: 'POST' })).status;

/** The names `source`, a module, exports. */
const exportsOf = (source: string) =>
  [...source.matchAll(/^export (?:async )?(?:const|let|function|class|type|interface) (\w+)/gm)]
    .map(([, name]) => name)
    .concat(
      [...source.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap(([, list]) =>
        list.split(',').map((name) =>
          name
            .trim()
            .split(/\s+as\s+/)
            .at(-1)!,
        ),
      ),
    )
    .filter(Boolean)
    .sort();

/**
 * The names each module of the client exports, as the files hold them, beside those Vite serves
 * of the hooks of the queries: a module Vite serves differs from its file when it kept a stale
 * one.
 */
async function clientExports(): Promise<string> {
  const files = contentsOf(await sandbox.client());
  const onDisk = Object.entries(files).map(
    ([file, content]) => `${file}: ${exportsOf(content).join(', ')}`,
  );
  const served = await fetch(`${WEB}/src/api-client/hooks/queries.ts`)
    .then(async (response) => `${response.status}: ${exportsOf(await response.text()).join(', ')}`)
    .catch((reason: unknown) => String(reason));
  return `${onDisk.join('\n')}\n\nVite serves src/api-client/hooks/queries.ts as ${served}`;
}

/** Loads the page, and waits for it to list `expected`. */
async function pageLists(expected: string[]) {
  const apiMark = api!.mark();
  const webMark = web!.mark();
  try {
    await vi.waitFor(
      async () => {
        await browser!.load();
        expect(await browser!.items()).toEqual(expected);
      },
      { timeout: 30_000, interval: 500 },
    );
  } catch (error) {
    // What the page and both dev servers did meanwhile, for a failure that shows nothing else.
    const html = await browser!.html().catch((reason: unknown) => String(reason));
    console.error(
      [
        `the page's errors: ${JSON.stringify(browser!.errors(), null, 2)}`,
        `the page's failed requests: ${JSON.stringify(browser!.network(), null, 2)}`,
        `the page: ${html.slice(0, 4000)}`,
        `the API printed:\n${plain(api!.since(apiMark)).slice(-4000)}`,
        `the web app printed:\n${printedSince(web!, webMark).slice(-4000)}`,
        hotUpdatesSince(webMark),
        `the client's exports:\n${await clientExports().catch((reason: unknown) => String(reason))}`,
      ].join('\n\n'),
    );
    throw error;
  }
  expect(browser!.errors()).toEqual([]);
}

/** The client as it was at the end of an earlier step. */
let client: Record<string, ClientFile>;
/** The client with the one query endpoint, before it had a namespace. */
let clientWithList: Record<string, string>;

const APPLES = ['apple is red', 'banana is yellow', 'lime is green'];
const GREETINGS = ['hello, ada', 'hello, grace'];

describe(`a developer's first day, with ${runner.name}`, () => {
  test('a new monorepo installs, and both apps pass their type check', async () => {
    passed(await sandbox.pnpm('install', '--frozen-lockfile'));

    passed(await sandbox.typecheck('api'));
    passed(await sandbox.typecheck('web'));
  });

  test('the package is added to the API', async () => {
    // What Getting started has a pnpm project decide before it installs the package, and the
    // same for the dev server's packages.
    const skipped = ['nestjs-endpoints', ...runner.skippedBuilds].map(
      (name) => `  ${name.startsWith('@') ? `'${name}'` : name}: false\n`,
    );
    const workspace = await sandbox.read('pnpm-workspace.yaml');
    await sandbox.write(
      'pnpm-workspace.yaml',
      workspace.replace('  esbuild: true\n', `  esbuild: true\n${skipped.join('')}`),
    );

    passed(await sandbox.pnpm('--filter', 'api', 'add', `nestjs-endpoints@file:${library}`, ZOD));
    // The Development guide's command for the dev server, with what it runs.
    if (runner.packages.length > 0) {
      passed(await sandbox.pnpm('--filter', 'api', 'add', '--save-dev', ...runner.packages));
    }
    const api = JSON.parse(await sandbox.read('apps/api/package.json'));
    api.scripts['start:dev'] = runner.devScript;
    await sandbox.write('apps/api/package.json', `${JSON.stringify(api, null, 2)}\n`);

    passed(await sandbox.typecheck('api'));
  });

  test('`NestjsEndpoints.forRoot` is set up with a root router and a client for the web app, before there is an endpoint', async () => {
    await sandbox.write(API_ROUTER, rootRouter());
    await sandbox.write(APP_MODULE, appModule({ watch: runner.watch }));

    expect(await sandbox.filesUnder(ENDPOINTS)).toEqual([API_ROUTER]);
    passed(await sandbox.typecheck('api'));
    passed(await sandbox.typecheck('web'));
  });

  test('the API starts with no endpoint, says so, and writes the client all the same', async () => {
    api = sandbox.startScript('api', 'start:dev', [], { PORT: String(API_PORT) });
    await vi.waitFor(() => {
      expect(starts(), plain(api!.output())).toBe(1);
    }, WAIT);
    await apiUp();
    client = await writtenClient((written) => {
      expect(Object.keys(written)).toContain(CLIENT);
      expect(written[CLIENT].content).toContain('export const ApiClientProvider =');
    });

    // The API prints that it wrote the client once it has.
    await vi.waitFor(() => expect(plain(api!.output())).toContain(GENERATED), WAIT);
    const output = plain(api.output());
    expect(output).toMatch(/WARN \[nestjs-endpoints\] No endpoint files found in src\/endpoints\./);
    expect(errorsSince(api, 0)).toEqual([]);
    expect(Object.keys(client)).toContain(CLIENT);
    expect(client[CLIENT].content).toContain('export const ApiClientProvider =');
    expect(await post('fruits/list')).toBe(404);
  });

  test('the web app provides the client, passes its type check, and starts', async () => {
    // The React Query client sends through fetch: the web app installs TanStack Query alone.
    passed(await sandbox.pnpm('--filter', 'web', 'add', REACT_QUERY));
    await sandbox.write(ROOT_ROUTE, rootRoute);

    passed(await sandbox.typecheck('web'));
    passed(await sandbox.typecheck('api'));

    // The project's own config, with a plugin that logs what the dev server sees, and Vite's own
    // debug log of its hot updates and transforms: what a failure shows.
    await sandbox.write('apps/web/vite.journey.config.mjs', journeyViteConfig);
    web = sandbox.startScript(
      'web',
      'dev',
      ['--port', String(WEB_PORT), '--strictPort', '--config', 'vite.journey.config.mjs'],
      { DEBUG: 'vite:hmr,vite:transform,vite:cache,vite:load', DEBUG_COLORS: '0' },
    );
    await vi.waitFor(() => {
      expect(plain(web!.output())).toContain(`localhost:${WEB_PORT}`);
    }, WAIT);
    browser = await openBrowser(WEB);
    await browser.load();
    expect(await browser.heading()).toBe('Home');
    expect(browser.errors()).toEqual([]);
    expect(errorsSince(web, 0)).toEqual([]);
  });

  test('an empty endpoint file is not an endpoint: nothing is served, and the client stays as it is', async () => {
    const [apiMark, webMark] = [api!.mark(), web!.mark()];

    await apiRestartsAfter(() => sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, ''));

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(plain(api!.since(apiMark))).toContain(LIST_SERVES_NOTHING);
    expect(await post('fruits/list')).toBe(404);
    expect(await settledClient()).toEqual(client);
    passed(await sandbox.typecheck('api'));
    await browser!.load();
    expect(await browser!.heading()).toBe('Home');
    expect(browser!.errors()).toEqual([]);
    expect(errorsSince(web!, webMark)).toEqual([]);
  });

  test('nor is one that default-exports some other function, which is never called', async () => {
    const [apiMark, webMark] = [api!.mark(), web!.mark()];

    await apiRestartsAfter(() =>
      sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, unrelatedCode),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(plain(api!.since(apiMark))).toContain(LIST_SERVES_NOTHING);
    expect(plain(api!.output())).not.toContain("shouldn't run");
    expect(await post('fruits/list')).toBe(404);
    expect(await settledClient()).toEqual(client);
    passed(await sandbox.typecheck('api'));
    await browser!.load();
    expect(browser!.errors()).toEqual([]);
    expect(errorsSince(web!, webMark)).toEqual([]);
  });

  test('an endpoint in the file is served, and is in the client', async () => {
    const [apiMark, webMark] = [api!.mark(), web!.mark()];

    await apiRestartsAfter(() =>
      sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, listEndpoint()),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(plain(api!.since(apiMark))).not.toContain('serves nothing');
    expect(await post('fruits/list')).toBe(200);
    const next = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(contentsOf(client));
      expect(written[CLIENT].content).toContain('useFruitsList');
    });
    client = next;
    clientWithList = contentsOf(next);
    passed(await sandbox.typecheck('api'));
    passed(await sandbox.typecheck('web'));
    expect(errorsSince(web!, webMark)).toEqual([]);
  });

  test("the page reads a key the endpoint doesn't return, and the web type check fails", async () => {
    await sandbox.write(HOME_PAGE, fruitsHomePage({ hook: 'useFruitsList', color: 'colour' }));

    failedWith(await sandbox.typecheck('web'), /Property 'colour' does not exist on type/);
    // Both dev servers are still up.
    expect(await post('fruits/list')).toBe(200);
    expect((await fetch(WEB)).status).toBe(200);
  });

  test('with the right key, the type check passes and the page lists the fruits', async () => {
    await sandbox.write(HOME_PAGE, fruitsHomePage({ hook: 'useFruitsList' }));

    passed(await sandbox.typecheck('web'));
    await pageLists(APPLES);
  });

  test('the endpoint renames a key of its response, and the web type check fails', async () => {
    const apiMark = api!.mark();

    await apiRestartsAfter(() =>
      sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, listEndpoint({ color: 'colour' })),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    passed(await sandbox.typecheck('api'));
    failedWith(await sandbox.typecheck('web'), /Property 'color' does not exist on type/);
  });

  test('the endpoint returns to the first key, and the client to what it was', async () => {
    await apiRestartsAfter(() =>
      sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, listEndpoint()),
    );

    passed(await sandbox.typecheck('web'));
    client = await writtenClient((written) => {
      expect(contentsOf(written)).toEqual(clientWithList);
    });
    await pageLists(APPLES);
  });

  test('an endpoint the page does not call is added: the open page keeps working, with no reload', async () => {
    const [apiMark, webMark] = [api!.mark(), web!.mark()];
    const before = contentsOf(await sandbox.client());
    const loads = browser!.loads();

    await apiRestartsAfter(() => sandbox.write(`${ENDPOINTS}/health.endpoint.ts`, healthEndpoint));

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect((await fetch(`${API}/health`)).status).toBe(200);
    client = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(before);
      expect(written[CLIENT].content).toContain('useHealth');
    });
    try {
      // The dev server sends the open page the new client as a hot update, and does not reload it.
      await vi.waitFor(() => {
        expect(printedSince(web!, webMark)).toMatch(/hmr update .*\/src\/api-client\.tsx/);
      }, WAIT);
      await vi.waitFor(
        async () => {
          expect(await browser!.items()).toEqual(APPLES);
        },
        { timeout: 10_000, interval: 200 },
      );
      // Which of the page's requests failed, for an error the page logs of one.
      expect(browser!.errors(), JSON.stringify(browser!.network())).toEqual([]);
      expect(errorsSince(web!, webMark)).toEqual([]);
      passed(await sandbox.typecheck('web'));
      // Checked last, so that a reload the update ends in has had the type check's time to come.
      expect(printedSince(web!, webMark)).not.toContain('page reload');
      expect(browser!.loads()).toBe(loads);
    } catch (error) {
      console.error(hotUpdatesSince(webMark));
      throw error;
    }
  });

  test('a router gives the folder a namespace: the client changes, and the web type check fails', async () => {
    const apiMark = api!.mark();

    // The folder's endpoint file is then built with the router of its folder. It is written
    // first: a compile between the two writes fails, and starts no app, where the router file
    // alone would start one that fails, its endpoint file built with the root's router.
    await apiRestartsAfter(async () => {
      await sandbox.write(
        `${ENDPOINTS}/fruits/list.endpoint.ts`,
        listEndpoint({ router: './router.js' }),
      );
      await sandbox.write(`${ENDPOINTS}/fruits/router.ts`, namespacedRouter);
    });

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(await post('fruits/list')).toBe(200);
    const next = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(clientWithList);
      expect(written[CLIENT].content).toMatch(/fruits: \{\s+(?:\/\*\*[\s\S]*?\*\/\s+)?list: /);
    });
    client = next;
    passed(await sandbox.typecheck('api'));
    failedWith(await sandbox.typecheck('web'), /Property 'useFruitsList' does not exist on type/);
    // The open page got the new client, and fails on the one thing that is wrong with it.
    await vi.waitFor(() => {
      expect(browser!.errors().join('\n')).toContain('client.useFruitsList is not a function');
    }, WAIT);
    expect(browser!.errors().join('\n')).not.toContain('ApiClientProvider');
  });

  test('the page reaches the hook through the namespace, and lists the fruits again', async () => {
    await sandbox.write(HOME_PAGE, fruitsHomePage({ hook: 'fruits.useList' }));

    passed(await sandbox.typecheck('web'));
    await pageLists(APPLES);
  });

  test('a change to the handler alone restarts the API and leaves the client untouched', async () => {
    const apiMark = api!.mark();

    await apiRestartsAfter(() =>
      sandbox.write(
        `${ENDPOINTS}/fruits/list.endpoint.ts`,
        listEndpoint({
          fruits: [
            ['cherry', 'red'],
            ['plum', 'purple'],
            ['pear', 'green'],
          ],
          router: './router.js',
        }),
      ),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(plain(api!.since(apiMark))).not.toContain('Generated');
    // Their contents, and when each was written.
    expect(await settledClient()).toEqual(client);
    await pageLists(['cherry is red', 'plum is purple', 'pear is green']);
  });

  test('a mutation is added: the page sends it the wrong body, and the web type check fails', async () => {
    const apiMark = api!.mark();

    await apiRestartsAfter(async () => {
      await sandbox.write(`${ENDPOINTS}/fruits/store.ts`, fruitsStore);
      await sandbox.write(`${ENDPOINTS}/fruits/list.endpoint.ts`, storedListEndpoint);
      await sandbox.write(`${ENDPOINTS}/fruits/add.endpoint.ts`, addEndpoint);
    });

    expect(errorsSince(api!, apiMark)).toEqual([]);
    const next = await writtenClient((written) => {
      expect(written[CLIENT].content).toContain('useAdd');
    });
    client = next;
    passed(await sandbox.typecheck('api'));
    await sandbox.write(HOME_PAGE, addingHomePage({ color: 'colour' }));
    failedWith(
      await sandbox.typecheck('web'),
      /'colour' does not exist in type|Property 'color' is missing/,
    );
  });

  test('with the right body, the button adds a fruit and the list shows it', async () => {
    await sandbox.write(HOME_PAGE, addingHomePage());

    passed(await sandbox.typecheck('web'));
    await pageLists(APPLES);
    await browser!.click('Add a mango');
    await vi.waitFor(
      async () => {
        expect(await browser!.items()).toEqual([...APPLES, 'mango is orange']);
      },
      { timeout: 30_000, interval: 200 },
    );
    expect(browser!.errors()).toEqual([]);
  });

  test('the query endpoint file is renamed, and its hook with it', async () => {
    const apiMark = api!.mark();

    await apiRestartsAfter(() =>
      sandbox.rename(`${ENDPOINTS}/fruits/list.endpoint.ts`, `${ENDPOINTS}/fruits/all.endpoint.ts`),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(await post('fruits/list')).toBe(404);
    expect(await post('fruits/all')).toBe(200);
    failedWith(await sandbox.typecheck('web'), /Property 'useList' does not exist on type/);

    await sandbox.write(HOME_PAGE, addingHomePage({ hook: 'fruits.useAll' }));
    passed(await sandbox.typecheck('web'));
    // The API restarted, so its list is the first three again.
    await pageLists(APPLES);
    client = await settledClient();
  });

  test('the endpoint files are deleted: they leave the client, with their namespace', async () => {
    const apiMark = api!.mark();

    await apiRestartsAfter(async () => {
      await sandbox.remove(`${ENDPOINTS}/fruits/all.endpoint.ts`);
      await sandbox.remove(`${ENDPOINTS}/fruits/add.endpoint.ts`);
    });

    expect(errorsSince(api!, apiMark)).toEqual([]);
    passed(await sandbox.typecheck('api'));
    expect(await post('fruits/all')).toBe(404);
    expect(await post('fruits/add')).toBe(404);
    const next = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(contentsOf(client));
      expect(Object.values(contentsOf(written)).join('\n')).not.toMatch(/fruits|Fruits/);
    });
    client = next;
    failedWith(await sandbox.typecheck('web'), /Property 'fruits' does not exist on type/);
    // The page still asks the client for what it no longer has.
    await browser!.load();
    expect(await browser!.items()).toEqual([]);
    expect(browser!.errors().join('\n')).toContain(
      "Cannot read properties of undefined (reading 'useAll')",
    );
  });

  test('the page stops calling them, and both apps type-check', async () => {
    await sandbox.write(HOME_PAGE, emptyHomePage);

    passed(await sandbox.typecheck('web'));
    passed(await sandbox.typecheck('api'));
    await browser!.load();
    expect(await browser!.heading()).toBe('Home');
    expect(browser!.errors()).toEqual([]);
  });

  test('a library joins the monorepo with a router of its own, built to a folder of its own, and the API lists it', async () => {
    const workspace = await sandbox.read('pnpm-workspace.yaml');
    await sandbox.write(
      'pnpm-workspace.yaml',
      workspace.replace("  - 'apps/*'\n", "  - 'apps/*'\n  - 'libs/*'\n"),
    );
    await sandbox.write(`${LIBRARY}/package.json`, libraryPackage(library, LIBRARY_ZOD));
    await sandbox.write(`${LIBRARY}/tsconfig.json`, libraryTsconfig);
    await sandbox.write(`${LIBRARY}/src/index.ts`, libraryIndex);
    await sandbox.write(`${LIBRARY_SOURCES}/router.ts`, libraryRouter);
    await sandbox.write(`${LIBRARY_SOURCES}/greetings.endpoint.ts`, greetingsEndpoint());
    // The API has the library as a package of the workspace: a link to its folder.
    passed(await sandbox.pnpm('--filter', 'api', 'add', 'shared-backend@workspace:*'));
    passed(await sandbox.pnpm('install'));

    // The library compiles itself, as a third process beside the two dev servers.
    shared = sandbox.startScript('shared-backend', 'dev', []);
    await vi.waitFor(() => {
      expect(builds(), plain(shared!.output())).toBe(1);
    }, WAIT);
    expect(await sandbox.exists(`${LIBRARY_BUILT}/greetings.endpoint.js`)).toBe(true);

    // The library runs the copy of the package in its own folder, which is not the API's:
    // the app has two. NestJS is one for both.
    const ofApi = await sandbox.real('apps/api/node_modules/nestjs-endpoints');
    const ofLibrary = await sandbox.real(`${LIBRARY}/node_modules/nestjs-endpoints`);
    expect(ofLibrary).not.toBe(ofApi);
    const nestOf = (copy: string) => sandbox.real(path.join(copy, '../@nestjs/core'));
    expect(await nestOf(ofLibrary)).toBe(await nestOf(ofApi));

    await sandbox.write(API_ROUTER, rootRouter({ library: true }));
    passed(await sandbox.typecheck('api'));
    await restartApi();

    expect(errorsSince(api!, 0)).toEqual([]);
    // The library's endpoint, with the greeter the API's root router gives it.
    expect(await greetings('shared')).toEqual([
      { name: 'ada', text: 'hello, ada' },
      { name: 'grace', text: 'hello, grace' },
    ]);
    const next = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(contentsOf(client));
      expect(Object.values(contentsOf(written)).join('\n')).toContain('/shared/greetings');
    });
    client = next;
    passed(await sandbox.typecheck('web'));
  });

  test("the page lists what the library's endpoint answers", async () => {
    await sandbox.write(HOME_PAGE, greetingsHomePage());

    passed(await sandbox.typecheck('web'));
    await pageLists(GREETINGS);
  });

  test('an endpoint file added to the library is built by the library, and served and in the client once the API restarts', async () => {
    const add = () =>
      libraryBuildsAfter(() =>
        sandbox.write(`${LIBRARY_SOURCES}/farewell.endpoint.ts`, farewellEndpoint),
      );
    if (runner.watch) {
      // `watch` watches the folders of the routers the API lists too, the library's among them.
      await apiRestartsAfter(add);
    } else {
      const before = starts();
      await add();
      // The Nest CLI restarts the API for its own files, not for a package's.
      await sleep(1500);
      expect(starts()).toBe(before);
      expect(await post('shared/farewell')).toBe(404);
      await restartApi();
    }
    expect(await sandbox.exists(`${LIBRARY_BUILT}/farewell.endpoint.js`)).toBe(true);

    expect(errorsSince(api!, 0)).toEqual([]);
    expect(await post('shared/farewell')).toBe(200);
    const next = await writtenClient((written) => {
      expect(contentsOf(written)).not.toEqual(contentsOf(client));
      expect(Object.values(contentsOf(written)).join('\n')).toContain('/shared/farewell');
    });
    client = next;
    passed(await sandbox.typecheck('web'));
    await pageLists(GREETINGS);
  });

  test("a change to a handler of the library's is answered once the API restarts, and leaves the client untouched", async () => {
    const change = () =>
      libraryBuildsAfter(() =>
        sandbox.write(
          `${LIBRARY_SOURCES}/greetings.endpoint.ts`,
          greetingsEndpoint(['ada', 'grace', 'linus']),
        ),
      );
    if (runner.restartsForLoadedFiles) {
      // The built endpoint file is one the API loaded.
      await apiRestartsAfter(change);
    } else {
      await change();
      expect(await greetings('shared')).toHaveLength(2);
      await restartApi();
    }

    expect(errorsSince(api!, 0)).toEqual([]);
    expect(await greetings('shared')).toHaveLength(3);
    expect(await settledClient()).toEqual(client);
    await pageLists([...GREETINGS, 'hello, linus']);
  });

  test('an endpoint file deleted from the library is served until its built file is deleted too', async () => {
    await libraryBuildsAfter(() => sandbox.remove(`${LIBRARY_SOURCES}/farewell.endpoint.ts`));
    // The compiler leaves what it built of a file that is gone, and the router finds it there.
    expect(await sandbox.exists(`${LIBRARY_BUILT}/farewell.endpoint.js`)).toBe(true);
    await restartApi();
    expect(await post('shared/farewell')).toBe(200);

    const removeBuilt = async () => {
      await sandbox.remove(`${LIBRARY_BUILT}/farewell.endpoint.js`);
      await sandbox.remove(`${LIBRARY_BUILT}/farewell.endpoint.d.ts`);
    };
    if (runner.restartsForLoadedFiles) {
      // The built endpoint file is one the API loaded.
      await apiRestartsAfter(removeBuilt);
    } else {
      await removeBuilt();
      await restartApi();
    }

    expect(errorsSince(api!, 0)).toEqual([]);
    expect(await post('shared/farewell')).toBe(404);
    const next = await writtenClient((written) => {
      expect(Object.values(contentsOf(written)).join('\n')).not.toMatch(/farewell|Farewell/);
    });
    client = next;
    passed(await sandbox.typecheck('web'));
    await pageLists([...GREETINGS, 'hello, linus']);
  });

  test("the API registers the library's router at another base path: its routes move, and the web type check fails", async () => {
    const apiMark = api!.mark();

    // A file of the API's own: the dev server restarts it.
    await apiRestartsAfter(() =>
      sandbox.write(API_ROUTER, rootRouter({ library: true, libraryAt: 'common' })),
    );

    expect(errorsSince(api!, apiMark)).toEqual([]);
    expect(await post('shared/greetings')).toBe(404);
    expect(await greetings('common')).toHaveLength(3);
    await writtenClient((written) => {
      const next = Object.values(contentsOf(written)).join('\n');
      expect(next).toContain('/common/greetings');
      expect(next).not.toContain('/shared/greetings');
    });
    // The hook is named for where the endpoint is now, in the library's namespace still.
    failedWith(await sandbox.typecheck('web'), /Property 'useGreetings' does not exist on type/);
  });

  test('the page reaches the hook by its new name, and lists the greetings again', async () => {
    await sandbox.write(HOME_PAGE, greetingsHomePage('useCommonGreetings'));

    passed(await sandbox.typecheck('web'));
    await pageLists([...GREETINGS, 'hello, linus']);
  });

  test('the page stops calling the library, and the library and both apps type-check and build', async () => {
    await sandbox.write(HOME_PAGE, emptyHomePage);

    passed(await sandbox.typecheck('web'));
    passed(await sandbox.typecheck('api'));
    await browser!.load();
    expect(await browser!.heading()).toBe('Home');
    expect(browser!.errors()).toEqual([]);

    await web!.stop();
    await api!.stop();
    await shared!.stop();
    web = api = shared = undefined;
    passed(await sandbox.runScript('shared-backend', 'build'));
    passed(await sandbox.runScript('web', 'build'));
    passed(await sandbox.runScript('api', 'build'));
  });

  test('with `generateClientsOnStart` off, the built API starts and writes no client', async () => {
    await sandbox.write(APP_MODULE, appModule({ onStart: false, watch: runner.watch }));
    passed(await sandbox.runScript('api', 'build'));
    await sandbox.remove(CLIENT);
    await sandbox.remove('apps/web/src/api-client');

    api = sandbox.startScript('api', 'start:prod', [], {
      PORT: String(API_PORT),
      NODE_ENV: 'production',
    });
    await vi.waitFor(() => {
      expect(starts(), plain(api!.output())).toBe(1);
    }, WAIT);

    expect(plain(api.output())).not.toContain('clients() was called');
    expect(errorsSince(api, 0)).toEqual([]);
    expect(await sandbox.client()).toEqual({});
  });
});
