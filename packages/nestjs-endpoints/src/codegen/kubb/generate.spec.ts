import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { adapterOas } from '@kubb/adapter-oas';
import { createKubb } from '@kubb/core';
import { addGenerator, defineExtension, defineGenerator } from '@kubb/kit';
import { HttpCode, type Type } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { clientSourceOf } from '../../../test/client-source';
import { shapes } from '../../../test/endpoint-shapes';
import { router } from '../../endpoint-router';
import { generateClient, generateReactQueryClient, type ReactQueryPluginOptions } from './generate';
import { reactQueryKinds } from './operation-kind';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'nestjs-endpoints-generate-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

// Builds the spec's endpoints, each set up as it is built: the router itself is never loaded.
const r = router();

/** The hooks of a React Query client's folder, `folder`: its queries' and its mutations'. */
async function hooksOf(folder: string): Promise<string> {
  const read = (kind: string) =>
    readFile(path.join(folder, 'hooks', `${kind}.ts`), 'utf8').catch(() => '');
  return (await read('queries')) + (await read('mutations'));
}

/** An endpoint that answers a string, at `route`, made by the builder of `kind`. */
function endpoint(
  route: string,
  kind: 'query' | 'mutation',
  method: 'get' | 'post' = 'post',
): Type {
  const options = { route, method, output: z.string(), handler: () => '' };
  return kind === 'query' ? r.query(options) : r.mutation(options);
}

test("the hooks, their options and customOptions' hook options follow each operation's builder, not its method", async () => {
  // A POST query and a GET mutation: the kind the method alone would give
  // each is the other one. A user override with a string pattern, which
  // `@kubb/core` reads as a regular expression and the plugin's hook options
  // compare with `===`, turns the third one's query off in both.
  const source = await clientSourceOf([
    endpoint('/items/list', 'query', 'post'),
    endpoint('/items/remove', 'mutation', 'get'),
    endpoint('/items/count', 'query', 'post'),
  ]);
  const outputFile = path.join(dir, 'client.tsx');
  await generateReactQueryClient({
    ...source,
    outputFile,
    options: {
      customOptions: { importPath: './custom-hook-options' },
      override: [
        {
          type: 'operationId',
          pattern: '^ItemsCount$',
          options: { query: false },
        },
      ],
    },
    hash: 'x',
  });
  const read = (file: string) => readFile(path.join(dir, file), 'utf8');

  // A module per plugin and kind, and no directory of files per operation, beside the package's
  // fixed modules. `customOptions` adds its two: the user's module where its `importPath` names
  // it, from the folder, and the type of its hook options beside the hooks.
  expect((await readdir(path.join(dir, 'client'))).sort()).toEqual([
    '.kubb',
    'binding.ts',
    'clients',
    'context.ts',
    'custom-hook-options.ts',
    'fetch-runtime.ts',
    'hooks',
    'mutation-client.ts',
    'query-client.ts',
    'schemas.ts',
    'transport.ts',
    'types.ts',
  ]);
  expect((await readdir(path.join(dir, 'client', 'hooks'))).sort()).toEqual([
    'HookOptions.ts',
    'mutations.ts',
    'queries.ts',
  ]);

  const hooks = (await read('client/hooks/queries.ts')) + (await read('client/hooks/mutations.ts'));
  expect(hooks).toContain('export function useItemsList');
  expect(hooks).toContain('useQuery(');
  expect(hooks).toContain('export function useItemsRemove');
  expect(hooks).toContain('useMutation<');
  expect(hooks).not.toMatch(/itemsCount|ItemsCount/);

  const hookOptions = await read('client/hooks/HookOptions.ts');
  expect(hookOptions).toContain('itemsListQueryOptions');
  expect(hookOptions).toContain('itemsRemoveMutationOptions');
  expect(hookOptions).not.toContain('itemsListMutationOptions');
  expect(hookOptions).not.toContain('itemsRemoveQueryOptions');
  expect(hookOptions).not.toMatch(/itemsCount/i);

  // The wrapper refers to the helpers Kubb generated, and no others.
  expect(await read('client.tsx')).toContain('itemsCount: _bind.client(_ops.itemsCount, _query),');
}, 60_000);

