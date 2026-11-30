import { createFileSystem } from 'typescript/fs';
import { API } from 'typescript/sync';
import { describe, expect, test } from 'vitest';
import { documentOfDescriptors } from '../../../test/client-source';
import type { EndpointDescriptor } from '../../descriptors';
import { reactQueryKinds } from './operation-kind';
import { buildWrapperSource, type ReactLayer, type Transport, type TreeImports } from './wrapper';

/** A minimal descriptor for the wrapper builder. */
function descriptor(
  fields: Pick<EndpointDescriptor, 'operationId' | 'kind' | 'method' | 'url'> &
    Partial<EndpointDescriptor>,
): EndpointDescriptor {
  return {
    pathParams: [],
    namespaceChain: [],
    tags: [],
    status: 200,
    ...fields,
  };
}

const descriptors = [
  descriptor({
    operationId: 'Greet',
    kind: 'query',
    method: 'post',
    url: '/greet',
    input: {
      json: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
      components: {},
    },
  }),
  descriptor({
    operationId: 'ArticlesLatest',
    kind: 'query',
    method: 'post',
    url: '/articles/latest',
  }),
  descriptor({
    operationId: 'AuthLogin',
    kind: 'mutation',
    method: 'post',
    url: '/auth/login',
    input: { json: { type: 'object' }, components: {} },
  }),
  descriptor({
    operationId: 'AuthLogout',
    kind: 'mutation',
    method: 'post',
    url: '/auth/logout',
  }),
  descriptor({
    operationId: 'UserAdminList',
    kind: 'query',
    method: 'get',
    url: '/user-admin/list',
    namespaceChain: ['user-admin'],
  }),
];

const imports: TreeImports = {
  clients: { query: './c/clients/queries', mutation: './c/clients/mutations' },
  hooks: { query: './c/hooks/queries', mutation: './c/hooks/mutations' },
  types: './c/types',
  runtime: './c/.kubb/client',
  kindRuntimes: { query: './c/query-client', mutation: './c/mutation-client' },
  transport: './c/transport',
  transportRuntime: './c/fetch-runtime',
  binding: './c/binding',
  schemas: './c/schemas',
  context: './c/context',
};

/**
 * The wrapper of `descriptors`, whose operations are as their endpoints declare them: a React
 * Query one with `react` (each operation with the helpers its kind gets, and the request schemas
 * `requestSchemaNames` names), otherwise a fetch or axios one. `taken` names the app's types.
 */
function wrapper(
  of: readonly EndpointDescriptor[],
  options: {
    transport?: Transport;
    react?: Partial<ReactLayer>;
    taken?: string[];
  } = {},
): string {
  const document = documentOfDescriptors(of);
  const { transport = 'fetch', taken = [] } = options;
  return buildWrapperSource({
    transport,
    descriptors: of,
    document,
    kinds: new Set(of.map((d) => d.kind)),
    imports: { ...imports, transportRuntime: `./c/${transport}-runtime` },
    taken: (name) => taken.includes(name),
    tagDescriptions: {},
    react: options.react && {
      helperKinds: reactQueryKinds(of, undefined, document).helperKinds,
      requestSchemaNames: new Set(),
      ...options.react,
    },
  });
}

const source = wrapper(descriptors, {
  react: { requestSchemaNames: new Set(['greet', 'authLogin']) },
});

/** The expression the wrapper assigns to `key`, up to the end of its line. */
const entry = (key: string, of = source) => new RegExp(`^\\s*${key}: (.*),$`, 'm').exec(of)?.[1];

/** TypeScript's syntax errors in `source`, parsed as a `.tsx` file. */
function syntaxErrors(source: string): string[] {
  const config = '/virtual/tsconfig.json';
  const file = '/virtual/react-query-client.tsx';
  const api = new API();
  const fileSystem = createFileSystem([
    [config, JSON.stringify({ compilerOptions: { jsx: 'preserve' }, files: [file] })],
    [file, source],
  ]);
  try {
    const snapshot = api.createSnapshot({ fileSystem, openProjects: [config] });
    const { program } = snapshot.getConfiguredProject(config)!;
    return program.getSyntacticDiagnostics(file).map((d) => d.text);
  } finally {
    api.close();
  }
}

