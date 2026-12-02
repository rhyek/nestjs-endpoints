---
description: Every option of a router's query() and mutation(), and what the handler receives.
---

# Endpoint options

```ts
export default router.query({ /* options */ });
export default router.mutation({ /* options */ });
```

An endpoint is built with the `query()` or `mutation()` of the [router](./router.md) of its
folder, imported from its `router.ts`. Both builders take the same options and return a NestJS
controller class: the endpoint file's default export, which its router finds. `query()` is for
reads and `mutation()` for writes; the choice decides the hooks the
[React Query client](../clients/react-query.md) generates.

## Options

| Option | Type | |
| --- | --- | --- |
| `handler` | function | Required. Receives [one object](#the-handler), and returns the response body or a promise of it. |
| `path` | Zod object schema | The path parameters. Its keys must match the `:names` in the URL. |
| `query` | Zod object schema | The search parameters, on any method. |
| `headers` | Zod object schema | The headers, each key a header name in lowercase. Headers it doesn't name are ignored. |
| `input` | Zod schema | The JSON body. Its [`.meta({ description })`](https://zod.dev/metadata#meta) describes the request body in an OpenAPI document. Not on a `'get'` or `'head'` endpoint, whose request has no body. |
| `output` | Zod schema | The body of the success response. For several kinds of result, a [union](../guide/result-unions.md). Its `.meta({ description })` describes the response in an [OpenAPI document](../clients/openapi.md). Not on a `'head'` endpoint, whose response has no body. |
| `method` | `'get' \| 'head' \| 'post' \| 'put' \| 'patch' \| 'delete' \| 'options'` | The HTTP method. Defaults to `'post'`. See [HTTP method](../guide/endpoints.md#http-method). |
| `route` | `string` | A path of its own, under the router's base route, in place of the one from the file's location, with [path parameters](../guide/file-based-routing.md#path-parameters) as `:name`. |
| `inject` | object of provider classes or `decorated<T>()` | Providers, as a constructor would inject them. See [Dependency injection](../guide/dependency-injection.md). |
| `injectOnRequest` | object of `decorated<T>()` | Per-request values, as parameter decorators would inject them. |
| `guards` | array of guard classes or instances | Guards for the endpoint, run after those of its routers. |
| `interceptors` | array of interceptor classes or instances, and [async interceptors](../guide/async-interceptors.md) | Interceptors for the endpoint, in the order it lists them, run inside those of its routers. An async interceptor is given what the endpoint's handler is given. |
| `decorators` | `MethodDecorator[]` | Decorators for the handler method, such as [`SetMetadata('audit', 'refund')`](https://docs.nestjs.com/fundamentals/execution-context#low-level-approach). Guards and interceptors they add run after those in `guards` and `interceptors`. |
| `properties` | function that returns an object | Properties of the endpoint's instance, as a controller's fields are, read from [`this`](#this). The function is called for each instance. A getter or a setter among them keeps the instance as its `this`. |
| `methods` | object of functions | Methods of the endpoint's instance, as a controller's are, called on [`this`](#this). |
| `lifecycle` | object of functions: `onModuleInit`, `onApplicationBootstrap`, `onModuleDestroy`, `beforeApplicationShutdown`, `onApplicationShutdown` | [Lifecycle hooks](https://docs.nestjs.com/fundamentals/lifecycle-events), called as a controller's are, with the endpoint's instance as [`this`](#this). |
| `summary` | `string` | The operation's summary in an [OpenAPI document](../clients/openapi.md), and in the doc comment of its clients' methods. |
| `description` | `string` | The operation's description, beside its summary. See [Descriptions](../clients/descriptions.md). |
| `tags` | `string[]` | OpenAPI tags, added to the one the operation gets [from its router](../clients/openapi.md#what-an-endpoint-contributes). |

`path`, `query` and `headers` take an object schema, bare or behind a transform or preprocess step.
Each property of `headers` is a single value, such as a string, a number or a boolean, named as
a header is: lowercase letters, digits and ``!#$%&'*+-.^_`|~``. It can't be `authorization`,
`accept` or `content-type`, which an OpenAPI document leaves out of an operation's parameters.

## The handler

The handler receives one object:

| Key | Present when | Value |
| --- | --- | --- |
| `path` | `path` is declared, by the endpoint or by [its router](../guide/routers.md#router-context) | The parsed path parameters. |
| `query` | `query` is declared | The parsed search parameters. |
| `headers` | `headers` is declared | The parsed headers. |
| `input` | `input` is declared | The parsed body. |
| `rawInput` | `input` is declared | The body before parsing. |
| `schemas` | always | The Zod schemas: `{ path?, query?, headers?, input? }`. |
| your own keys | | Everything from `inject` and `injectOnRequest`, and from the [router's](../guide/routers.md#router-context), by name. |

## `this`

A handler, a method or a hook in `lifecycle` written as a method, and not as an arrow function, has
the endpoint's instance as `this`:

```ts
export default router.query({
  inject: { users: UsersService },
  path: z.object({ id: z.coerce.number() }),
  properties: () => ({ cache: new Map<number, User>() }),
  methods: {
    find(id: number) {
      return this.cache.get(id) ?? this.users.find(id);
    },
  },
  lifecycle: {
    onModuleInit() {
      this.cache.clear();
    },
  },
  handler({ path }) {
    return this.find(path.id);
  },
});
```

`this` has what `inject` gives, the [router's](../guide/routers.md#router-context) included, with the
endpoint's `properties` and `methods`. What a request gives (`path`, `query`, `headers`, `input` and
`injectOnRequest`) is the handler's argument only. Nothing else in the options has `this`, not
even the `properties` function. TypeScript types `this` under [`strict`](https://www.typescriptlang.org/tsconfig/#strict) or [`noImplicitThis`](https://www.typescriptlang.org/tsconfig/#noImplicitThis).

An endpoint that depends on a request-scoped provider, itself or through a guard, interceptor,
pipe or filter of its own or of the app's, is made for each request, and its `properties` with
it. Its routers' guards and interceptors don't count.

## Behavior

- An endpoint answers `200`, a `POST` included, or the success status an
  [`HttpCode()`](https://docs.nestjs.com/controllers#status-code) among its `decorators` sets,
  which is 2xx. Its handler answers another status by throwing one of
  [NestJS's HTTP exceptions](../guide/nestjs.md#errors).
- A `204` or `205` has no body, so an endpoint that answers one takes no `output`, sends no
  content type, and the generated client's `data` for it is `void`. Its handler returns
  nothing: a value it returns fails the request.
- A request without a body reads as `{}`, unless `input` accepts a missing body.
- `path`, `query` and `headers` values arrive as strings. Coerce them: [`z.coerce.number()`](https://zod.dev/api#coercion),
  [`z.coerce.date()`](https://zod.dev/api#coercion), and [`z.stringbool()`](https://zod.dev/api#stringbool) for booleans. [`z.coerce.boolean()`](https://zod.dev/api#coercion) reads the string
  `'false'` as `true`.
- An array in `query` takes repeated keys, `?tags=a&tags=b`. A single `?tags=a` reads as a
  one-item array.
- A request that fails `path`, `query`, `headers` or `input` is answered `400`, with a
  `ZodValidationException`.
- The response is parsed with `output` before it is sent, which strips the keys the schema
  doesn't declare. A return value that fails it is answered `500`, with a
  `ZodSerializationException`.
- Without `output`, the response is sent unvalidated, and the generated client types it as `unknown`.
- A `HEAD` endpoint answers its success status, or the status of an HTTP exception its handler
  throws, with no body. Its handler returns nothing: a value it returns does not compile, and
  fails the request. The generated client's `data` for it is `void`.
- A `null` response is sent as the JSON `null`.

## `invoke()`

Every endpoint class has an `invoke()` method, which runs the endpoint without HTTP. See
[Invoking an endpoint directly](../guide/testing.md#invoke).

```ts
invoke({ path, query, headers, input });
```

Each key takes the raw value for the endpoint's option of the same name. Keys, and the argument
itself, may be left out: validation refuses a missing value a schema requires, with a
`ZodValidationException`, as it refuses a request.

## Helpers

| Export | |
| --- | --- |
| `decorated<T>(decorator)` | Pairs a NestJS property or parameter decorator with the type the handler should see. For `inject` and `injectOnRequest`. |
