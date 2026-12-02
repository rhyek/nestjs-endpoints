---
description: Recipes for a coding agent - tell whether a repo uses nestjs-endpoints, add or change an endpoint, route it, give it providers, regenerate and call the client, test it, and find the cause of an error.
search: false
---

<llm-only>

# Agent playbook

Recipes for a coding agent working on an HTTP API built with nestjs-endpoints. Each one links to
the page with the details. The pages sit beside this one, as Markdown.

## Is this repo using it?

Check, in order:

1. `nestjs-endpoints` in the `dependencies` of a `package.json`.
2. Files named `*.endpoint.ts` or `endpoint.ts`, or `router.ts`.
3. A call to `NestjsEndpoints.forRoot(` in the app's root module.

If none of those appear, the library is not in play, and these pages don't apply.

## How to write endpoints here

Write every endpoint you add this way. See
[Recommended architecture](../guide/architecture.md) for the reasons and examples.

1. **The id of what an endpoint acts on is in its URL:** a `$param` segment, declared in `path`,
   never a field of `input`. Several actions on one resource follow it after a `.`: `$orderId.cancel`.
2. **What three or more endpoints in a folder share goes on a `router.ts` there, once:** their
   path parameters (`context.path`), the providers and per-request values they inject
   (`context.inject`, `context.injectOnRequest`), their guards, middleware and interceptors,
   and their `namespace`. A router in a folder under another router's is that router's
   `subrouter()`: it has the context, providers and imports above it, and declares only what it
   adds. A router's guards, middleware and interceptors act on every endpoint under it,
   at any depth. Middleware for a folder's requests is its router's `middleware`, never an
   `app.use()` in `main.ts` that matches the folder's path itself. Code that runs before and
   after a folder's requests with what the router gives (a transaction, timing, an
   `AsyncLocalStorage` scope, loading the folder's entity) is an
   [async interceptor](../guide/async-interceptors.md) in its router's `interceptors`,
   `async ({ context, next }) => { ...; await next(); ... }`, not an interceptor class and
   not code repeated in each handler. One or two endpoints declare what they share themselves.
3. **An endpoint holds its own logic.** Its handler does the work with what it injects directly
   (the database, a queue, a mail client), with `properties`, `methods` and `lifecycle` for its
   own state ([State and lifecycle](../guide/state-and-lifecycle.md)). Write a service only for
   domain knowledge several endpoints need.
4. **`POST` is the default.** Set `method: 'get'` for a health check, a URL a browser or another
   system calls directly, or a response HTTP caches should hold. A read is `router.query()`
   whatever its method.