describe('a React Query wrapper', () => {
  test("binds each operation to the client of its kind, with its kind's helpers", () => {
    expect(entry('articlesLatest')).toBe(
      '_bind.operation(_ops.articlesLatest, _query, { queryKey: _hooks.articlesLatestQueryKey, queryOptions: _bind.options(_hooks.articlesLatestQueryOptions, _query, 0) })',
    );
    expect(entry('authLogin')).toBe(
      '_bind.operation(_ops.authLogin, _mutation, { mutationKey: _hooks.authLoginMutationKey, mutationOptions: _bind.options(_hooks.authLoginMutationOptions, _mutation, 0), schemas: _schemas.authLogin })',
    );
    expect(entry('greet')).toContain(
      'queryOptions: _bind.options(_hooks.greetQueryOptions, _query, 1)',
    );
    expect(source).toContain('  const _query = _bind.forQuery(_client);\n');
    expect(source).toContain('  const _mutation = _bind.forMutation(_client);\n');
  });

  test('binds each hook to its client in React context, a query hook after its request', () => {
    expect(entry('useGreet')).toBe('_context.bindHook(_hooks.useGreet, 1, _bind.forQuery)');
    expect(entry('useArticlesLatest')).toBe(
      '_context.bindHook(_hooks.useArticlesLatest, 0, _bind.forQuery)',
    );
    expect(entry('useAuthLogin')).toBe(
      '_context.bindHook(_hooks.useAuthLogin, 0, _bind.forMutation)',
    );
    expect(source).toContain('[_context.CLIENT_CONTEXT]: _ctx');
    expect(source).toContain('interceptors: _client.interceptors');
  });

  test('an operation Kubb gives no helpers keeps only its call, and has no hook', () => {
    const ping = descriptor({ operationId: 'Ping', kind: 'query', method: 'get', url: '/ping' });
    const none = wrapper([ping], { react: { helperKinds: new Map() } });
    expect(entry('ping', none)).toBe('_bind.client(_ops.ping, _query)');
    expect(none).not.toContain('usePing');
    // No module of hooks, which Kubb then doesn't write.
    expect(none).not.toContain('/hooks/');
  });

  test('imports the request schemas only when an operation has some', () => {
    expect(source).toContain("import * as _schemas from './c/schemas';");
    expect(wrapper(descriptors, { react: {} })).not.toContain('_schemas');
  });

  test('parses', () => {
    expect(syntaxErrors(source)).toEqual([]);
  });
});

describe.each<Transport>(['fetch', 'axios'])('a %s wrapper', (transport) => {
  const plain = wrapper(descriptors, { transport });

  test('binds each operation to the client of its kind', () => {
    expect(entry('greet', plain)).toBe('_bind.client(_ops.greet, _query)');
    expect(entry('authLogin', plain)).toBe('_bind.client(_ops.authLogin, _mutation)');
    expect(plain).toContain(`from './c/${transport}-runtime';`);
    expect(plain).not.toContain('_hooks');
  });

  test('declares the client of a kind only when it has operations of that kind', () => {
    const queries = wrapper([descriptors[0]], { transport });
    expect(queries).toContain('const _query = ');
    expect(queries).not.toContain('_mutation');
    expect(queries).not.toContain('/clients/mutations');
  });

  test('parses', () => {
    expect(syntaxErrors(plain)).toEqual([]);
  });
});

test('the axios wrapper has its instance at its root', () => {
  const axios = wrapper(descriptors, { transport: 'axios' });
  expect(axios).toContain('const { client: _client, axios: _axios } = _clientFor(config);');
  expect(axios).toContain('axios: _axios');
});

test.each([undefined, {}])(
  'for an app with no endpoints, refers to none of the modules Kubb then leaves out (react: %o)',
  (react) => {
    const empty = wrapper([], { react });
    expect(empty).not.toMatch(/\/clients\/|\/hooks\/|\/types'|\/binding'|_bind/);
    expect(empty).not.toContain('_query');
    expect(syntaxErrors(empty)).toEqual([]);
  },
);

test('exports each of its own names that no type of the app has', () => {
  const names = [
    'isResponseError',
    'ResponseError',
    'ConnectionError',
    'isConnectionError',
    'ApiClientConfig',
    'QueryRetry',
    'QueryOperationOptions',
    'MutationOperationOptions',
    'RequestSchema',
    'ApiClient',
  ];
  const exported = (of: string) =>
    names.filter((name) =>
      new RegExp(`export (type )?\\{[^}]*\\b${name}\\b[^}]*\\}|export type ${name} =`).test(of),
    );
  expect(exported(source)).toEqual(names);
  expect(exported(wrapper(descriptors, { react: {}, taken: names }))).toEqual([]);
  // The client's type is still what its hook and its provider take.
  expect(wrapper(descriptors, { react: {}, taken: ['ApiClient'] })).toContain(
    'export const useApiClient = (): ReturnType<typeof createApiClient> => {',
  );
});
