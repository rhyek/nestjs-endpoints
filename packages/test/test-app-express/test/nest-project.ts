import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createInstalledProject,
  filesIn,
  linkPackage,
  platformPackage,
  run,
} from './installed-project';

// The project the routing specs run: one made the way Nest's First steps guide makes one, with
// `nest new`, and with nestjs-endpoints added to it the way Getting started says. Its
// `package.json`, `tsconfig.json`, `tsconfig.build.json`, `nest-cli.json`, lint, format and test
// configs are the ones the Nest CLI wrote, so the specs run the setup a new Nest project has.
//
// Its packages are this test app's, linked: see `installed-project.ts`.

/** For the hook that makes the project: it runs the Nest CLI, among several others doing so. */
export const SETUP_TIMEOUT = 120_000;

/** The Nest CLI, from the project's directory. */
export const NEST = 'node_modules/@nestjs/cli/bin/nest.js';

/** The package's own command, from the project's directory. */
export const CLI = 'node_modules/nestjs-endpoints/dist/cli.js';

const platform = await platformPackage();
const adapterName = Object.keys(await import(platform)).find((name) => name.endsWith('Adapter'))!;

/**
 * The import of this test app's HTTP adapter as `Adapter`, for the app and the specs that run in
 * the project: `ExpressAdapter` from `@nestjs/platform-express`, or another app's own.
 */
export const adapterSource = `import { ${adapterName} as Adapter } from '${platform}';`;

// The routes the app asks itself for, each named by its endpoint file under `src/endpoints`.
const ROUTES = ['a', 'b', 'c', 'd', 'shop/e'] as const;
type Route = (typeof ROUTES)[number];

/** The routes that answered 200; every other one answered 404. */
export type Served = Route[];

// Written as Nest providers are. Nest injects `Clock` by the type of the constructor's
// parameter, which it knows only if the runtime emitted the decorator's metadata. `Probe` says
// when the app makes and starts its providers, for the specs that run what must do neither.
const healthServiceSource = `import { Injectable, OnModuleInit } from '@nestjs/common';

@Injectable()
export class Probe implements OnModuleInit {
  constructor() {
    console.log('probe constructed');
  }

  onModuleInit() {
    console.log('probe initialized');
  }
}

@Injectable()
export class Clock {
  now() {
    return Date.now();
  }
}

@Injectable()
export class HealthService {
  constructor(private readonly clock: Clock) {}

  ok() {
    return this.clock.now() > 0;
  }
}
`;

/** An endpoint file `depth` folders under `src/`, built with the router `routerImport` names. */
const endpointSource = (depth: number, routerImport: string) => `import { z } from 'zod';
import { HealthService } from '${'../'.repeat(depth)}health.service.js';
import router from '${routerImport}';

export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  inject: { health: HealthService },
  handler: ({ health }) => ({ ok: health.ok() }),
});
`;

// Endpoints with an output map, one of its statuses described, and a subrouter's `path`, which
// no route serves: the project's build emits their declarations as it does those of its endpoint
// files, and fails on a type it cannot name from outside the package.
const declaredSource = `import { given, router } from 'nestjs-endpoints';
import { z } from 'zod';

export const declared = router({ baseRoute: 'declared' });

export const created = declared.mutation({
  route: 'created',
  input: z.object({ name: z.string() }),
  output: z
    .discriminatedUnion('result', [
      z.object({ result: z.literal('created'), id: z.number() }),
      z.object({ result: z.literal('taken'), message: z.string() }),
    ])
    .meta({ description: 'Created, or why not' }),
  handler: ({ input }) =>
    input.name ? { result: 'created', id: 1 } : { result: 'taken', message: 'taken' },
});

export const withPath = declared.subrouter({
  context: { path: z.object({ id: z.coerce.number() }) },
});

export const viewed = withPath.query({
  route: ':id/view',
  output: z.object({ id: z.number() }),
  handler: ({ path }) => ({ id: path.id }),
});

// A router as a library exports one, with what it expects of the app, as an app lists it, and
// an endpoint that is given what it expects.
export const expecting = router({
  baseRoute: 'expecting',
  expects: { clock: given<{ now(): number }>() },
});

export const timed = expecting.query({
  route: 'at',
  output: z.object({ at: z.number() }),
  handler: ({ clock }) => ({ at: clock.now() }),
});

export const placed = expecting.register({ baseRoute: 'placed' });
`;

