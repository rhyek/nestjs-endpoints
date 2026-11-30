import { API_PORT } from './ports';

// What the developer types, step by step: the files of the two apps as the journey leaves them.

/**
 * `apps/api/src/endpoints/router.ts`: the API's root router. With `library`, it lists the
 * library's, at `libraryAt` if given, and gives it the greeter it expects.
 */
export const rootRouter = ({
  library = false,
  libraryAt,
}: {
  library?: boolean;
  libraryAt?: string;
} = {}) =>
  library
    ? `import { Injectable } from '@nestjs/common';
import { router } from 'nestjs-endpoints';
import { type Greeter, sharedRouter } from 'shared-backend';

@Injectable()
class ApiGreeter implements Greeter {
  greet(name: string) {
    return 'hello, ' + name;
  }
}

export default router({
  providers: [ApiGreeter],
  context: { inject: { greeter: ApiGreeter } },
  externalRouters: [${libraryAt ? `sharedRouter.register({ baseRoute: '${libraryAt}' })` : 'sharedRouter'}],
});
`
    : `import { router } from 'nestjs-endpoints';

export default router();
`;

/**
 * `apps/api/src/app.module.ts`, once nestjs-endpoints is set up in it with the root router, and
 * with `watch` on in development where the API runs under `node --watch`.
 */
export const appModule = ({
  onStart = true,
  watch = false,
}: { onStart?: boolean; watch?: boolean } = {}) => `import path from 'node:path';
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [
    NestjsEndpoints.forRoot({
      router,
      clients: () => {
        ${onStart ? '' : "console.log('clients() was called');\n        "}const web = path.join(import.meta.dirname, '../../web/src');
        return [{ type: 'react-query', outputFile: path.join(web, 'api-client.tsx') }];
      },${onStart ? '' : '\n      generateClientsOnStart: false,'}${watch ? "\n      watch: process.env.NODE_ENV === 'development'," : ''}
    }),
  ],
})
export class AppModule {}
`;

/**
 * `libs/shared-backend/package.json`: a package of the workspace that builds to a folder of its
 * own. It has the package among its own dependencies, with a version of Zod the API does not
 * have, so the package manager gives it a copy of its own: the app then runs two.
 */
export const libraryPackage = (nestjsEndpoints: string, zod: string) =>
  JSON.stringify(
    {
      name: 'shared-backend',
      version: '0.0.1',
      private: true,
      type: 'module',
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
      scripts: {
        build: 'tsc -p tsconfig.json',
        dev: 'tsc -p tsconfig.json --watch --preserveWatchOutput',
      },
      dependencies: { 'nestjs-endpoints': `file:${nestjsEndpoints}`, zod },
      // The app's own NestJS: an endpoint's type names one of its types.
      peerDependencies: { '@nestjs/common': '^12.4.0' },
      devDependencies: { '@types/node': '^24.0.0', typescript: '^6.0.2' },
    },
    null,
    2,
  ) + '\n';

/** `libs/shared-backend/tsconfig.json`. */
export const libraryTsconfig =
  JSON.stringify(
    {
      compilerOptions: {
        module: 'nodenext',
        moduleResolution: 'nodenext',
        target: 'ES2023',
        declaration: true,
        outDir: './dist',
        rootDir: './src',
        strict: true,
        skipLibCheck: true,
        types: ['node'],
      },
      include: ['src'],
    },
    null,
    2,
  ) + '\n';

/** `libs/shared-backend/src/index.ts`: what the library gives the APIs of the monorepo. */
export const libraryIndex = `export { default as sharedRouter, type Greeter } from './endpoints/router.js';
`;

/**
 * `libs/shared-backend/src/endpoints/router.ts`: a router of endpoints the monorepo's APIs
 * share. It says what its endpoints are given, and each API says how.
 */
export const libraryRouter = `import { given, router } from 'nestjs-endpoints';

export interface Greeter {
  greet(name: string): string;
}

export default router({
  baseRoute: 'shared',
  namespace: 'shared',
  expects: { greeter: given<Greeter>() },
});
`;

/** `greetings.endpoint.ts` of the library: what the API's greeter says to each of `names`. */
export const greetingsEndpoint = (names = ['ada', 'grace']) => `import { z } from 'zod';
import sharedRouter from './router.js';

export default sharedRouter.query({
  output: z.array(z.object({ name: z.string(), text: z.string() })),
  handler: ({ greeter }) =>
    [${names.map((name) => `'${name}'`).join(', ')}].map((name) => ({ name, text: greeter.greet(name) })),
});
`;

/** An endpoint of the library the page never calls. */
export const farewellEndpoint = `import { z } from 'zod';
import sharedRouter from './router.js';

export default sharedRouter.query({
  output: z.object({ text: z.string() }),
  handler: () => ({ text: 'goodbye' }),
});
`;

/** The home page, listing what the library's endpoint greets with: `hook` is how it reaches it. */
export const greetingsHomePage = (
  hook = 'useGreetings',
) => `import { createFileRoute } from '@tanstack/react-router'
import { useApiClient } from '../api-client'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const client = useApiClient()
  const greetings = client.shared.${hook}()
  return (
    <main>
      <h1>Greetings</h1>
      <ul>
        {greetings.data?.map((greeting) => (
          <li key={greeting.name}>{greeting.text}</li>
        ))}
      </ul>
    </main>
  )
}
`;

/** A function that is no endpoint, default-exported where an endpoint would be: never called. */
export const unrelatedCode = `export default function thisIsATest() {
  console.error("shouldn't run");
}
`;

type Fruit = [name: string, color: string];
const apples: Fruit[] = [
  ['apple', 'red'],
  ['banana', 'yellow'],
  ['lime', 'green'],
];

