// What the compiler lets a router's options be. These assert types, not that a line fails to
// compile: Vitest runs the type checker on this file, and fails the test whose assertion fails.
// The specs beside them check what a router does at startup with an option the compiler would
// refuse, given it from JavaScript or through a cast.
import type { DynamicModule } from '@nestjs/common';
import type { ClientsOption } from './codegen/clients';
import type { EndpointRouter, EndpointRouterOptions } from './endpoint-router';
import type { NestjsEndpointsOptions } from './nestjs-endpoints';
import type { ListedRouter } from './router-options';

// What `router()` and a router's `subrouter()` take, for a router that declares nothing of its
// own: its generics' defaults, as either has them.
type RouterOptions = EndpointRouterOptions<undefined, undefined, undefined>;
type Hook =
  | 'onModuleInit'
  | 'onApplicationBootstrap'
  | 'onModuleDestroy'
  | 'beforeApplicationShutdown'
  | 'onApplicationShutdown';

describe("a router's options", () => {
  test("are only those it has, a module's `exports` not among them", () => {
    expectTypeOf<'providers'>().toExtend<keyof RouterOptions>();
    expectTypeOf<'unknownOption'>().not.toExtend<keyof RouterOptions>();
    expectTypeOf<'exports'>().not.toExtend<keyof RouterOptions>();
  });

  test("give a context only a context's keys", () => {
    type Context = NonNullable<RouterOptions['context']>;
    expectTypeOf<'path' | 'inject' | 'injectOnRequest'>().toExtend<keyof Context>();
    expectTypeOf<'providers'>().not.toExtend<keyof Context>();
  });

  test('take only the lifecycle hooks NestJS calls', () => {
    expectTypeOf<keyof NonNullable<RouterOptions['lifecycle']>>().toEqualTypeOf<Hook>();
  });

  test("list another package's routers, each alone or with the base path it is served at", () => {
    expectTypeOf<Promise<DynamicModule>>().toExtend<ListedRouter>();
    expectTypeOf<{ router: Promise<DynamicModule>; baseRoute: string }>().toExtend<ListedRouter>();
    expectTypeOf<{ baseRoute: string }>().not.toExtend<ListedRouter>();
    expectTypeOf<{
      router: Promise<DynamicModule>;
      baseRoute: number;
    }>().not.toExtend<ListedRouter>();
  });
});

describe("NestjsEndpoints.forRoot()'s options", () => {
  test('are only those it has', () => {
    expectTypeOf<'router'>().toExtend<keyof NestjsEndpointsOptions>();
    expectTypeOf<'unknownOption'>().not.toExtend<keyof NestjsEndpointsOptions>();
  });

  test('take a router as the root, not a module a router makes', () => {
    expectTypeOf<{ router: EndpointRouter }>().toExtend<NestjsEndpointsOptions>();
    expectTypeOf<{ router: Promise<DynamicModule> }>().not.toExtend<NestjsEndpointsOptions>();
  });
});

describe('the clients option', () => {
  test('is a list of clients, or a function that returns one, at once or later', () => {
    type Clients = [{ type: 'axios'; outputFile: string }];
    expectTypeOf<Clients>().toExtend<ClientsOption>();
    expectTypeOf<() => Clients>().toExtend<ClientsOption>();
    expectTypeOf<() => Promise<Clients>>().toExtend<ClientsOption>();
    expectTypeOf<{ type: 'axios'; outputFile: string }>().not.toExtend<ClientsOption>();
  });

  test('takes a client with a type and the file it is written to', () => {
    expectTypeOf<[{ type: 'axios' }]>().not.toExtend<ClientsOption>();
    expectTypeOf<[{ type: 'fetch'; outputFile: string }]>().toExtend<ClientsOption>();
    expectTypeOf<[{ type: 'ky'; outputFile: string }]>().not.toExtend<ClientsOption>();
    expectTypeOf<
      [{ type: 'fetch'; outputFile: string; namespaces: string[] }]
    >().toExtend<ClientsOption>();
    expectTypeOf<
      [{ type: 'react-query'; outputFile: string; namespaces: string[] }]
    >().toExtend<ClientsOption>();
  });

  test("takes the generator's options for a React Query client", () => {
    expectTypeOf<
      [{ type: 'react-query'; outputFile: string; options: { suspense: false } }]
    >().toExtend<ClientsOption>();
    expectTypeOf<
      [{ type: 'react-query'; outputFile: string; options: 'suspense' }]
    >().not.toExtend<ClientsOption>();
  });
});