// The wrapper refers only to the helpers `reactQueryKinds` says Kubb writes, so Kubb's filters
// must see each operation of the document as `reactQueryKinds` sees its descriptor.
test.each<[string, NonNullable<ReactQueryPluginOptions['exclude']>[number]]>([
  ['tag', { type: 'tag', pattern: '^public$' }],
  ['path', { type: 'path', pattern: '^/auth' }],
  ['method', { type: 'method', pattern: 'put' }],
  ['contentType', { type: 'contentType', pattern: 'application/json' }],
  ['operationId', { type: 'operationId', pattern: '^Find$' }],
  ['extension', { type: 'extension', key: 'x-endpoint-kind', value: 'mutation' }],
])(
  "Kubb's filters by %s see each operation as `reactQueryKinds` does",
  async (_, filter) => {
    const input = z.object({ name: z.string() });
    const source = await clientSourceOf([
      r.query({ route: '/greet', method: 'get', tags: ['public'], handler: () => '' }),
      r.mutation({ route: '/auth/login', input, handler: () => '' }),
      r.mutation({ route: '/upload', method: 'put', input, handler: () => '' }),
      r.query({ route: '/find', handler: () => '' }),
    ]);
    const options = { exclude: [filter] };
    await generateReactQueryClient({
      ...source,
      outputFile: path.join(dir, 'client.tsx'),
      options,
      hash: 'x',
    });

    const hooks = await hooksOf(path.join(dir, 'client'));
    const generated = [...hooks.matchAll(/export function use(\w+)\b/g)].map(([, name]) => name);
    const expected = [
      ...reactQueryKinds(source.descriptors, options, source.document).helperKinds.keys(),
    ];
    expect(expected.length).toBeLessThan(source.descriptors.length);
    expect(generated.sort()).toEqual(expected.sort());
  },
  60_000,
);

