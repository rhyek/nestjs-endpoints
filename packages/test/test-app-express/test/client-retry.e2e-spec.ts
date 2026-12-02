import { randomUUID } from 'node:crypto';
import * as AxiosClient from '../generated/axios-client';
import * as FetchClient from '../generated/fetch-client';
import { AppModule } from '../src/app.module';
import { appWith } from './app-with';

// A query sends again what failed, as Kubb's `retry` says, per call or for every call of the
// client, whatever its method; a mutation is sent once. `flaky/read` (a `POST` query),
// `flaky/peek` (a `GET` one), `flaky/probe` (a `HEAD` one) and `flaky/write` (a `POST`
// mutation) answer `503` the first `failures` times a key asks.
type Client = typeof FetchClient;
const clients: [string, Client][] = [
  ['fetch', FetchClient],
  ['axios', AxiosClient as unknown as Client],
];

/** Retries that don't wait. */
const now = { delay: () => 0 };

describe.each(clients)('the generated %s client', (_, generated) => {
  const { createApiClient, isResponseError } = generated;
  const unavailable = (error: unknown) => isResponseError(error) && error.status === 503;

  test.concurrent('retries a query that fails, as the call says', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const body = { key: randomUUID(), failures: 2 };
      const { data } = await client.flakyRead({ body, retry: { limit: 2, ...now } });
      expect(data).toEqual({ attempts: 3 });
    } finally {
      await app.close();
    }
  });

  test.concurrent('retries every query as the client says, unless a call says otherwise', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl(), retry: { limit: 1, ...now } });
      const { data } = await client.flakyRead({ body: { key: randomUUID(), failures: 1 } });
      expect(data).toEqual({ attempts: 2 });

      const once = client.flakyRead({ body: { key: randomUUID(), failures: 1 }, retry: false });
      await expect(once).rejects.toSatisfy(unavailable);
    } finally {
      await app.close();
    }
  });

  test.concurrent('retries a query whatever its method', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl(), retry: { limit: 1, ...now } });
      const peeked = await client.flakyPeek({ query: { key: randomUUID(), failures: 1 } });
      expect(peeked.data).toEqual({ attempts: 2 });
      const probed = await client.flakyProbe({ query: { key: randomUUID(), failures: 1 } });
      expect(probed.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  test.concurrent('retries a query on its own method, whatever `methods` a call slips in', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      // A `methods` the call's type refuses, given anyway.
      const slipped = {
        body: { key: randomUUID(), failures: 1 },
        retry: { limit: 1, methods: ['GET'], ...now },
      };
      const { data } = await client.flakyRead(slipped as never);
      expect(data).toEqual({ attempts: 2 });
    } finally {
      await app.close();
    }
  });

  test.concurrent('sends a query once without retry, and gives up once it has retried enough', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const failing = (retry?: { limit: number; delay: () => number }) =>
        client.flakyRead({ body: { key: randomUUID(), failures: 2 }, retry });
      await expect(failing()).rejects.toSatisfy(unavailable);
      await expect(failing({ limit: 1, ...now })).rejects.toSatisfy(unavailable);
    } finally {
      await app.close();
    }
  });

  test('takes a `retry` without `methods` on a query, and no `retry` on a mutation', () => {
    const client = createApiClient();
    type QueryRetry = NonNullable<Parameters<typeof client.flakyRead<true>>[0]['retry']>;
    expectTypeOf<Extract<QueryRetry, object>>().toHaveProperty('limit');
    expectTypeOf<Extract<QueryRetry, object>>().not.toHaveProperty('methods');
    type ClientRetry = NonNullable<NonNullable<Parameters<typeof createApiClient>[0]>['retry']>;
    expectTypeOf<Extract<ClientRetry, object>>().toHaveProperty('limit');
    expectTypeOf<Extract<ClientRetry, object>>().not.toHaveProperty('methods');
    expectTypeOf<Parameters<typeof client.flakyWrite<true>>[0]>().not.toHaveProperty('retry');
    expectTypeOf<Parameters<typeof client.flakyWrite<false>>[0]>().not.toHaveProperty('retry');
    // What a mutation call keeps of the options of a call.
    expectTypeOf<Parameters<typeof client.flakyWrite<false>>[0]>().toHaveProperty('throwOnError');
  });

  test.concurrent('sends a mutation once, whatever the client or the call says of retries', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl(), retry: { limit: 2, ...now } });
      const key = randomUUID();
      // A `retry` the call's type refuses, given anyway.
      const refused = { body: { key, failures: 1 }, retry: { limit: 2, methods: ['POST'] } };
      const write = client.flakyWrite(refused as never);
      await expect(write).rejects.toSatisfy(unavailable);
      // The second attempt of the key is the first one to succeed: the first was its only one.
      const { data } = await client.flakyWrite({ body: { key, failures: 1 } });
      expect(data).toEqual({ attempts: 2 });
    } finally {
      await app.close();
    }
  });
});

