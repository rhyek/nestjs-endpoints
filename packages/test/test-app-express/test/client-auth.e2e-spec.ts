import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import * as AxiosClient from '../generated/axios-client';
import * as FetchClient from '../generated/fetch-client';

// A client takes no `auth` and no `security`: neither its config, nor a call of a query or of a
// mutation. One given anyway is not sent.

test('the fetch client takes no `auth` or `security`', () => {
  const client = FetchClient.createApiClient();
  type Config = NonNullable<Parameters<typeof FetchClient.createApiClient>[0]>;
  type Query = Parameters<typeof client.flakyRead<true>>[0];
  type Mutation = Parameters<typeof client.flakyWrite<true>>[0];
  type QueryOptions = FetchClient.QueryOperationOptions<FetchClient.FlakyReadOptions>;
  type MutationOptions = FetchClient.MutationOperationOptions<FetchClient.FlakyWriteOptions>;
  expectTypeOf<Config>().not.toHaveProperty('auth');
  expectTypeOf<Query>().not.toHaveProperty('auth');
  expectTypeOf<Query>().not.toHaveProperty('security');
  expectTypeOf<Mutation>().not.toHaveProperty('auth');
  expectTypeOf<Mutation>().not.toHaveProperty('security');
  expectTypeOf<QueryOptions>().not.toHaveProperty('auth');
  expectTypeOf<QueryOptions>().not.toHaveProperty('security');
  expectTypeOf<MutationOptions>().not.toHaveProperty('auth');
  expectTypeOf<MutationOptions>().not.toHaveProperty('security');
  // What a call keeps of the options of a call.
  expectTypeOf<Query>().toHaveProperty('signal');
  expectTypeOf<Mutation>().toHaveProperty('signal');
});

test('the axios client takes no `auth` or `security`', () => {
  const client = AxiosClient.createApiClient();
  type Config = NonNullable<Parameters<typeof AxiosClient.createApiClient>[0]>;
  type Query = Parameters<typeof client.flakyRead<true>>[0];
  type Mutation = Parameters<typeof client.flakyWrite<true>>[0];
  type QueryOptions = AxiosClient.QueryOperationOptions<AxiosClient.FlakyReadOptions>;
  type MutationOptions = AxiosClient.MutationOperationOptions<AxiosClient.FlakyWriteOptions>;
  expectTypeOf<Config>().not.toHaveProperty('auth');
  expectTypeOf<Query>().not.toHaveProperty('auth');
  expectTypeOf<Query>().not.toHaveProperty('security');
  expectTypeOf<Mutation>().not.toHaveProperty('auth');
  expectTypeOf<Mutation>().not.toHaveProperty('security');
  expectTypeOf<QueryOptions>().not.toHaveProperty('auth');
  expectTypeOf<QueryOptions>().not.toHaveProperty('security');
  expectTypeOf<MutationOptions>().not.toHaveProperty('auth');
  expectTypeOf<MutationOptions>().not.toHaveProperty('security');
  expectTypeOf<Query>().toHaveProperty('signal');
  expectTypeOf<Mutation>().toHaveProperty('signal');
});

test('sends no `Authorization` for an `auth` and a `security` a call is given anyway', async () => {
  const sent: (string | null)[] = [];
  const client = FetchClient.createApiClient({
    baseURL: 'http://localhost',
    fetch: async (request) => {
      sent.push(request.headers.get('authorization'));
      return Response.json({ attempts: 1 });
    },
  });
  // With both, Kubb's runtime would send `Authorization: Bearer token`.
  const auth = { auth: 'token', security: [{ type: 'http', scheme: 'bearer' }] } as never;
  const body = { key: 'k', failures: 0 };

  await client.flakyRead({ body, ...(auth as object) });
  await client.flakyWrite({ body, ...(auth as object) });

  expect(sent).toEqual([null, null]);
});

test('sends no `Authorization` for an `auth` a client is given anyway', async () => {
  const sent: (string | null)[] = [];
  const fetchClient = FetchClient.createApiClient({
    baseURL: 'http://localhost',
    auth: 'token',
    fetch: async (request: Request) => {
      sent.push(request.headers.get('authorization'));
      return Response.json({ attempts: 1 });
    },
  } as never);
  const axiosClient = AxiosClient.createApiClient({
    baseURL: 'http://localhost',
    auth: 'token',
    axios: {
      adapter: async (config: InternalAxiosRequestConfig) => {
        sent.push(AxiosHeaders.from(config.headers).get('authorization')?.toString() ?? null);
        return { data: { attempts: 1 }, status: 200, statusText: 'OK', headers: {}, config };
      },
    },
  } as never);
  // A call that slips in a `security`, which with the client's `auth` would send
  // `Authorization: Bearer token`.
  const security = { security: [{ type: 'http', scheme: 'bearer' }] } as object;
  const body = { key: 'k', failures: 0 };

  await fetchClient.flakyRead({ body, ...security });
  await fetchClient.flakyWrite({ body, ...security });
  await axiosClient.flakyRead({ body, ...security });
  await axiosClient.flakyWrite({ body, ...security });

  expect(sent).toEqual([null, null, null, null]);
});
