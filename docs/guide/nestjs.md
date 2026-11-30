---
description: What an endpoint is to the rest of a NestJS app, and how modules, providers, guards, interceptors and adapters apply to it.
---

# How it fits NestJS

nestjs-endpoints is a thin layer over NestJS, not a framework beside it. A router's `query()`
and `mutation()` return a NestJS controller class, and `router()`, a router's `subrouter()` and
`NestjsEndpoints.forRoot()` return a NestJS dynamic module. Everything downstream of those two
facts is NestJS as you know it.

## An endpoint is a controller

Whatever you can do with a controller class, you can do with an <Endpoint>endpoint</Endpoint>:

```ts
// src/endpoints/health.endpoint.ts
import { z } from 'zod';
import router from './router.js';

// a NestJS controller class
export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
```

Its [router](./routers.md) finds the file and lists the class in its module's [`controllers`](https://docs.nestjs.com/modules),
beside the controllers your other modules have. NestJS makes it, injects its providers, and
runs its guards, interceptors and lifecycle hooks as it does a controller's, and [`app.get()`](https://docs.nestjs.com/standalone-applications#retrieving-providers-from-static-modules)
returns its instance. A test can load it as a controller, with only the providers it needs: see
[Testing an endpoint in isolation](./testing.md#isolation).

Each thing a controller says with a decorator is an option of the <Endpoint>endpoint</Endpoint>. See
the [endpoint options](../reference/endpoint.md#options).

## A router is a module

A router is a dynamic module. Give it `providers` and `imports` as you would [`@Module()`](https://docs.nestjs.com/modules).

- **The root router**, made with `router()`, goes to `NestjsEndpoints.forRoot({ router })`.
- **A subrouter**, made with its parent's `subrouter()`, is imported by its parent, which finds
  it.

What a router provides is for its own endpoints and the routers under it. To share a provider
with another module, provide it in a module and import that in both. See [Routers](./routers.md).

## Guards, interceptors, filters and pipes

- **Global ones still apply.** [`app.useGlobalGuards()`](https://docs.nestjs.com/guards#binding-guards), [`APP_INTERCEPTOR`](https://docs.nestjs.com/interceptors#binding-interceptors), [`APP_FILTER`](https://docs.nestjs.com/exception-filters#binding-filters) and the
  like see <Endpoint>endpoints</Endpoint> as they see any controller.
- **Per endpoint**, in its `guards` and `interceptors`, and any other method decorator in
  `decorators`.
- **Per folder**, declare them on the [router](./routers.md).
- **Validation is the endpoint's own.** `path`, `query`, `headers` and `input` are parsed with their Zod
  schemas, so an endpoint needs no [`ValidationPipe`](https://docs.nestjs.com/application/validation#using-the-built-in-validationpipe).

## Errors

Throw NestJS's HTTP exceptions from a handler, as you would from a controller method:

```ts
handler: ({ path, orders }) => {
  const order = orders.find(path.orderId);
  if (!order) {
    throw new NotFoundException();
  }
  return order;
},
```

The library's own failures are HTTP exceptions too, so your exception filters can catch them:
a `ZodValidationException` (`400`) when `path`, `query`, `headers` or `input` fails its schema, and a
`ZodSerializationException` (`500`) when the handler's return value fails `output`. Both carry
the [`ZodError`](https://zod.dev/basics#handling-errors), from `getZodError()`.

## Plain controllers

<Endpoint>Endpoints</Endpoint> and [`@Controller()`](https://docs.nestjs.com/controllers#routing) classes share an app, its modules and its
providers. An [OpenAPI document](../clients/openapi.md) built with `@nestjs/swagger` covers both,
and the [generated clients](../clients/codegen.md) cover endpoints only.

## HTTP adapters

Express, Fastify, and `node:http` through `@nestjs/platform-node` are supported. Nested objects
in search parameters (`?add[a]=1&add[b]=2`) need the adapter's extended query parser. See the
NestJS docs on [query parameters](https://docs.nestjs.com/controllers#query-parameters).