test('the fetch client retries a query that got no response', async () => {
  const { app } = await appWith([AppModule]);
  try {
    let dropped = 0;
    const client = FetchClient.createApiClient({
      baseURL: await app.getUrl(),
      fetch: (request, init) => {
        if (dropped++ === 0) {
          return Promise.reject(new TypeError('fetch failed'));
        }
        return globalThis.fetch(request, init);
      },
      retry: { limit: 1, ...now },
    });
    const { data } = await client.flakyRead({ body: { key: randomUUID(), failures: 0 } });
    expect(data).toEqual({ attempts: 1 });
    expect(dropped).toBe(2);
  } finally {
    await app.close();
  }
});

test('a mutation takes no `retry`, with no request either, and infers `throwOnError`', () => {
  // `userPurge` takes no request, as `articles.latest`, a query, doesn't either. Each call is
  // typed, never sent.
  const body = { key: 'k', failures: 0 };

  const fetchClient = FetchClient.createApiClient();
  expectTypeOf<NonNullable<Parameters<typeof fetchClient.userPurge<true>>[0]>>().not.toHaveProperty(
    'retry',
  );
  expectTypeOf<
    NonNullable<Parameters<typeof fetchClient.articles.latest<true>>[0]>
  >().toHaveProperty('retry');
  const fetchWrite = () => fetchClient.flakyWrite({ body, throwOnError: false });
  const fetchRead = () => fetchClient.flakyRead({ body });
  expectTypeOf<ReturnType<typeof fetchWrite>>().toEqualTypeOf<
    ReturnType<typeof fetchClient.flakyWrite<false>>
  >();
  expectTypeOf<ReturnType<typeof fetchRead>>().toEqualTypeOf<
    ReturnType<typeof fetchClient.flakyRead<true>>
  >();

  // The axios client on its own types, which the specs above take for the fetch client's.
  const axiosClient = AxiosClient.createApiClient();
  type AxiosRetry = NonNullable<Parameters<typeof axiosClient.flakyRead<true>>[0]['retry']>;
  expectTypeOf<Extract<AxiosRetry, object>>().toHaveProperty('limit');
  expectTypeOf<Extract<AxiosRetry, object>>().not.toHaveProperty('methods');
  type AxiosClientRetry = NonNullable<
    NonNullable<Parameters<typeof AxiosClient.createApiClient>[0]>['retry']
  >;
  expectTypeOf<Extract<AxiosClientRetry, object>>().toHaveProperty('limit');
  expectTypeOf<Extract<AxiosClientRetry, object>>().not.toHaveProperty('methods');
  expectTypeOf<Parameters<typeof axiosClient.flakyWrite<true>>[0]>().not.toHaveProperty('retry');
  expectTypeOf<NonNullable<Parameters<typeof axiosClient.userPurge<true>>[0]>>().not.toHaveProperty(
    'retry',
  );
  expectTypeOf<
    NonNullable<Parameters<typeof axiosClient.articles.latest<true>>[0]>
  >().toHaveProperty('retry');
  const axiosWrite = () => axiosClient.flakyWrite({ body, throwOnError: false });
  const axiosRead = () => axiosClient.flakyRead({ body });
  expectTypeOf<ReturnType<typeof axiosWrite>>().toEqualTypeOf<
    ReturnType<typeof axiosClient.flakyWrite<false>>
  >();
  expectTypeOf<ReturnType<typeof axiosRead>>().toEqualTypeOf<
    ReturnType<typeof axiosClient.flakyRead<true>>
  >();
});
