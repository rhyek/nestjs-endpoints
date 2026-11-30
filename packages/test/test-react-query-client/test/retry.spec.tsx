import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import React from 'react';
import {
  ApiClientProvider,
  createApiClient,
  useApiClient,
} from '../../test-app-express/generated/react-query-client';

// A query hook's `client` option takes Kubb's `retry` for its requests, as a call does, over the
// client's own; a mutation hook's requests are sent once. `flaky/read` (a query) and
// `flaky/write` (a mutation) answer `503` the first `failures` times a key asks. TanStack Query's
// own retries are off, so each request a hook makes is the client's.

const WAIT = { timeout: 1_000 };
const now = { delay: () => 0 };

function Read(props: { id: string; retry?: { limit: number; delay: () => number } | false }) {
  const api = useApiClient();
  const read = api.useFlakyRead(
    { body: { key: props.id, failures: 1 } },
    { query: { retry: false }, client: { retry: props.retry } },
  );
  const shown = read.isError ? 'failed' : String(read.data?.attempts ?? '');
  return <div data-testid={props.id}>{shown}</div>;
}

function Write(props: { id: string }) {
  const api = useApiClient();
  const write = api.useFlakyWrite({ mutation: { retry: false } });
  React.useEffect(() => {
    write.mutate({ body: { key: props.id, failures: 1 } });
    // Once, as the component mounts.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const shown = write.isError ? 'failed' : String(write.data?.attempts ?? '');
  return <div data-testid={props.id}>{shown}</div>;
}

function renderWith(client: ReturnType<typeof createApiClient>, node: React.ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApiClientProvider client={client}>{node}</ApiClientProvider>
    </QueryClientProvider>,
  );
}

const baseURL = `http://localhost:${import.meta.env.VITE_WEB_API_PORT}`;

describe("what a hook and its operation's options take", () => {
  test('is a `retry` without `methods` for a query, and no `retry` for a mutation', () => {
    function Typed() {
      const api = useApiClient();
      type QueryHook = NonNullable<Parameters<typeof api.useFlakyRead>[1]>;
      type Retries = [
        NonNullable<NonNullable<QueryHook['client']>['retry']>,
        NonNullable<NonNullable<Parameters<typeof api.flakyRead.queryOptions>[1]>['retry']>,
        NonNullable<Parameters<typeof api.flakyRead<true>>[0]['retry']>,
        NonNullable<NonNullable<Parameters<typeof createApiClient>[0]>['retry']>,
      ];
      // One by one: a union has only the properties all of its members have.
      expectTypeOf<Extract<Retries[0], object>>().toHaveProperty('limit');
      expectTypeOf<Extract<Retries[0], object>>().not.toHaveProperty('methods');
      expectTypeOf<Extract<Retries[1], object>>().toHaveProperty('limit');
      expectTypeOf<Extract<Retries[1], object>>().not.toHaveProperty('methods');
      expectTypeOf<Extract<Retries[2], object>>().toHaveProperty('limit');
      expectTypeOf<Extract<Retries[2], object>>().not.toHaveProperty('methods');
      expectTypeOf<Extract<Retries[3], object>>().toHaveProperty('limit');
      expectTypeOf<Extract<Retries[3], object>>().not.toHaveProperty('methods');
      type MutationHook = NonNullable<Parameters<typeof api.useFlakyWrite<unknown>>[0]>;
      expectTypeOf<NonNullable<QueryHook['client']>>().toHaveProperty('retry');
      expectTypeOf<NonNullable<MutationHook['client']>>().not.toHaveProperty('retry');
      // What a mutation hook's `client` keeps of the options of its requests.
      expectTypeOf<NonNullable<MutationHook['client']>>().toHaveProperty('signal');
      type QueryConfig = NonNullable<Parameters<typeof api.flakyRead.queryOptions>[1]>;
      type MutationConfig = NonNullable<
        Parameters<typeof api.flakyWrite.mutationOptions<unknown>>[0]
      >;
      expectTypeOf<QueryConfig>().toHaveProperty('retry');
      expectTypeOf<MutationConfig>().not.toHaveProperty('retry');
      expectTypeOf<MutationConfig>().toHaveProperty('signal');
      expectTypeOf<Parameters<typeof api.flakyRead<true>>[0]>().toHaveProperty('retry');
      expectTypeOf<Parameters<typeof api.flakyWrite<true>>[0]>().not.toHaveProperty('retry');
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });

  test('is no `retry` for a mutation with no request either', () => {
    function Typed() {
      const api = useApiClient();
      type Hook = NonNullable<Parameters<typeof api.useUserPurge<unknown>>[0]>;
      expectTypeOf<NonNullable<Hook['client']>>().not.toHaveProperty('retry');
      expectTypeOf<NonNullable<Hook['client']>>().toHaveProperty('signal');
      type Config = NonNullable<Parameters<typeof api.userPurge.mutationOptions<unknown>>[0]>;
      expectTypeOf<Config>().not.toHaveProperty('retry');
      expectTypeOf<NonNullable<Parameters<typeof api.userPurge<true>>[0]>>().not.toHaveProperty(
        'retry',
      );
      return null;
    }
    expect(Typed).toBeTypeOf('function');
  });
});

describe("a hook's requests", () => {
  test("of a query are sent again as its `client` option says, whatever the query's method", async () => {
    const id = crypto.randomUUID();
    renderWith(createApiClient({ baseURL }), <Read id={id} retry={{ limit: 1, ...now }} />);
    await vitest.waitFor(() => expect(screen.getByTestId(id)).toHaveTextContent('2'), WAIT);
  });

  test('of a query are sent again as the client says, unless its `client` option says otherwise', async () => {
    const [retried, once] = [crypto.randomUUID(), crypto.randomUUID()];
    renderWith(
      createApiClient({ baseURL, retry: { limit: 1, ...now } }),
      <>
        <Read id={retried} />
        <Read id={once} retry={false} />
      </>,
    );
    await vitest.waitFor(() => {
      expect(screen.getByTestId(retried)).toHaveTextContent('2');
      expect(screen.getByTestId(once)).toHaveTextContent('failed');
    }, WAIT);
  });

  test('of a mutation are sent once, whatever the client says of retries', async () => {
    const id = crypto.randomUUID();
    renderWith(createApiClient({ baseURL, retry: { limit: 2, ...now } }), <Write id={id} />);
    await vitest.waitFor(() => expect(screen.getByTestId(id)).toHaveTextContent('failed'), WAIT);
  });
});