test('a React Query client binds the request argument of a hook whose request is its headers or its query', async () => {
  const source = await clientSourceOf([
    r.query({ route: '/me', headers: z.object({ 'x-trace': z.string() }), handler: () => '' }),
    r.query({
      route: '/near',
      query: z.object({ city: z.string().optional() }),
      handler: () => '',
    }),
  ]);
  await generateReactQueryClient({
    ...source,
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const wrapper = await readFile(path.join(dir, 'client.tsx'), 'utf8');

  const hooks = await hooksOf(path.join(dir, 'client'));

  expect(wrapper).toContain(`useNear: _context.bindHook(_hooks.useNear, 1, _bind.forQuery)`);
  expect(wrapper).toContain(`queryOptions: _bind.options(_hooks.nearQueryOptions, _query, 1)`);
  expect(wrapper).toContain(`useMe: _context.bindHook(_hooks.useMe, 1, _bind.forQuery)`);
  expect(wrapper).toContain(`queryOptions: _bind.options(_hooks.meQueryOptions, _query, 1)`);
  // A header is in the query key Kubb builds, which the hook and the query options share.
  expect(hooks).toMatch(/^export const meQueryKey = .*\[\{ headers \}\]/m);
  expect(hooks).not.toMatch(/^export const nearQueryKey = .*\[\{ headers \}\]/m);
}, 60_000);

test('writes the request functions and the hooks of each kind in a module of their own, each typed by its kind', async () => {
  // A query and a mutation with no request: the same request type, the kind apart.
  const source = await clientSourceOf([
    r.query({ route: '/ping', handler: () => null }),
    r.mutation({ route: '/purge', handler: () => null }),
  ]);
  await generateReactQueryClient({
    ...source,
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const read = (file: string) => readFile(path.join(dir, 'client', file), 'utf8');
  const [queries, mutations] = [
    await read('clients/queries.ts'),
    await read('clients/mutations.ts'),
  ];
  expect(queries).toMatch(/^export function ping</m);
  expect(queries).not.toMatch(/function purge/);
  expect(queries).toContain(`from '../query-client'`);
  expect(mutations).toMatch(/^export function purge</m);
  expect(mutations).not.toMatch(/function ping/);
  expect(mutations).toContain(`from '../mutation-client'`);
  const [queryHooks, mutationHooks] = [
    await read('hooks/queries.ts'),
    await read('hooks/mutations.ts'),
  ];
  expect(queryHooks).toMatch(/^export function usePing</m);
  expect(queryHooks).toContain(`from '../query-client'`);
  expect(mutationHooks).toMatch(/^export function usePurge</m);
  expect(mutationHooks).toContain(`from '../mutation-client'`);
  // The runtime module of each kind, beside Kubb's.
  expect(await read('query-client.ts')).toContain(`export * from './.kubb/client'`);
  expect(await read('mutation-client.ts')).toContain(`export * from './.kubb/client'`);
}, 60_000);

test('a client of queries alone imports no module of mutations', async () => {
  const source = await clientSourceOf([r.query({ route: '/ping', handler: () => null })]);
  await generateClient({
    transport: 'fetch',
    ...source,
    outputFile: path.join(dir, 'client.ts'),
    hash: 'x',
  });
  const wrapper = await readFile(path.join(dir, 'client.ts'), 'utf8');
  expect(wrapper).toContain(`import * as _ops_query from './client/clients/queries';`);
  expect(wrapper).not.toContain('mutations');
}, 60_000);

test('a React Query client keeps its React context in a module of its own', async () => {
  await generateReactQueryClient({
    ...(await clientSourceOf([endpoint('/list', 'query')])),
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const context = await readFile(path.join(dir, 'client', 'context.ts'), 'utf8');
  expect(context).toMatch(/^\/\*\*\n \* Generated by nestjs-endpoints — do not edit manually\./);
  expect(context).toMatch(/^import \* as React from 'react';?$/m);
  expect(context).not.toMatch(/axios/i);
  expect(context).toMatch(/^import type \{ ClientInstance \} from '\.\/\.kubb\/client';?$/m);
  expect(context).toContain('export type ApiClientContextValue = { client: ClientInstance };');
  expect(context).toContain(
    'export const ApiClientContext = React.createContext<ApiClientContextValue | null>(null);',
  );
  expect(context).toContain(
    "export const CLIENT_CONTEXT: unique symbol = Symbol('nestjs-endpoints:client-ctx');",
  );
  expect(await readFile(path.join(dir, 'client.tsx'), 'utf8')).toContain(
    `import * as _context from './client/context';`,
  );
}, 60_000);

// A front end's dev server reloads the modules whose files were written. One that is written
// with what it already held would be reloaded for nothing, and the React context among them
// would be made again under a page that still renders the provider of the one before.
describe('a client generated again, into the folder it is in', () => {
  const list = endpoint('/list', 'query');
  const count = endpoint('/count', 'query');

  const outputFile = () => path.join(dir, 'client.tsx');
  const generate = async (endpoints: Type[], hash: string) =>
    generateReactQueryClient({
      ...(await clientSourceOf(endpoints)),
      outputFile: outputFile(),
      hash,
    });

  /** Every file of the client, by its path from the folder, with when it was written. */
  async function written(): Promise<Record<string, number>> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const files: Record<string, number> = {};
    for (const entry of entries.filter((e) => e.isFile())) {
      const file = path.join(entry.parentPath, entry.name);
      files[path.relative(dir, file)] = (await stat(file)).mtimeMs;
    }
    return files;
  }

  /** Long enough for a file written again to have a later time. */
  const later = () => new Promise((resolve) => setTimeout(resolve, 20));

  test('rewrites the files that changed, and leaves the others as they were', async () => {
    await generate([list], 'one');
    const first = await written();
    await later();

    await generate([list, count], 'two');

    const second = await written();
    const changed = Object.keys(second).filter((file) => second[file] !== first[file]);
    expect(changed.sort()).toEqual([
      'client.tsx',
      'client/clients/queries.ts',
      'client/hooks/queries.ts',
      'client/types.ts',
    ]);
    expect(Object.keys(second).sort()).toEqual(Object.keys(first).sort());
    expect(Object.keys(second)).toContain('client/context.ts');
    expect(Object.keys(second)).toContain('client/.kubb/client.ts');
  }, 60_000);

  test('removes the files it no longer writes', async () => {
    await generate([list], 'one');
    expect(Object.keys(await written())).toContain('client/hooks/queries.ts');

    await generate([], 'two');

    const files = Object.keys(await written());
    for (const gone of [
      'client/clients/queries.ts',
      'client/hooks/queries.ts',
      'client/types.ts',
    ]) {
      expect(files).not.toContain(gone);
    }
    expect(files).toContain('client/context.ts');
    expect(files).toContain('client/.kubb/client.ts');
  }, 60_000);

  test('keeps what it wrote when its `outputFile` is relative to the working directory', async () => {
    const relative = path.relative(process.cwd(), outputFile());
    const source = await clientSourceOf([list]);
    const build = () =>
      generateReactQueryClient({
        ...source,
        outputFile: relative,
        hash: 'one',
      });
    await build();
    const first = Object.keys(await written());

    await build();

    expect(first).toContain('client/hooks/queries.ts');
    expect(Object.keys(await written())).toEqual(first);
  }, 60_000);

  test('as another kind of client, removes what only the first kind has', async () => {
    await generate([list], 'one');

    await generateClient({
      transport: 'axios',
      ...(await clientSourceOf([list])),
      outputFile: outputFile(),
      hash: 'two',
    });

    const files = Object.keys(await written());
    for (const gone of ['client/context.ts', 'client/hooks/queries.ts', 'client/schemas.ts']) {
      expect(files).not.toContain(gone);
    }
    expect(files).toContain('client/clients/queries.ts');
  }, 60_000);
});

// Each option makes Kubb write modules of its own, which a build must not take for what an
// earlier build left.
describe('a React Query client with options of its own, generated again', () => {
  const list = endpoint('/list', 'query');
  const create = endpoint('/create', 'mutation');

  /** Every file of the client, by its path from the folder. */
  async function files(): Promise<string[]> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries
      .filter((e) => e.isFile())
      .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
      .sort();
  }

  /** The relative imports of the client's files that name no file it has. */
  async function missingImports(): Promise<string[]> {
    const missing: string[] = [];
    for (const file of await files()) {
      const source = await readFile(path.join(dir, file), 'utf8');
      for (const [, specifier] of source.matchAll(/from '(\.[^']*)'/g)) {
        const target = path.join(path.dirname(path.join(dir, file)), specifier);
        const found = await Promise.all(
          ['', '.ts', '.tsx'].map((extension) =>
            stat(target + extension).then(
              (s) => s.isFile(),
              () => false,
            ),
          ),
        );
        if (!found.includes(true)) {
          missing.push(`${file}: ${specifier}`);
        }
      }
    }
    return missing;
  }

  test.each<[string, ReactQueryPluginOptions]>([
    ['infinite', { infinite: {} }],
    ['suspense', { suspense: {} }],
    ['customOptions', { customOptions: { importPath: './custom-hook-options' } }],
    ['mutation off', { mutation: false }],
  ])(
    'with %s, keeps every file it writes',
    async (_, options) => {
      const source = await clientSourceOf([list, create]);
      const generate = (hash: string) =>
        generateReactQueryClient({
          ...source,
          outputFile: path.join(dir, 'client.tsx'),
          options,
          hash,
        });

      await generate('one');
      const first = await files();
      expect(await missingImports()).toEqual([]);

      await generate('two');

      expect(await files()).toEqual(first);
      expect(await missingImports()).toEqual([]);
    },
    60_000,
  );

  test('writes nothing for a module `customOptions` names by package, which the hooks import', async () => {
    const source = await clientSourceOf([list, create]);
    const generate = (hash: string) =>
      generateReactQueryClient({
        ...source,
        outputFile: path.join(dir, 'client.tsx'),
        options: { customOptions: { importPath: 'my-pkg/options' } },
        hash,
      });

    await generate('one');
    const first = await files();
    await generate('two');

    expect(await files()).toEqual(first);
    expect(first.filter((file) => file.includes('my-pkg'))).toEqual([]);
    expect(await readdir(path.join(dir, 'client', 'hooks'))).not.toContain('my-pkg');
    expect(await readFile(path.join(dir, 'client', 'hooks', 'queries.ts'), 'utf8')).toContain(
      "from 'my-pkg/options'",
    );
  }, 60_000);

  test('keeps what the user wrote in the module `customOptions` names', async () => {
    const source = await clientSourceOf([list]);
    const generate = (hash: string) =>
      generateReactQueryClient({
        ...source,
        outputFile: path.join(dir, 'client.tsx'),
        options: { customOptions: { importPath: './custom-hook-options' } },
        hash,
      });
    const custom = path.join(dir, 'client', 'custom-hook-options.ts');

    await generate('one');
    const filled = (await readFile(custom, 'utf8')).replace('// TODO', '// Filled in. TODO');
    await writeFile(custom, filled);
    await generate('two');

    expect(await readFile(custom, 'utf8')).toBe(filled);
  }, 60_000);
});

// A client's build holds nothing once it is done: the app keeps running after it. Kubb's
// `build()` runs `safeBuild()`, which disposes of the build's driver itself, whether a plugin
// failed or not; one that fails as it starts leaves no driver to dispose of.
describe("Kubb's build", () => {
  const failsToStart = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-fails-to-start' },
    setup() {
      throw new Error('a plugin failed');
    },
  })({});
  const failsAsItRuns = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-fails-as-it-runs' },
    setup(options) {
      addGenerator(
        defineGenerator({
          name: 'fails',
          operation() {
            throw new Error('a generator failed');
          },
        }),
      );
      return options;
    },
  })({});
  const list = endpoint('/list', 'query');

  test.each([
    ['succeeds', []],
    ['fails as a plugin starts', [failsToStart]],
    ['fails as a plugin runs', [failsAsItRuns]],
  ])('releases what it holds when it %s', async (_, plugins) => {
    const kubb = createKubb({
      root: dir,
      input: (await clientSourceOf([list])).document,
      adapter: adapterOas({ validate: false }),
      output: { path: path.join(dir, 'out'), clean: false, format: false, lint: false },
      plugins,
    });
    const failure = await kubb.build().then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure === undefined).toBe(plugins.length === 0);
    expect(() => kubb.driver).toThrow('setup() must be called before accessing driver');
  });
});