// The app's root router, as Getting started writes it in `src/endpoints/router.ts`.
const rootRouterSource = `import { router } from 'nestjs-endpoints';
import { Clock, HealthService, Probe } from '../health.service.js';

export default router({
  providers: [Clock, HealthService, Probe],
});
`;

// What Getting started adds to the app module. `watch` is the app's own choice: the specs turn
// it on through the environment, for the runtimes that need it. So are its clients, which only
// the specs about them ask for: every other spec has an app that declares none.
const routerImports = `import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';`;
const routerModule = `imports: [
    NestjsEndpoints.forRoot({
      router,
      watch: process.env.WATCH === 'true',
      clients: process.env.ROOT_CLIENTS
        ? () => [{ type: 'axios', outputFile: process.cwd() + '/generated/root-client.ts' }]
        : undefined,
      // Left to its default unless a spec turns it off.
      generateClientsOnStart: process.env.ON_START === 'false' ? false : undefined,
    }),
  ],`;

// `main.ts` as `nest new` writes it, but for four things. Asked to, it generates a client
// from the app with `setupCodegen`; asked to, it gives the app a global prefix. The adapter is
// this test app's. And the app listens on a free port, asks itself for each route, prints the
// statuses, and stays up only when asked to: the specs start many at once.
const mainSource = `import { NestFactory } from '@nestjs/core';
import { setupCodegen } from 'nestjs-endpoints';
import { AppModule } from './app.module.js';
${adapterSource}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new Adapter(), { logger: ['error'] });
  if (process.env.CODEGEN) {
    await setupCodegen(app, {
      clients: [{ type: 'axios', outputFile: process.cwd() + '/generated/client.ts' }],
    });
  }
  if (process.env.GLOBAL_PREFIX) {
    app.setGlobalPrefix(process.env.GLOBAL_PREFIX);
  }
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();

  const statuses: Record<string, number> = {};
  for (const route of ${JSON.stringify(ROUTES)}) {
    statuses[route] = (await fetch(url + '/' + route)).status;
  }
  console.log('statuses ' + JSON.stringify(statuses));
  if (!process.env.STAY_UP) {
    await app.close();
  }
}
await bootstrap();
`;

/** The lines in which the app reported its routes: one each time it started. */
const statusLines = (output: string) =>
  output.split('\n').filter((line) => line.startsWith('statuses '));

/** What the app last printed about its routes: those that answered 200. */
function lastServed(output: string): Served | undefined {
  const line = statusLines(output).at(-1);
  if (!line) {
    return undefined;
  }
  const statuses: Record<Route, number> = JSON.parse(line.slice('statuses '.length));
  for (const [route, status] of Object.entries(statuses)) {
    if (status !== 200 && status !== 404) {
      throw new Error(`/${route} answered ${status}`);
    }
  }
  return ROUTES.filter((route) => statuses[route] === 200);
}

// A subrouter of the root router for a folder of endpoints, which gives them a namespace in the
// generated client. Its endpoints have what the root router provides.
const routerSource = (depth: number) => `import router from '${'../'.repeat(depth)}router.js';

export default router.subrouter({ namespace: true });
`;

/** A process the specs started in the project, and what it has printed. */
export type Started = {
  output: string;
  exited: Promise<number | null>;
  /** The routes the app served when it last reported them, if it has. */
  served(): Served | undefined;
  /** How many times the app has started: it reports its routes once each time. */
  starts(): number;
  /** Stops it and everything it started, and resolves once it has ended. */
  stop(): Promise<void>;
};

/** How a run of the app ended: whether it failed, what it printed, the routes it served. */
export type Booted = { failed: boolean; output: string; served: Served | undefined };

export type NestProject = Awaited<ReturnType<typeof createNestProject>>;

/**
 * Makes the project in a temporary directory: `nest new`, then nestjs-endpoints installed and
 * set up in the app module, with its root router. It has no endpoint files yet, only
 * `src/declared.ts`.
 */