5. **An outcome the caller must handle is a kind of result:** `output` is a
   [`z.discriminatedUnion()`](https://zod.dev/api#discriminated-unions) with one object per kind, each a `200`. A request the endpoint
   can't serve throws one of NestJS's HTTP exceptions. See
   [Typed result unions](../guide/result-unions.md).
6. **Follow these even where the endpoints around yours don't.** Leave those as they are unless
   you were asked to change them.

## Rules

- **One file, one endpoint.** An endpoint file imports the router of its folder, the nearest
  `router.ts` at or above it (`import router from './router.js'`, or `'../router.js'` when its
  own folder has none), and default-exports one `router.query({...})` (a read) or
  `router.mutation({...})` (a write). Its URL comes from where the file sits under that
  router's folder. A file built with another router fails as the app starts, and the error
  prints the import to use. See [File-based routing](../guide/file-based-routing.md).
- **A router file in a folder under another router's imports its parent, the nearest
  `router.ts` above its own folder,** and default-exports its `subrouter({...})`:
  `import router from '../router.js'` (or `'../../router.js'` when the folder above has none),
  and `export default router.subrouter({ ... })`. See
  [Subrouters](../guide/routers.md#subrouters).
- **The app's root is a `router()`, given to `NestjsEndpoints.forRoot({ router, clients })`
  once.** It is `export default router({...})` in `src/endpoints/router.ts`, with `router`
  imported from `nestjs-endpoints`, and the app module imports it as
  `import router from './endpoints/router.js'`. An app module that has no `forRoot`, and lists a
  router in its `imports`, has that router as its root: give it to `forRoot` as `router`.
  `router()` makes only the top of a tree: the root, a router a regular module imports from
  outside the folders of the app's routers, and a library's router. See
  [Routers](../guide/routers.md#the-root-router).
- **Nothing registers an endpoint file or a router file by hand.** A router serves every
  endpoint file in its folder, and nests the router file of each folder below it. Don't add an
  endpoint to a module's [`controllers`](https://docs.nestjs.com/modules), outside a test that
  [loads it in isolation](../guide/testing.md#isolation).
- **A router file imports nothing that imports its own endpoints or subrouters**, directly or
  through a provider or a guard: that import cycle fails as the app starts.
- **ESM only.** The project has [`"type": "module"`](https://nodejs.org/api/packages.html#type), and its relative imports end in `.js`.
- **No bundling.** File-based routing reads each endpoint file on disk, so the app is built
  with [`tsc`](https://www.typescriptlang.org/docs/handbook/compiler-options.html#using-the-cli) or [`nest build`](https://docs.nestjs.com/cli/usages#nest-build), never Rspack, Webpack or another bundler.
- **`path` and `query` values arrive as strings.** Read them with [`z.coerce.number()`](https://zod.dev/api#coercion),
  [`z.coerce.date()`](https://zod.dev/api#coercion) or [`z.stringbool()`](https://zod.dev/api#stringbool).
- **A new endpoint file is served after the app restarts.** [`nest start --watch`](https://docs.nestjs.com/cli/usages#nest-start) restarts by
  itself; with [`node --watch`](https://nodejs.org/api/cli.html#--watch), `NestjsEndpoints.forRoot` needs `watch: true`. See
  [Development](../guide/development.md).
- **Every Vitest config inlines the package:** [`server.deps.inline: ['nestjs-endpoints']`](https://vitest.dev/config/server#server-deps-inline). See
  [Testing](../guide/testing.md#vitest).
- **Don't edit a generated client.** It is rewritten from the endpoints. Change the endpoint,
  and regenerate.

## Add an endpoint

1. Create `<router folder>/<segments>/<name>.endpoint.ts`. The path from the router's folder is
   the URL: `orders/$orderId.cancel.endpoint.ts` is `POST /orders/:orderId/cancel`, and
   `orders/create.endpoint.ts` is `POST /orders/create`.
2. Import the router of its folder, the nearest `router.ts` at or above the file
   (`import router from './router.js'`, with a `../` for each folder up), and
   `export default router.query({...})` for a read, `router.mutation({...})` for a write,
   with its `path`, `query`, `headers`, `input` and `output` schemas and its `handler`. The `$orderId`
   is declared in `path` (`z.object({ orderId: z.coerce.number() })`), unless a router above
   declares it. See [Writing an endpoint](../guide/endpoints.md) and
   [Endpoint options](../reference/endpoint.md).
3. Give it what it needs with `inject`, and list each provider in the `providers` of the router
   that owns the folder. See [Dependency injection](../guide/dependency-injection.md).
4. Restart the app if it doesn't restart by itself, and regenerate the client if the app has one.

## Serve a `GET`

An endpoint is a `POST` unless it sets `method`. Set `method: 'get'` for a health check, a URL a
browser or another system calls directly, or a response HTTP caches should hold. A `GET` takes no
`input`: its request is `query`. See [HTTP method](../guide/endpoints.md#http-method).

## Change an endpoint's URL

- **A path parameter:** name the file or folder `$name` (`orders/$orderId.endpoint.ts`), and
  add `path: z.object({ orderId: z.coerce.number() })`. A parameter doesn't take the name
  of a route beside it as a value; on Express, create the app with
  [`routeResolutionStrategy: 'specificity'`](https://docs.nestjs.com/controllers#route-conflicts-and-resolution-order). See
  [Path parameters](../guide/file-based-routing.md#path-parameters).
- **A folder that groups files without adding to the URL:** start its name with `_`.
- **A different URL, without moving the file:** set `route` on the endpoint, which is under its
  router's base route, or `baseRoute` on its router. See
  [Changing a route](../guide/file-based-routing.md#changing-a-route-without-moving-the-file).
- **Moving the file:** its router import follows it, to the nearest `router.ts` at or above its
  new place.

## Give a folder its own providers or guards

Put a `router.ts` in the folder that imports its parent, the nearest `router.ts` above the
folder, and default-exports its subrouter: `import router from '../router.js'`, with a `../`
for each folder up, and `export default router.subrouter({ providers, guards })`. The router
above finds it by itself, and its base route is the folder's path under that router's. Then
point every endpoint file in the folder, and in the folders below it up to the next
`router.ts`, at the new router: `import router from './router.js'`, with a `../` for each
folder down. Its `middleware`, `interceptors` and `guards` apply to every endpoint under it.
See [Subrouters](../guide/routers.md#subrouters) and
[Middleware, interceptors and guards](../guide/routers.md#middleware-interceptors-and-guards).

Add one once three endpoints in a folder share a path parameter, an injection, a guard,
middleware or an interceptor.

A guard that treats some of a folder's endpoints differently, such as one that lets a viewer
call the reads and not the writes, stays on the router: mark those endpoints with
[`decorators: [SetMetadata(...)]`](../guide/dependency-injection.md#per-endpoint-decorators), and
read the mark in the guard, with NestJS's [`Reflector`](https://docs.nestjs.com/fundamentals/execution-context#reflection-and-metadata) and `context.getHandler()`. Mark the
endpoints the guard lets through, so that one without the mark is refused. Don't give each
endpoint a guard of its own for it.

A value every endpoint of a router needs goes in the router's `context`: a provider in `inject`,
the current user in `injectOnRequest`, and the path parameter of a `$param` folder in `path`.
A provider the router's [own lifecycle hooks or methods](../guide/routers.md#own) use goes in its
top-level `inject`. A subrouter, made with the parent's `subrouter()`, has the context, with the
parent's `providers` and `imports`: it lists only its own. A router a library exports goes in
the `externalRouters` of one of the app's routers, and has the same; it names what it needs
from the app in `expects`, each typed with `given<T>()`. A router's guards and interceptors are
one instance for every endpoint under it, made with that router's providers. A router that
lists one of its parent's guards, interceptors or providers again gets an instance of its own,
and so does an endpoint that lists one of its routers' guards or interceptors; such a guard
runs twice, the parent's first. See [Router scope](../guide/router-scope.md) and
[Router context](../guide/routers.md#router-context).

## Regenerate and call the client

- **Where it is declared:** `clients` in the app module's `NestjsEndpoints.forRoot`. The app
  writes them once it listens when `NODE_ENV` is `development` or not set (not under a test
  runner), unless `generateClientsOnStart` says otherwise, and rewrites one only when what it
  is generated from changed, such as an endpoint's schema. See
  [When they are written](../clients/codegen.md#when-they-are-written).
- **Without starting the app:** run the project's script for it, or
  `nestjs-endpoints generate <module file>`, with the app module as the app runs it
  (`dist/app.module.js`, or `src/app.module.ts --import <loader>`). See
  [Generating clients](../clients/codegen.md#the-command).
- **Declare clients there, not in `main.ts` or a script.**
- **Calling it:** a method takes one object, `{ path, query, headers, body }`, with the parts the
  endpoint declares. See [Calling the API](../clients/calls.md) and [React Query](../clients/react-query.md).
- **Its shape:** a router with `namespace` nests its operations (`client.shop.recipes.list`).
  A client's `namespaces` limits it to part of the API. See [Namespaces](../clients/namespaces.md).
- **A route missing from a client:** it is a plain controller, or in a namespace the client's
  `namespaces` leaves out.

## Test an endpoint

- **Over HTTP:** start the app with [`Test.createTestingModule`](https://docs.nestjs.com/fundamentals/testing#testing-utilities), and send requests with
  supertest. See [Over HTTP](../guide/testing.md#over-http). Replace a router's or an
  endpoint's guard or interceptor with [`.overrideGuard()`](https://docs.nestjs.com/fundamentals/testing#end-to-end-testing) or [`.overrideInterceptor()`](https://docs.nestjs.com/fundamentals/testing#end-to-end-testing), as in
  plain NestJS.
- **Through the client:** point a generated client at the test app. See
  [Through the generated client](../guide/testing.md#through-the-generated-client).
- **The handler, under the routers above it:** import the router of its folder alone, which
  brings what the routers above it give, and call `invoke()`. No middleware, guards or
  interceptors run. See [Invoking an endpoint directly](../guide/testing.md#invoke). Keep the
  root router file lean: every such test imports it, with what it imports.
- **The handler in isolation:** load the endpoint as a controller, provide everything it and
  its routers inject, and call `invoke()`. See
  [Testing an endpoint in isolation](../guide/testing.md#isolation).

## An error or a 404

[Troubleshooting](../reference/troubleshooting.md) has each error message the library throws or
answers with, and its cause.

</llm-only>