/**
 * `fruits/list.endpoint.ts`: three fruits, each with its name and the key `color` names. Built
 * with the router `router` names: the root's, until the folder has a router of its own.
 */
export const listEndpoint = ({
  color = 'color',
  fruits = apples,
  router = '../router.js',
}: {
  color?: string;
  fruits?: Fruit[];
  router?: string;
} = {}) => `import { z } from 'zod';
import router from '${router}';

export default router.query({
  output: z.array(z.object({ name: z.string(), ${color}: z.string() })),
  handler: () => [
${fruits.map(([name, value]) => `    { name: '${name}', ${color}: '${value}' },`).join('\n')}
  ],
});
`;

/** An endpoint of the root router's folder the page never calls. */
export const healthEndpoint = `import { z } from 'zod';
import router from './router.js';

export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
`;

/** `fruits/router.ts`: a subrouter of the root's, which gives the folder a namespace. */
export const namespacedRouter = `import router from '../router.js';

export default router.subrouter({ namespace: true });
`;

/** The fruits the endpoints share, once one of them adds to the list. */
export const fruitsStore = `export const fruits = [
  { name: 'apple', color: 'red' },
  { name: 'banana', color: 'yellow' },
  { name: 'lime', color: 'green' },
];
`;

export const storedListEndpoint = `import { z } from 'zod';
import router from './router.js';
import { fruits } from './store.js';

export default router.query({
  output: z.array(z.object({ name: z.string(), color: z.string() })),
  handler: () => fruits,
});
`;

export const addEndpoint = `import { z } from 'zod';
import router from './router.js';
import { fruits } from './store.js';

export default router.mutation({
  input: z.object({ name: z.string(), color: z.string() }),
  output: z.object({ count: z.number() }),
  handler: ({ input }) => {
    fruits.push(input);
    return { count: fruits.length };
  },
});
`;

/** `apps/web/src/routes/__root.tsx`, with the generated client provided to every route. */
export const rootRoute = `import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Outlet, createRootRoute } from '@tanstack/react-router'
import { ApiClientProvider, createApiClient } from '../api-client'

const queryClient = new QueryClient()
const api = createApiClient({ baseURL: 'http://localhost:${API_PORT}' })

export const Route = createRootRoute({
  component: RootComponent,
})

function RootComponent() {
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={api}>
        <Outlet />
      </ApiClientProvider>
    </QueryClientProvider>
  )
}
`;

/** `apps/web/src/routes/index.tsx`: a home page that calls no endpoint. */
export const emptyHomePage = `import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main>
      <h1>Home</h1>
    </main>
  )
}
`;

/**
 * The home page, listing the fruits a query hook returns: `hook` is how the page reaches it
 * from the client, and `color` the key it reads.
 */
export const fruitsHomePage = ({
  hook,
  color = 'color',
}: {
  hook: string;
  color?: string;
}) => `import { createFileRoute } from '@tanstack/react-router'
import { useApiClient } from '../api-client'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const client = useApiClient()
  const fruits = client.${hook}()
  return (
    <main>
      <h1>Fruits</h1>
      <ul>
        {fruits.data?.map((fruit) => (
          <li key={fruit.name}>
            {fruit.name} is {fruit.${color}}
          </li>
        ))}
      </ul>
    </main>
  )
}
`;

/** The home page with a button that adds a fruit, then asks for the list again. */
export const addingHomePage = ({
  hook = 'fruits.useList',
  color = 'color',
}: {
  hook?: string;
  color?: string;
} = {}) => `import { createFileRoute } from '@tanstack/react-router'
import { useApiClient } from '../api-client'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const client = useApiClient()
  const fruits = client.${hook}()
  const add = client.fruits.useAdd({
    mutation: { onSuccess: () => fruits.refetch() },
  })
  return (
    <main>
      <h1>Fruits</h1>
      <ul>
        {fruits.data?.map((fruit) => (
          <li key={fruit.name}>
            {fruit.name} is {fruit.color}
          </li>
        ))}
      </ul>
      <button
        onClick={() => add.mutate({ body: { name: 'mango', ${color}: 'orange' } })}
      >
        Add a mango
      </button>
    </main>
  )
}
`;

/**
 * The Vite config the journey runs the web app's dev server with: the project's own, and a plugin
 * that logs what the dev server sees, for a failure to show: each event of its watcher, each hot
 * update, and each update or reload it sends the page. A `.mjs` file, which the web app's type
 * check leaves out.
 */
export const journeyViteConfig = `import { mergeConfig } from 'vite'
import project from './vite.config.ts'

const shown = (file) => file.replace(process.cwd() + '/', '')

/** @type {import('vite').Plugin} */
const journeyLog = {
  name: 'journey-log',
  configureServer(server) {
    server.watcher.on('all', (event, file) => {
      console.log(\`[journey-watch] \${Date.now()} \${event} \${shown(file)}\`)
    })
    const hot = server.environments.client.hot
    const send = hot.send.bind(hot)
    hot.send = (...args) => {
      const [payload] = args
      if (payload && typeof payload === 'object' && (payload.type === 'update' || payload.type === 'full-reload')) {
        console.log(\`[journey-ws] \${Date.now()} \${JSON.stringify(payload)}\`)
      }
      return send(...args)
    }
  },
  hotUpdate({ type, file, modules }) {
    console.log(
      \`[journey-hmr] \${Date.now()} \${this.environment.name} \${type} \${shown(file)} modules=\${modules.map((mod) => mod.id).join(',')}\`,
    )
  },
}

export default mergeConfig(project, { plugins: [journeyLog] })
`;
