import Axios from 'axios';
import * as AxiosClient from '../generated/axios-client';
import * as FetchClient from '../generated/fetch-client';
import { AppModule } from '../src/app.module';
import { appWith } from './app-with';

// The axios and fetch clients take the same config and the same calls, and resolve to the same
// results: each runs every test of this suite. They differ only in the native request and
// response a result and an error carry, which no test of it reads, so each is typed as the fetch
// client is.
type Client = typeof FetchClient;
const clients: [string, Client][] = [
  ['fetch', FetchClient],
  ['axios', AxiosClient as unknown as Client],
];

describe.each(clients)('the generated %s client', (_, generated) => {
  const { createApiClient, isResponseError, ResponseError, ConnectionError, isConnectionError } =
    generated;

  test.concurrent("calls an endpoint as it declares itself, whatever its own decorators add to the app's document", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const { data } = await client.traced({
        body: { parcel: 'p1' },
        headers: { 'x-trace': 't1' },
      });
      expect(data).toEqual({ parcel: 'p1', trace: 't1' });
      // Typed as the same endpoint without them.
      expectTypeOf<Parameters<typeof client.traced>[0]>().toEqualTypeOf<
        Parameters<typeof client.untraced>[0]
      >();
      expectTypeOf(data).toEqualTypeOf<Awaited<ReturnType<typeof client.untraced>>['data']>();
      // A header a decorator adds to the app's document is no header of the call.
      expectTypeOf<
        keyof NonNullable<Parameters<typeof client.traced>[0]['headers']>
      >().toEqualTypeOf<'x-trace'>();
    } finally {
      await app.close();
    }
  });

  test.concurrent('calls an endpoint that answers 204, resolving with no data', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const result = await client.discard({ body: { id: 1 } });
      expect(result.status).toBe(204);
      expectTypeOf(result.data).toEqualTypeOf<void>();
      expect(result.data).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  test.concurrent('calls an endpoint that answers another success status, typed by its output', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const result = await client.receipt({ body: { amount: 5 } });
      expect(result.status).toBe(201);
      expectTypeOf(result.data).toEqualTypeOf<{ id: number; amount: number }>();
      expect(result.data).toEqual({ id: 1, amount: 5 });
    } finally {
      await app.close();
    }
  });

  test.concurrent('sends the headers an endpoint declares, typed as its schema says', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const { data } = await client.tenant({
        query: { full: true },
        headers: { 'x-tenant': 'acme', 'x-limit': 3 },
      });
      expect(data).toEqual({ tenant: 'acme', limit: 3, full: true });
      // The optional header is optional on the call.
      const { data: plain } = await client.tenant({ headers: { 'x-tenant': 'acme' } });
      expect(plain).toEqual({ tenant: 'acme', limit: null, full: false });
      // The required one is required: the call does not compile without it.
      type Request = Parameters<typeof client.tenant>[0];
      expectTypeOf<{ headers: { 'x-tenant': string } }>().toExtend<Request>();
      expectTypeOf<{ query: { full: true } }>().not.toExtend<Request>();
      expectTypeOf<{ headers: { 'x-limit': number } }>().not.toExtend<Request>();
      await expect(client.tenant({} as never)).rejects.toMatchObject({ status: 400 });
      await expect(client.tenant({ headers: { 'x-limit': 1 } } as never)).rejects.toMatchObject({
        status: 400,
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent("a call's headers win over the config's, and its options' headers over both", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
        headers: { 'X-Tenant': 'config', 'x-limit': '7' },
      });
      const tenant = async (call: Parameters<typeof client.tenant>[0]) =>
        (await client.tenant(call)).data;
      // The config's `x-limit` is sent beside the call's own `x-tenant`, whatever the case.
      expect(await tenant({ headers: { 'x-tenant': 'call' } })).toMatchObject({
        tenant: 'call',
        limit: 7,
      });
      expect(
        await tenant({
          headers: { 'x-tenant': 'call' },
          options: { headers: { 'x-tenant': 'option' } },
        }),
      ).toMatchObject({ tenant: 'option' });
    } finally {
      await app.close();
    }
  });

  test.concurrent('create user', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
      });
      await expect(client.userGet({ body: { id: 1 } })).rejects.toMatchObject({
        name: 'ResponseError',
        status: 404,
        data: {
          statusCode: 404,
          message: 'User not found',
        },
      });
      const {
        data: { id },
      } = await client.userCreate({
        body: { name: 'Jake', email: 'jake@example.com' },
      });
      const { data: user } = await client.userFind({ body: { id } });
      expect(user).toEqual({
        id,
        name: 'Jake',
        email: 'jake@example.com',
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent('a null output reads as null', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const { data } = await client.userFind({ body: { id: 1 } });
      expect(data).toBeNull();
    } finally {
      await app.close();
    }
  });

  test.concurrent('greet endpoint', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
      });
      const { data } = await client.greet({ body: { name: 'Alice' } });
      expect(data).toBe('Hello, Alice!');
    } finally {
      await app.close();
    }
  });

  test.concurrent('namespaced api — reaches un-namespaced + nested operations', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
      });
      // Un-namespaced operation (no router namespace) sits at the root
      // of the client using its flat camelCase name.
      const greet = await client.greet({ body: { name: 'Clara' } });
      expect(greet.data).toBe('Hello, Clara!');
      // One-level namespace bucket (from `namespace: 'articles'`).
      const latest = await client.articles.latest();
      expect(latest.data).toMatchObject({ title: expect.any(String) });
      // Two-level nested namespace bucket (shop → cart, from two routers
      // both declaring `namespace: true`).
      const cart = await client.shop.cart.add({
        body: { item: 'apple' },
      });
      expect(cart.data).toMatchObject({ added: 'apple' });
    } finally {
      await app.close();
    }
  });

  test.concurrent('path params: typed signatures + multi-param via $-segment routing', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
      });
      // Seed a recipe so we have something to address by id.
      const { data: created } = await client.recipesCreate({
        body: { name: 'Pizza' },
      });
      expect(created).toEqual({ id: 1, name: 'Pizza' });

      // PATCH /recipes/edit/:recipeId — :param drops out of the
      // method name; the path param moves to the `path` group.
      const { data: edited } = await client.recipesEdit({
        path: { recipeId: created.id },
        body: { name: 'Margherita' },
      });
      expect(edited).toEqual({ id: 1, name: 'Margherita' });

      // POST /recipes/:recipeId/view
      const { data: viewed } = await client.recipesView({
        path: { recipeId: created.id },
      });
      expect(viewed).toMatchObject({ id: 1, name: 'Margherita' });

      // DELETE /recipes/:recipeId/delete
      const { data: removed } = await client.recipesDelete({
        path: { recipeId: created.id },
      });
      expect(removed).toEqual({ id: 1, name: 'Margherita' });

      // Multi-param: POST /restaurant/:restaurantId/recipes/:recipeId/view
      const { data: multi } = await client.restaurantRecipesView({
        path: { restaurantId: 7, recipeId: 42 },
      });
      expect(multi).toEqual({ restaurantId: 7, recipeId: 42 });
    } finally {
      await app.close();
    }
  });

  test.concurrent('a HEAD call resolves with no data, and an OPTIONS call with its output', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const { data: created } = await client.recipesCreate({ body: { name: 'Pizza' } });
      const exists = await client.recipesExists({ path: { recipeId: created.id } });
      expect(exists.status).toBe(200);
      expect(exists.data).toBeUndefined();
      const missing = await client
        .recipesExists({ path: { recipeId: created.id + 1 } })
        .catch((e: unknown) => e);
      expect(isResponseError(missing) && missing.status).toBe(404);
      await expect(client.recipesMethods().unwrap()).resolves.toEqual({
        methods: ['HEAD', 'OPTIONS', 'POST'],
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent("path params a router declares are in an operation's `path` group", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const venueId = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
      // POST /venues/:venueId/view — the endpoint declares no path.
      const { data: venue } = await client.venues.view({ path: { venueId } });
      expect(venue).toEqual({ venueId, venue: 'venue 3f2b8c1e' });
      // POST /venues/:venueId/tables/:tableId/view — one param from each of two routers.
      const { data: table } = await client.venues.tables.view({ path: { venueId, tableId: 7 } });
      expect(table).toEqual({ venueId, tableId: 7, venue: 'venue 3f2b8c1e' });
      await expect(client.venues.view({ path: { venueId: 'not-a-uuid' } })).rejects.toMatchObject({
        status: 400,
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent('an endpoint that keeps properties is called as any other', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      await client.venues.visit({ body: { name: 'hall' } });
      const { data } = await client.venues.visit({ body: { name: 'hall' } });
      // Counted on the endpoint's instance, by a method of it.
      expect(data).toEqual({
        name: 'hall',
        visits: 2,
        known: true,
        ready: true,
        opened: ['venues', 'tables'],
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent('throwOnError: false resolves with the error response', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      await expect(client.userGet({ body: { id: 1 }, throwOnError: false })).resolves.toMatchObject(
        {
          status: 404,
          data: undefined,
          error: { message: 'User not found' },
        },
      );
    } finally {
      await app.close();
    }
  });

  test.concurrent('a failed call throws the ResponseError the client exports', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const error = await client.userGet({ body: { id: 1 } }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ResponseError);
      expect(isResponseError(error) && error.status).toBe(404);
      // `.unwrap()` resolves to the body alone.
      const { id } = await client
        .userCreate({ body: { name: 'Ann', email: 'ann@example.com' } })
        .unwrap();
      expect(await client.userFind({ body: { id } }).unwrap()).toMatchObject({ name: 'Ann' });
    } finally {
      await app.close();
    }
  });

  test.concurrent('nested-object and array search params reach the endpoint', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const { data: one } = await client.complexGet({
        query: { add: { a: 5, b: 7 }, tags: ['x'] },
      });
      expect(one).toEqual({ sum: 12, tags: ['x'] });
      const { data: two } = await client.complexGet({
        query: { add: { a: 1, b: 2 }, tags: ['x', 'y'] },
      });
      expect(two).toEqual({ sum: 3, tags: ['x', 'y'] });
    } finally {
      await app.close();
    }
  });

  test.concurrent('method with all-optional params is callable with no arguments', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      // Called with NO arguments — the bound client must still be injected
      // into the omitted options object.
      await expect(client.optionalParams()).resolves.toMatchObject({
        data: { ok: true, q: null },
      });
      // And still works when the optional params are provided.
      await expect(client.optionalParams({ query: { q: 'hi' } })).resolves.toMatchObject({
        data: { ok: true, q: 'hi' },
      });
    } finally {
      await app.close();
    }
  });

  test.concurrent('search params travel in `query` on a GET, beside `body` on a POST', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      // GET /oauth/callback?code=...&state=...&expiresIn=...
      const { data: callback } = await client.oauthCallback({
        query: { code: 'abc', state: 'xyz', expiresIn: 3600 },
      });
      expect(callback).toEqual({
        code: 'abc',
        state: 'xyz',
        expiresIn: 3600,
      });

      // GET /oauth/oauth2callback: named as the generated function is.
      const { data: oauth2 } = await client.oauthOauth2Callback({ query: { code: 'abc' } });
      expect(oauth2).toEqual({ code: 'abc' });

      // POST /search?page=2 with a JSON body.
      const { data: found } = await client.search({
        query: { page: 2 },
        body: { term: 'pizza', tags: ['vegan'] },
      });
      expect(found).toEqual({ term: 'pizza', tags: ['vegan'], page: 2 });
    } finally {
      await app.close();
    }
  });

  test.concurrent('the headers of its config are sent with every call', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const url = await app.getUrl();
      await expect(createApiClient({ baseURL: url }).secured.me()).rejects.toMatchObject({
        status: 403,
      });
      const client = createApiClient({ baseURL: url, headers: { 'x-secret': 'let-me-in' } });
      await expect(client.secured.me().unwrap()).resolves.toEqual({ ok: true });
    } finally {
      await app.close();
    }
  });

  test.concurrent("the headers of a call's `options`, and of the config's, are sent too, over its `headers`", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const url = await app.getUrl();
      const client = createApiClient({ baseURL: url, headers: { 'X-Secret': 'wrong' } });
      await expect(client.secured.me()).rejects.toMatchObject({ status: 403 });
      await expect(
        client.secured.me({ options: { headers: { 'x-secret': 'let-me-in' } } }).unwrap(),
      ).resolves.toEqual({ ok: true });
      const byDefault = createApiClient({
        baseURL: url,
        options: { headers: new Headers({ 'x-secret': 'let-me-in' }) },
      });
      await expect(byDefault.secured.me().unwrap()).resolves.toEqual({ ok: true });
    } finally {
      await app.close();
    }
  });

  test.concurrent("a request interceptor sees the headers of a call's `options`, and can change them", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const seen: (string | undefined)[] = [];
      client.interceptors.request.use((request) => {
        seen.push(request.headers['x-secret']);
        request.headers['x-secret'] = 'let-me-in';
        return request;
      });
      await expect(
        client.secured.me({ options: { headers: { 'x-secret': 'wrong' } } }).unwrap(),
      ).resolves.toEqual({ ok: true });
      expect(seen).toEqual(['wrong']);
    } finally {
      await app.close();
    }
  });

  test.concurrent('a request that gets no response throws a ConnectionError', async () => {
    // Nothing listens on port 1.
    const client = createApiClient({ baseURL: 'http://127.0.0.1:1' });
    const seen: unknown[] = [];
    client.interceptors.error.use((error) => {
      seen.push(error);
      return error;
    });
    const error = await client.greet({ body: { name: 'Ida' } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConnectionError);
    expect(isConnectionError(error)).toBe(true);
    expect(isResponseError(error)).toBe(false);
    expect(error).toMatchObject({
      name: 'ConnectionError',
      message: 'No response to POST http://127.0.0.1:1/greet',
      cause: expect.any(Error),
    });
    expect(seen).toEqual([error]);
  });

  test.concurrent('an aborted request throws the abort, not a ConnectionError', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const controller = new AbortController();
      controller.abort();
      const error = await client
        .greet({ body: { name: 'Ida' }, signal: controller.signal })
        .catch((e: unknown) => e);
      expect(error).toMatchObject({ name: 'AbortError' });
      expect(isConnectionError(error)).toBe(false);
    } finally {
      await app.close();
    }
  });

  test.concurrent('its interceptors see each request, each decoded result and each error', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      const seen: unknown[] = [];
      client.interceptors.request.use((request) => {
        request.headers['x-secret'] = 'let-me-in';
        return request;
      });
      client.interceptors.response.use((response) => {
        seen.push(response.data);
        return response;
      });
      client.interceptors.error.use((error) => {
        seen.push(isResponseError(error) && error.status);
        return new Error('replaced');
      });
      await expect(client.secured.me().unwrap()).resolves.toEqual({ ok: true });
      await expect(client.userGet({ body: { id: 1 } })).rejects.toThrow('replaced');
      expect(seen).toEqual([{ ok: true }, expect.objectContaining({ statusCode: 404 }), 404]);
    } finally {
      await app.close();
    }
  });
});

