import { hashKey, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import React from 'react';
import {
  ApiClientProvider,
  createApiClient,
  useApiClient,
  type TenantOptions,
  type TenantOutput,
} from '../../test-app-express/generated/react-query-client';

// A query's cache key covers every part of its request: its path, query and body, and its
// headers, each request with other header values a cache entry and a request of its own.

const WAIT = { timeout: 1_000 };

/** A client whose requests are counted, by the tenant they are for. */
function countedClient() {
  const tenants: (string | null)[] = [];
  const locales: (string | null)[] = [];
  const client = createApiClient({
    baseURL: `http://localhost:${import.meta.env.VITE_WEB_API_PORT}`,
    fetch: (request, init) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/tenant') {
        tenants.push(request.headers.get('x-tenant'));
      }
      if (pathname === '/locale') {
        locales.push(request.headers.get('x-locale'));
      }
      return globalThis.fetch(request, init);
    },
  });
  return { client, tenants, locales };
}

function Providers(props: {
  queryClient: QueryClient;
  client: ReturnType<typeof createApiClient>;
  children: React.ReactNode;
}) {
  return (
    <QueryClientProvider client={props.queryClient}>
      <ApiClientProvider client={props.client}>{props.children}</ApiClientProvider>
    </QueryClientProvider>
  );
}

const keys: Record<string, unknown> = {};

function Tenant({ tenant, getter }: { tenant: string; getter?: boolean }) {
  const api = useApiClient();
  const headers = { 'x-tenant': tenant };
  const result = api.useTenant(getter ? { headers: () => headers } : { headers }, {
    query: { retry: false },
  });
  keys[tenant] = result.queryKey;
  return <div data-testid={`tenant-${tenant}`}>{result.data?.tenant ?? ''}</div>;
}