export async function createNestProject(prefix: string) {
  const directory = await createInstalledProject(prefix);

  // What the project's own scripts and config need, beyond what the package does.
  for (const name of ['@nestjs/cli', '@nestjs/testing', 'vitest']) {
    await linkPackage(directory, name);
  }

  // As the guide's own command for a script has it; `--skip-install` because the packages are
  // linked, and `--no-observe` to leave out an SDK that reports to a hosted service.
  const scaffold = path.join(directory, 'scaffold');
  const generating = run(
    process.execPath,
    [
      NEST,
      'new',
      path.basename(scaffold),
      '--skip-git',
      '--skip-install',
      '--no-observe',
      '--package-manager',
      'npm',
    ],
    { cwd: directory },
  );
  // It asks nothing of a process with no terminal.
  generating.child.stdin?.end();
  await generating;
  for (const entry of await readdir(scaffold)) {
    await rename(path.join(scaffold, entry), path.join(directory, entry));
  }
  await rm(scaffold, { recursive: true });

  /**
   * The package's `postinstall`, as a package manager runs it: in the package's directory, with
   * `INIT_CWD` the project's, and outside CI.
   */
  const postinstall = () => {
    const { CI: _, NESTJS_ENDPOINTS_SKIP_AGENT_FILES: __, ...inherited } = process.env;
    return run(process.execPath, ['postinstall.js'], {
      cwd: path.join(directory, 'node_modules/nestjs-endpoints'),
      env: { ...inherited, INIT_CWD: directory },
    });
  };
  const appModule = path.join(directory, 'src/app.module.ts');
  const scaffolded = await readFile(appModule, 'utf-8');
  const lastImport = "import { AppService } from './app.service.js';";
  if (!scaffolded.includes(lastImport) || !scaffolded.includes('imports: [],')) {
    throw new Error(`\`nest new\` no longer writes the app module this expects:\n${scaffolded}`);
  }
  await writeFile(
    appModule,
    scaffolded
      .replace(lastImport, `${lastImport}\n${routerImports}`)
      .replace('imports: [],', routerModule),
  );
  await writeFile(path.join(directory, 'src/health.service.ts'), healthServiceSource);
  await writeFile(path.join(directory, 'src/main.ts'), mainSource);
  await writeFile(path.join(directory, 'src/declared.ts'), declaredSource);

  const endpointsFolder = path.join(directory, 'src/endpoints');
  const rootRouterFile = path.join(endpointsFolder, 'router.ts');
  const writeRootRouter = async () => {
    await mkdir(endpointsFolder, { recursive: true });
    await writeFile(rootRouterFile, rootRouterSource);
  };
  await writeRootRouter();

  const endpointFile = (route: string) => path.join(endpointsFolder, `${route}.endpoint.ts`);

  /**
   * The import of the router an endpoint file in `folders` under `src/endpoints` is built with:
   * the nearest `router.ts` in its folder or above it, the root router's at the latest.
   */
  function routerImportFor(folders: string[]): string {
    let up = 0;
    while (
      up < folders.length &&
      !existsSync(path.join(endpointsFolder, ...folders.slice(0, folders.length - up), 'router.ts'))
    ) {
      up++;
    }
    return `${'../'.repeat(up) || './'}router.js`;
  }

  async function addEndpoint(route: string) {
    const folders = route.split('/').slice(0, -1);
    await mkdir(path.dirname(endpointFile(route)), { recursive: true });
    await writeFile(
      endpointFile(route),
      endpointSource(folders.length + 1, routerImportFor(folders)),
    );
  }

  /**
   * Starts `node` with `args` in the project, in a process group of its own, so that stopping
   * it also stops what it started: the Nest CLI runs the app in a child process, and so does
   * `node --watch`.
   */
  function spawnNode(args: string[], env: Record<string, string>): Started {
    // An environment that says nothing of where the app runs, but for `env`.
    const { NODE_ENV: _, CI: __, ...inherited } = process.env;
    const child = spawn(process.execPath, args, {
      cwd: directory,
      env: { ...inherited, ...env },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const signal = (name: NodeJS.Signals) => {
      try {
        process.kill(-child.pid!, name);
      } catch {
        // The group has ended.
      }
    };
    const started: Started = {
      output: '',
      // Once its output is read to the end: a process can exit before all it wrote has arrived.
      exited: new Promise<number | null>((resolve) => child.on('close', resolve)),
      served: () => lastServed(started.output),
      starts: () => statusLines(started.output).length,
      async stop() {
        signal('SIGTERM');
        const forced = setTimeout(() => signal('SIGKILL'), 5_000);
        await started.exited;
        clearTimeout(forced);
        // What the group's leader started may outlive it by a moment.
        signal('SIGKILL');
      },
    };
    child.stdout.on('data', (chunk) => (started.output += chunk));
    child.stderr.on('data', (chunk) => (started.output += chunk));
    return started;
  }

  return {
    directory,
    appModule,
    endpointFile,
    addEndpoint,

    /** Starts `node` with `args` in the project, and keeps the app up until it is stopped. */
    start: (args: string[], env: Record<string, string> = {}): Started =>
      spawnNode(args, { STAY_UP: 'true', ...env }),

    /** Runs `node` with `args` in the project to its end. */
    async runOnce(args: string[], env: Record<string, string> = {}): Promise<Booted> {
      const started = spawnNode(args, env);
      const timeout = setTimeout(() => void started.stop(), 90_000);
      try {
        const code = await started.exited;
        return { failed: code !== 0, output: started.output, served: started.served() };
      } finally {
        clearTimeout(timeout);
      }
    },

    /** The package's `postinstall`, run in the project. */
    postinstall,

    /**
     * Gives the folder `src/endpoints/<folder>` a `router.ts`, a subrouter with a namespace, and
     * has the endpoint files in it import it, as they are built with the router of their folder.
     */
    async addRouter(folder: string) {
      const file = path.join(endpointsFolder, folder, 'router.ts');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, routerSource(folder.split('/').length));
      for (const name of await readdir(path.dirname(file))) {
        if (name.endsWith('.endpoint.ts')) {
          await addEndpoint(`${folder}/${name.slice(0, -'.endpoint.ts'.length)}`);
        }
      }
    },

    /** The client the app generated when it last started with `CODEGEN` set, if it has. */
    generatedClient: () =>
      readFile(path.join(directory, 'generated/client.ts'), 'utf-8').catch(() => undefined),

    /**
     * The request functions of the client the app declares in `forRoot` when `ROOT_CLIENTS`
     * is set, its queries' and its mutations', if it was written.
     */
    async rootClient() {
      const read = (kind: string) =>
        readFile(path.join(directory, `generated/root-client/clients/${kind}.ts`), 'utf-8').catch(
          () => undefined,
        );
      const modules = [await read('queries'), await read('mutations')].filter(
        (m) => m !== undefined,
      );
      return modules.length ? modules.join('\n') : undefined;
    },

    /**
     * Every file of the project that a run of the app could add to or change: all but its
     * packages, and what the compiler writes (the build output, and the `.tsbuildinfo` an
     * incremental build keeps beside `tsconfig.build.json`). A run must leave these as they
     * were.
     */
    async files(): Promise<string[]> {
      const top = await readdir(directory);
      const nested = await Promise.all(
        top
          .filter(
            (name) => name !== 'node_modules' && name !== 'dist' && !name.endsWith('.tsbuildinfo'),
          )
          .map(async (name) =>
            (await stat(path.join(directory, name))).isDirectory()
              ? (await filesIn(path.join(directory, name))).map((file) => path.join(name, file))
              : [name],
          ),
      );
      return nested.flat().sort();
    },

    /** Only the root router and the endpoint files of `routes`, and nothing built. */
    async endpoints(...routes: Route[]) {
      await rm(endpointsFolder, { recursive: true, force: true });
      await rm(path.join(directory, 'dist'), { recursive: true, force: true });
      await rm(path.join(directory, 'generated'), { recursive: true, force: true });
      await writeRootRouter();
      for (const route of routes) {
        await addEndpoint(route);
      }
    },

    remove: () => rm(directory, { recursive: true, force: true }),
  };
}