describe('the generated axios client', () => {
  const { createApiClient } = AxiosClient;

  test.concurrent('sends through the axios instance it is given, which it exposes as `axios`', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const underlying = Axios.create({ baseURL: await app.getUrl() });
      const client = createApiClient({ axios: underlying });
      // The exact instance the client is bound to: what is set on it (defaults, interceptors)
      // applies to every later call, namespaced or flat.
      expect(client.axios).toBe(underlying);
      const seenUrls: string[] = [];
      client.axios.interceptors.request.use((config) => {
        if (config.url) {
          seenUrls.push(config.url);
        }
        return config;
      });
      const cart = await client.shop.cart.add({ body: { item: 'apple' } });
      expect(cart.data).toMatchObject({ added: 'apple' });
      expect(seenUrls).toEqual([expect.stringMatching(/\/shop\/cart\/add$/)]);
    } finally {
      await app.close();
    }
  });

  test.concurrent('makes an instance from axios defaults, under `axios`', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        axios: { baseURL: await app.getUrl(), headers: { 'x-secret': 'let-me-in' } },
      });
      await expect(client.secured.me().unwrap()).resolves.toEqual({ ok: true });
    } finally {
      await app.close();
    }
  });

  test.concurrent("the config's baseURL and headers win over the instance's", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
        headers: { 'x-secret': 'let-me-in' },
        axios: { baseURL: 'http://127.0.0.1:1', headers: { 'x-secret': 'wrong' } },
      });
      await expect(client.secured.me().unwrap()).resolves.toEqual({ ok: true });
    } finally {
      await app.close();
    }
  });

  test.concurrent("`credentials` and the config's `options` reach the axios request", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
        credentials: 'include',
        options: { timeout: 1234 },
      });
      const seen: { withCredentials?: boolean; timeout?: number }[] = [];
      client.axios.interceptors.request.use((config) => {
        seen.push({ withCredentials: config.withCredentials, timeout: config.timeout });
        return config;
      });
      await client.greet({ body: { name: 'Ida' } });
      await client.greet({ body: { name: 'Ida' }, options: { timeout: 4321 } });
      expect(seen).toEqual([
        { withCredentials: true, timeout: 1234 },
        { withCredentials: true, timeout: 4321 },
      ]);
    } finally {
      await app.close();
    }
  });

  test.concurrent("a header `false` in a call's axios config leaves the header out", async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({
        baseURL: await app.getUrl(),
        headers: { 'x-secret': 'let-me-in' },
      });
      await expect(
        client.secured.me({ options: { headers: { 'x-secret': false } } }),
      ).rejects.toMatchObject({ status: 403 });
    } finally {
      await app.close();
    }
  });

  test('refuses an axios instance given as the config itself', () => {
    expect(() => createApiClient(Axios.create() as never)).toThrow(
      'createApiClient takes an axios instance as { axios: instance }.',
    );
  });
});

