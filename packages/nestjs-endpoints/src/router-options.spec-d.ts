// What the compiler lets a router's options be. These assert types, not that a line fails to
// compile: Vitest runs the type checker on this file, and fails the test whose assertion fails.
// The specs beside them check what a router does at startup with an option the compiler would
// refuse, given it from JavaScript or through a cast.
import {
  type CallHandler,
  type DynamicModule,
  type ExecutionContext,
  type HttpServer,
  type NestInterceptor,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import type { AsyncInterceptor, HttpOf } from './async-interceptor';
import type { ClientsOption } from './codegen/clients';
import { type EndpointRouter, type EndpointRouterOptions, router } from './endpoint-router';
import { decorated, given } from './injections';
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

describe("a router's async interceptors", () => {
  class TeamsService {
    readonly teams = true;
  }
  class OtherTeamsService {
    readonly other = true;
  }
  class MembersService {
    readonly members = true;
  }
  type User = { id: string };
  type Db = { query: () => void };

  test('is given what the router gives its endpoints, under the same keys', () => {
    void router({
      context: {
        inject: { teams: TeamsService },
        injectOnRequest: { user: decorated<User>(Req()) },
        path: z.object({ teamId: z.string() }),
      },
      interceptors: [
        async ({ context, req, res, next }) => {
          expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
          expectTypeOf(context.user).toEqualTypeOf<User>();
          expectTypeOf(context.path).toEqualTypeOf<{ teamId: string }>();
          // @ts-expect-error not a key of the router's context
          void context.nope;
          expectTypeOf(req).toBeAny();
          expectTypeOf(res).toBeAny();
          expectTypeOf(next).toEqualTypeOf<() => Promise<unknown>>();
          await next();
        },
      ],
    });
  });

  test('has no path where its router declares none', () => {
    void router({
      context: { inject: { teams: TeamsService } },
      interceptors: [
        ({ context, next }) => {
          // @ts-expect-error the router declares no path
          void context.path;
          return next();
        },
      ],
    });
  });

  test("of a subrouter has its parent's context under its own", () => {
    const parent = router({
      context: {
        inject: { teams: TeamsService },
        path: z.object({ teamId: z.string() }),
      },
    });
    void parent.subrouter({
      context: {
        inject: { teams: OtherTeamsService, members: MembersService },
        path: z.object({ memberId: z.number() }),
      },
      interceptors: [
        async ({ context, next }) => {
          expectTypeOf(context.teams).toEqualTypeOf<OtherTeamsService>();
          expectTypeOf(context.members).toEqualTypeOf<MembersService>();
          expectTypeOf(context.path).toEqualTypeOf<{ teamId: string; memberId: number }>();
          await next();
        },
      ],
    });
    void parent.subrouter({
      interceptors: [
        async ({ context, next }) => {
          expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
          expectTypeOf(context.path).toEqualTypeOf<{ teamId: string }>();
          await next();
        },
      ],
    });
  });

  test('of a router with `expects` has what it expects', () => {
    void router({
      expects: { db: given<Db>() },
      context: { inject: { teams: TeamsService } },
      interceptors: [
        async ({ context, next }) => {
          expectTypeOf(context.db).toEqualTypeOf<Db>();
          expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
          await next();
        },
      ],
    });
  });

  test('takes a function typed elsewhere, against a context with fewer keys', () => {
    const audit: AsyncInterceptor<{ teams: TeamsService }> = async ({ context, next }) => {
      expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
      await next();
    };
    void router({
      context: { inject: { teams: TeamsService, members: MembersService } },
      interceptors: [audit],
    });
  });

  test('typed apart against a context the router does not give is refused', () => {
    const needsDb: AsyncInterceptor<{ db: Db }> = ({ next }) => next();
    // @ts-expect-error the router gives no `db`
    void router({ context: { inject: { teams: TeamsService } }, interceptors: [needsDb] });
  });

  test('are listed with NestJS interceptors, a class and an instance, in any order', () => {
    class Timing implements NestInterceptor {
      intercept(_context: ExecutionContext, next: CallHandler) {
        return next.handle();
      }
    }
    const instance: NestInterceptor = { intercept: (_context, next) => next.handle() };
    void router({
      context: { inject: { teams: TeamsService } },
      interceptors: [
        Timing,
        async ({ context, next }) => {
          expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
          return next();
        },
        instance,
      ],
    });
  });

  test("may return anything, which replaces the response, or nothing, which leaves it the endpoint's", () => {
    void router({
      interceptors: [
        async ({ next }) => {
          await next();
        },
        async ({ next }) => ({ wrapped: await next() }),
        // No `next()`: the answer, as a cache gives one.
        () => ({ cached: true }),
      ],
    });
  });

  test("in an endpoint's own `interceptors`, are given what its handler is given: its routers' context under its own", () => {
    const parent = router({
      context: {
        inject: { teams: TeamsService },
        path: z.object({ teamId: z.string() }),
      },
    });
    parent.mutation({
      route: ':teamId/members/:memberId/view',
      inject: { members: MembersService },
      injectOnRequest: { user: decorated<User>(Req()) },
      path: z.object({ memberId: z.number() }),
      interceptors: [
        async ({ context, next }) => {
          expectTypeOf(context.teams).toEqualTypeOf<TeamsService>();
          expectTypeOf(context.members).toEqualTypeOf<MembersService>();
          expectTypeOf(context.user).toEqualTypeOf<User>();
          expectTypeOf(context.path).toEqualTypeOf<{ teamId: string; memberId: number }>();
          // @ts-expect-error not a key of what the endpoint is given
          void context.nope;
          return next();
        },
        { intercept: (_context, next) => next.handle() },
      ],
      handler: () => null,
    });
    const needsDb: AsyncInterceptor<{ db: Db }> = ({ next }) => next();
    parent.mutation({
      route: 'other',
      // @ts-expect-error the endpoint is given no `db`
      interceptors: [needsDb],
      handler: () => null,
    });
  });
});

describe('the request and response of an application type, for async interceptors', () => {
  type Server<Request, Response, Instance> = {
    getHttpAdapter(): HttpServer<Request, Response, Instance>;
  };
  type Real = { headers: Record<string, string>; url: string };
  type Reply = { status: (code: number) => Reply };

  test("are its adapter's, where they are a request and a response", () => {
    expectTypeOf<HttpOf<Server<Real, Reply, { listen(): void }>>>().toEqualTypeOf<{
      req: Real;
      res: Reply;
    }>();
  });

  test("are its app instance's, where its adapter's are Express's empty global ones", () => {
    // As `NestExpressApplication` has them: `Express.Request` is an interface for what an app
    // adds to a request, with no `headers` of its own.
    type Augmentable = { user?: string };
    type ExpressLike = { request: Real & Augmentable; response: Reply };
    expectTypeOf<HttpOf<Server<Augmentable, object, ExpressLike>>>().toEqualTypeOf<{
      req: Real & Augmentable;
      res: Reply;
    }>();
  });

  test('are any, for no application type', () => {
    expectTypeOf<HttpOf<undefined>['req']>().toBeAny();
    expectTypeOf<HttpOf<undefined>['res']>().toBeAny();
  });

  test('are any for an async interceptor, in a program that registers no app', () => {
    expectTypeOf<Parameters<AsyncInterceptor>[0]['req']>().toBeAny();
    expectTypeOf<Parameters<AsyncInterceptor>[0]['res']>().toBeAny();
  });
});
