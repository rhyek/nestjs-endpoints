// What the compiler lets each generated client's `createApiClient` take, and what the client it
// makes has beside its operations. These assert types: `typecheck` checks them, and Vitest runs the
// file for the one assertion that is about what the client does.
import type { AxiosInstance, AxiosRequestConfig, CreateAxiosDefaults } from 'axios';
import Axios from 'axios';
import * as AxiosClient from '../generated/axios-client';
import type { Interceptors as AxiosInterceptors } from '../generated/axios-client/.kubb/client';
import * as FetchClient from '../generated/fetch-client';
import type { Interceptors as FetchInterceptors } from '../generated/fetch-client/.kubb/client';
import * as ReactQueryClient from '../generated/react-query-client';
import type { Interceptors as ReactQueryInterceptors } from '../generated/react-query-client/.kubb/client';

type FetchConfig = FetchClient.ApiClientConfig;
type AxiosConfig = AxiosClient.ApiClientConfig;
type ReactQueryConfig = ReactQueryClient.ApiClientConfig;

describe("every client's config", () => {
  test('is optional', () => {
    expectTypeOf(FetchClient.createApiClient).parameter(0).toEqualTypeOf<FetchConfig | undefined>();
    expectTypeOf(AxiosClient.createApiClient).parameter(0).toEqualTypeOf<AxiosConfig | undefined>();
    expectTypeOf(ReactQueryClient.createApiClient)
      .parameter(0)
      .toEqualTypeOf<ReactQueryConfig | undefined>();
  });

  test('has the same keys, and one of its transport', () => {
    type Shared = 'baseURL' | 'headers' | 'credentials' | 'options' | 'retry';
    expectTypeOf<keyof FetchConfig>().toEqualTypeOf<Shared | 'fetch'>();
    expectTypeOf<keyof ReactQueryConfig>().toEqualTypeOf<Shared | 'fetch'>();
    expectTypeOf<keyof AxiosConfig>().toEqualTypeOf<Shared | 'axios'>();
  });

  test('takes the same values for the shared keys', () => {
    expectTypeOf<FetchConfig['baseURL']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<AxiosConfig['baseURL']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<FetchConfig['credentials']>().toEqualTypeOf<RequestCredentials | undefined>();
    expectTypeOf<AxiosConfig['credentials']>().toEqualTypeOf<RequestCredentials | undefined>();
    expectTypeOf<{ 'x-tenant': string }>().toExtend<NonNullable<FetchConfig['headers']>>();
    expectTypeOf<{ 'x-tenant': string }>().toExtend<NonNullable<AxiosConfig['headers']>>();
    expectTypeOf<{ credentials: 'yes' }>().not.toExtend<FetchConfig>();
    expectTypeOf<{ credentials: 'include' }>().toExtend<FetchConfig>();
    expectTypeOf<{ baseURL: number }>().not.toExtend<AxiosConfig>();
    expectTypeOf<{ baseURL: string }>().toExtend<AxiosConfig>();
  });

  test('takes, as `options`, what its transport takes for one request', () => {
    expectTypeOf<NonNullable<FetchConfig['options']>>().toExtend<RequestInit>();
    expectTypeOf<NonNullable<ReactQueryConfig['options']>>().toExtend<RequestInit>();
    expectTypeOf<NonNullable<AxiosConfig['options']>>().toEqualTypeOf<AxiosRequestConfig>();
    expectTypeOf<{ options: { redirect: 'sideways' } }>().not.toExtend<FetchConfig>();
    expectTypeOf<{ options: { redirect: 'manual' } }>().toExtend<FetchConfig>();
    expectTypeOf<{ options: { timeout: 'soon' } }>().not.toExtend<AxiosConfig>();
    expectTypeOf<{ options: { timeout: 5000 } }>().toExtend<AxiosConfig>();
  });
});

describe("the fetch and React Query clients' config", () => {
  test('take the fetch every request is sent through', () => {
    expectTypeOf<{ fetch: typeof globalThis.fetch }>().toExtend<FetchConfig>();
    expectTypeOf<{ fetch: (request: Request) => Promise<Response> }>().toExtend<FetchConfig>();
    expectTypeOf<{ fetch: (request: Request) => Promise<Response> }>().toExtend<ReactQueryConfig>();
    expectTypeOf<{ fetch: (url: number) => Promise<Response> }>().not.toExtend<FetchConfig>();
    expectTypeOf<{ fetch: (request: Request) => Promise<string> }>().not.toExtend<FetchConfig>();
  });
});

describe("the axios client's config", () => {
  test('takes the axios instance to send through, or axios defaults for a new one', () => {
    expectTypeOf<AxiosConfig['axios']>().toEqualTypeOf<
      AxiosInstance | CreateAxiosDefaults | undefined
    >();
    expectTypeOf<{ axios: AxiosInstance }>().toExtend<AxiosConfig>();
    expectTypeOf<{ axios: { timeout: 5000 } }>().toExtend<AxiosConfig>();
    expectTypeOf<{ axios: { timeout: 'soon' } }>().not.toExtend<AxiosConfig>();
  });

  test('is not an axios instance itself', () => {
    expectTypeOf<AxiosInstance>().not.toExtend<AxiosConfig>();
    expect(() => AxiosClient.createApiClient(Axios.create() as never)).toThrow(TypeError);
  });
});

describe('a client, beside its operations', () => {
  test("has its Kubb client's interceptors", () => {
    expectTypeOf<FetchClient.ApiClient['interceptors']>().toEqualTypeOf<FetchInterceptors>();
    expectTypeOf<AxiosClient.ApiClient['interceptors']>().toEqualTypeOf<AxiosInterceptors>();
    expectTypeOf<
      ReactQueryClient.ApiClient['interceptors']
    >().toEqualTypeOf<ReactQueryInterceptors>();
  });

  test('has the axios instance it sends through only on the axios client', () => {
    expectTypeOf<AxiosClient.ApiClient['axios']>().toEqualTypeOf<AxiosInstance>();
    expectTypeOf<FetchClient.ApiClient>().not.toHaveProperty('axios');
    expectTypeOf<ReactQueryClient.ApiClient>().not.toHaveProperty('axios');
  });

  test('exports the error it throws for a request that gets no response, and its guard', () => {
    expectTypeOf(FetchClient.isConnectionError).guards.toEqualTypeOf<FetchClient.ConnectionError>();
    expectTypeOf(AxiosClient.isConnectionError).guards.toEqualTypeOf<AxiosClient.ConnectionError>();
    expectTypeOf(
      ReactQueryClient.isConnectionError,
    ).guards.toEqualTypeOf<ReactQueryClient.ConnectionError>();
    expectTypeOf<FetchClient.ConnectionError>().toExtend<Error>();
    expectTypeOf<FetchClient.ConnectionError>().not.toExtend<FetchClient.ResponseError>();
  });

  test('carries the native request and response of its transport on an error', () => {
    type FetchError = FetchClient.ResponseError;
    type AxiosError = AxiosClient.ResponseError;
    type ReactQueryError = ReactQueryClient.ResponseError;
    expectTypeOf<FetchError['response']>().toEqualTypeOf<Response>();
    expectTypeOf<ReactQueryError['response']>().toEqualTypeOf<Response>();
    expectTypeOf<FetchError['request']>().toEqualTypeOf<Request>();
    expectTypeOf<AxiosError['request']>().toEqualTypeOf<AxiosRequestConfig>();
  });
});