describe('the generated fetch client', () => {
  const { createApiClient } = FetchClient;

  test.concurrent('sends every request through the `fetch` it is given', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const sent: Request[] = [];
      const client = createApiClient({
        baseURL: await app.getUrl(),
        headers: { 'x-secret': 'let-me-in' },
        credentials: 'include',
        options: { redirect: 'manual' },
        fetch: (request, init) => {
          sent.push(request);
          return fetch(request, init);
        },
      });
      await expect(client.secured.me().unwrap()).resolves.toEqual({ ok: true });
      await client.greet({ body: { name: 'Ida' }, options: { redirect: 'error' } });
      expect(sent.map((request) => new URL(request.url).pathname)).toEqual([
        '/secured/me',
        '/greet',
      ]);
      expect(sent[0]!.headers.get('x-secret')).toBe('let-me-in');
      expect(sent.map((request) => [request.credentials, request.redirect])).toEqual([
        ['include', 'manual'],
        ['include', 'error'],
      ]);
    } finally {
      await app.close();
    }
  });

  test.concurrent('a stub `fetch` answers in place of the server', async () => {
    const client = createApiClient({
      baseURL: 'http://api.test',
      fetch: async () => Response.json('Hello, stub!'),
    });
    await expect(client.greet({ body: { name: 'Ida' } }).unwrap()).resolves.toBe('Hello, stub!');
  });
});