test('names each type of an operation apart from a shared schema of the same name, which keeps its own', async () => {
  const source = await clientSourceOf(shapes.collidingNames() as Type[]);
  await generateReactQueryClient({
    ...source,
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const types = await readFile(path.join(dir, 'client', 'types.ts'), 'utf8');
  /** The declaration of `name`, from its `=` up to the next declaration. */
  const declared = (name: string) =>
    types.match(new RegExp(`^export type ${name} = ([\\s\\S]*?)\\n\\n`, 'm'))?.[1];

  for (const id of ['MemoRequestBody', 'DigestResponseBody', 'ScopeHeaders', 'ProbeOutput']) {
    expect(declared(id)).toBe(`{\n  of${id}: string;\n}`);
  }
  expect(declared('MemoRequestBody2')).toBe(`Omit<NonNullable<MemoInput>, 'id'>`);
  expect(declared('DigestResponseBody2')).toBe(`Omit<NonNullable<DigestOutput>, 'secret'>`);
  expect(declared('ScopeHeaders2')).toBe(`{\n  'x-scope': string;\n}`);
  expect(declared('ProbeOutput2')).toBe('void');
  // The operation's request is typed with its own.
  expect(declared('ScopeOptions')).toContain('headers: ScopeHeaders2;');
}, 60_000);

test("types an operation's request schemas with the options type Kubb names, beside a shared schema of that name", async () => {
  const TenantOptions = z.object({ plan: z.string() }).meta({ id: 'TenantOptions' });
  const source = await clientSourceOf([
    r.query({
      route: '/tenant',
      query: z.object({ full: z.boolean().optional() }),
      output: TenantOptions,
      handler: () => ({ plan: 'free' }),
    }),
  ]);
  await generateReactQueryClient({
    ...source,
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const types = await readFile(path.join(dir, 'client', 'types.ts'), 'utf8');
  const schemas = await readFile(path.join(dir, 'client', 'schemas.ts'), 'utf8');

  expect(types).toMatch(/^export type TenantOptions2 = \{\n {2}body\?: never;/m);
  expect(schemas).toContain(`import type { TenantOptions2 } from './types';`);
  expect(schemas).toContain(
    `export const tenant: { query: RequestSchema<NonNullable<TenantOptions2['query']>> } =`,
  );
}, 60_000);

test("names the response of an endpoint's success status as its output, whatever the status", async () => {
  const source = await clientSourceOf([
    r.mutation({
      route: '/created',
      output: z.object({ id: z.number() }),
      decorators: [HttpCode(201)],
      handler: () => ({ id: 1 }),
    }),
    r.mutation({
      route: '/accepted',
      decorators: [HttpCode(202)],
      handler: () => null,
    }),
    r.query({
      route: '/gone/:id',
      method: 'head',
      decorators: [HttpCode(204)],
      handler: () => undefined,
    }),
  ]);
  await generateClient({
    transport: 'fetch',
    ...source,
    outputFile: path.join(dir, 'client.ts'),
    hash: 'x',
  });
  const types = await readFile(path.join(dir, 'client', 'types.ts'), 'utf8');

  expect(types).toContain(`export type CreatedResponses = {\n  '201': CreatedOutput;\n}`);
  expect(types).not.toContain('CreatedStatus201');
  expect(types).toContain('export type AcceptedOutput = unknown\n');
  expect(types).toContain(`export type AcceptedResponses = {\n  '202': AcceptedOutput;\n}`);
  expect(types).toContain(`export type GoneResponses = {\n  '204': GoneOutput;\n}`);
  expect(types).toContain('export type GoneOutput = void\n');
}, 60_000);

test('a React Query client of an app with no endpoints has its request schemas module', async () => {
  await generateReactQueryClient({
    ...(await clientSourceOf([])),
    outputFile: path.join(dir, 'client.tsx'),
    hash: 'x',
  });
  const wrapper = await readFile(path.join(dir, 'client.tsx'), 'utf8');
  const schemas = await readFile(path.join(dir, 'client', 'schemas.ts'), 'utf8');

  expect(wrapper).toContain(`export type { RequestSchema } from './client/schemas';`);
  expect(schemas).toContain('export type RequestSchema<T> = {');
}, 60_000);

test('fails naming the hook whose file a resolver of the options names after no operation', async () => {
  const source = await clientSourceOf([endpoint('/items/list', 'query')]);
  const failure = await generateReactQueryClient({
    ...source,
    outputFile: path.join(dir, 'client.tsx'),
    options: {
      resolver: { file: { baseName: ({ name, extname }) => `hook-${name}${extname}` } },
    },
    hash: 'x',
  }).catch((error: unknown) => error);

  // Kubb's build throws an `AggregateError` of its plugins' errors, which the app reports.
  expect(failure).toBeInstanceOf(AggregateError);
  expect((failure as AggregateError).errors.map((error: Error) => error.message)).toContainEqual(
    expect.stringContaining(
      'the React Query plugin names the file of a hook `hook-useItemsList.ts`, which is named after none of the operations of the client',
    ),
  );
}, 60_000);