describe("a query's cache key", () => {
  test('gives each value of a header a cache entry and a request of its own', async () => {
    const queryClient = new QueryClient();
    const { client, tenants } = countedClient();
    render(
      <Providers queryClient={queryClient} client={client}>
        <Tenant tenant="acme" />
        <Tenant tenant="globex" />
      </Providers>,
    );
    await vitest.waitFor(() => {
      expect(screen.getByTestId('tenant-acme')).toHaveTextContent('acme');
      expect(screen.getByTestId('tenant-globex')).toHaveTextContent('globex');
    }, WAIT);
    expect(tenants.toSorted((a, b) => String(a).localeCompare(String(b)))).toEqual([
      'acme',
      'globex',
    ]);
    expect(queryClient.getQueryCache().findAll({ queryKey: [{ url: '/tenant' }] })).toHaveLength(2);
  });

  test('takes the values of headers given as a getter', async () => {
    const queryClient = new QueryClient();
    const { client, tenants } = countedClient();
    render(
      <Providers queryClient={queryClient} client={client}>
        <Tenant tenant="initech" getter />
        <Tenant tenant="umbrella" getter />
      </Providers>,
    );
    await vitest.waitFor(() => {
      expect(screen.getByTestId('tenant-initech')).toHaveTextContent('initech');
      expect(screen.getByTestId('tenant-umbrella')).toHaveTextContent('umbrella');
    }, WAIT);
    expect(tenants.toSorted((a, b) => String(a).localeCompare(String(b)))).toEqual([
      'initech',
      'umbrella',
    ]);
    expect(keys.initech).toEqual(client.tenant.queryKey({ headers: { 'x-tenant': 'initech' } }));
  });

  test('is the same from queryKey, queryOptions and the hook', async () => {
    const queryClient = new QueryClient();
    const { client } = countedClient();
    const request = { query: { full: true }, headers: { 'x-tenant': 'hooli', 'x-limit': 3 } };
    let fromHook: unknown;
    function Hooli() {
      const api = useApiClient();
      const result = api.useTenant(request, { query: { retry: false } });
      fromHook = result.queryKey;
      return <div data-testid="hooli">{result.data?.tenant ?? ''}</div>;
    }
    render(
      <Providers queryClient={queryClient} client={client}>
        <Hooli />
      </Providers>,
    );
    await vitest.waitFor(() => {
      expect(screen.getByTestId('hooli')).toHaveTextContent('hooli');
    }, WAIT);
    const key = client.tenant.queryKey(request);
    expect(client.tenant.queryOptions(request).queryKey).toEqual(key);
    expect(fromHook).toEqual(key);
    expect(queryClient.getQueryData(key)).toEqual({ tenant: 'hooli', limit: 3, full: true });
  });

  test("still matches a filter by the operation's URL alone", async () => {
    const queryClient = new QueryClient();
    const { client, tenants } = countedClient();
    await queryClient.fetchQuery(client.tenant.queryOptions({ headers: { 'x-tenant': 'a' } }));
    await queryClient.fetchQuery(client.tenant.queryOptions({ headers: { 'x-tenant': 'b' } }));
    expect(tenants).toEqual(['a', 'b']);
    await queryClient.refetchQueries({ queryKey: [{ url: '/tenant' }] });
    expect(tenants.toSorted((a, b) => String(a).localeCompare(String(b)))).toEqual([
      'a',
      'a',
      'b',
      'b',
    ]);
  });

  test('of a request with no header values is the key of one with none at all', () => {
    const { client } = countedClient();
    const keys = [
      client.locale.queryKey(),
      client.locale.queryKey({}),
      client.locale.queryKey({ headers: {} }),
      client.locale.queryKey({ headers: { 'x-locale': undefined } }),
    ];
    expect(new Set(keys.map((key) => hashKey(key))).size).toBe(1);
    expect(keys[0]).toEqual([{ url: '/locale' }]);
    expect(client.locale.queryKey({ headers: { 'x-locale': 'en' } })).not.toEqual(
      client.locale.queryKey({ headers: { 'x-locale': 'fr' } }),
    );
  });

  test('of a request with no header values, as a filter, matches entries of any header values', async () => {
    const queryClient = new QueryClient();
    const { client, locales } = countedClient();
    await queryClient.fetchQuery(client.locale.queryOptions({ headers: { 'x-locale': 'en' } }));
    await queryClient.fetchQuery(client.locale.queryOptions({ headers: { 'x-locale': 'fr' } }));
    await queryClient.fetchQuery(client.locale.queryOptions());
    expect(locales).toEqual(['en', 'fr', null]);
    expect(
      queryClient.getQueryCache().findAll({ queryKey: client.locale.queryKey() }),
    ).toHaveLength(3);
    await queryClient.refetchQueries({ queryKey: client.locale.queryKey() });
    expect(locales).toHaveLength(6);
  });

  test("is typed with the request's headers, and keeps the data it is cached with", () => {
    const { client } = countedClient();
    const queryClient = new QueryClient();
    type Request = Parameters<typeof client.tenant.queryKey>[0];
    expectTypeOf<{ headers: { 'x-tenant': string } }>().toExtend<Request>();
    expectTypeOf<{ headers: { 'x-tenant': number } }>().not.toExtend<Request>();
    type Key = ReturnType<typeof client.tenant.queryKey>;
    expectTypeOf<{ headers: TenantOptions['headers'] }>().toExtend<Key[number]>();
    expectTypeOf<{ headers: { 'x-tenant': number } }>().not.toExtend<Key[number]>();
    const { queryKey } = client.tenant.queryOptions({ headers: { 'x-tenant': 'a' } });
    expectTypeOf(queryKey).toExtend<Key>();
    expectTypeOf(queryClient.getQueryData(queryKey)).toEqualTypeOf<TenantOutput | undefined>();
    function Typed() {
      const api = useApiClient();
      const tenant = api.useTenant({ headers: { 'x-tenant': 'a' } });
      expectTypeOf(tenant.queryKey).toEqualTypeOf<Key>();
      const selected = api.useTenant(
        { headers: { 'x-tenant': 'a' } },
        { query: { select: (data) => data.tenant.length } },
      );
      expectTypeOf(selected.data).toEqualTypeOf<number | undefined>();
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });
});
