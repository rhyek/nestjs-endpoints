---
description: What the nestjs-endpoints package exports.
---

# Exports

Everything is exported from the package's root:

```ts
import {
  router,
  given,
  decorated,
  NestjsEndpoints,
  setupCodegen,
  ZodValidationException,
  ZodSerializationException,
} from 'nestjs-endpoints';
```

## Endpoints

| Export | |
| --- | --- |
| [`decorated`](../guide/dependency-injection.md) | Pairs a NestJS decorator with a TypeScript type, for `inject` and `injectOnRequest`. |

## Routers

| Export | |
| --- | --- |
| [`router`](./router.md#router) | Makes the top of a router tree, the app's root router among them. Its `query()` and `mutation()` build its [endpoints](./endpoint.md), each a NestJS controller class, and its `subrouter()` makes the routers under it. |
| [`NestjsEndpoints`](./router.md#nestjsendpoints-forroot) | `NestjsEndpoints.forRoot()` sets the library up in the app's root module, with its root router. |
| [`given`](../guide/routers.md#a-router-from-another-package) | Types a name in a router's `expects`. |

## Clients

| Export | |
| --- | --- |
| [`setupCodegen`](../clients/codegen.md#the-command) | Writes an app's clients from a script: those its `forRoot` declares, or those it is given. |

## Exceptions

| Export | |
| --- | --- |
| `ZodValidationException` | Thrown when `path`, `query`, `headers` or `input` fails its schema. A [`BadRequestException`](https://docs.nestjs.com/exception-filters#built-in-http-exceptions), answered `400`. |
| `ZodSerializationException` | Thrown when a return value fails `output`. An [`InternalServerErrorException`](https://docs.nestjs.com/exception-filters#built-in-http-exceptions), answered `500`. |

Both have a `getZodError()` method, which returns the [`ZodError`](https://zod.dev/basics#handling-errors).

## Types

| Export | |
| --- | --- |
| `NestjsEndpointsOptions` | The options of `NestjsEndpoints.forRoot()`. |
| `ClientOptions` | One [client](../clients/codegen.md#set-it-up): an entry of `clients`. |
| `ClientsOption` | What `clients` takes: a list of clients, or a function that returns one or a promise of one. |
| `EndpointRouterOptions` | The [options](./router.md#options) of a router: what `router()` and a router's `subrouter()` take. |
| `EndpointRouter` | A router: what `router()` and a router's `subrouter()` return. |
| `ListedRouter`, `RegisteredRouter` | An entry of a router's [`externalRouters`](../guide/routers.md#a-router-from-another-package), and what a router's `register()` returns. |
| `EndpointBuilder`, `EndpointBuilders` | The types of a router's `query` and of its `query` and `mutation` together. |

## OpenAPI helpers

| Export | |
| --- | --- |
| `ApiParams`, `ApiQueries` | Decorators that document a Zod object schema as path or query parameters. Endpoints apply them for you. Without `@nestjs/swagger` installed they do nothing. |
