---
description: Symptoms and causes — routes that 404, validation errors, setup, codegen and import cycles.
---

# Troubleshooting

## Routes

| Symptom | Cause |
| --- | --- |
| A route answers `404` | The file isn't named `<name>.endpoint.ts` or `endpoint.ts`, or doesn't `export default` its endpoint; it is outside the folder of the router it is built with; the app's root router isn't given to `NestjsEndpoints.forRoot({ router })`; or a router above the file sets a [`baseRoute`](../guide/routers.md#base-route), which its URL starts with. The app warns of the first three as it starts, unless `NODE_ENV` is `test`: see the warnings below. |
| A new endpoint answers `404` | A new endpoint file is served after a restart, or in a built app, after a build. With [`node --watch`](https://nodejs.org/api/cli.html#--watch), set `watch: true` in [`NestjsEndpoints.forRoot`](./router.md#nestjsendpoints-forroot). See [Development](../guide/development.md). |
| `<file> default-exports no endpoint, so it serves nothing` warning as the app starts | A file named as an endpoint file has no endpoint as its default export: it is empty, or exports its endpoint by name. `export default` the endpoint. |
| `<file> is in the folder of no router of this app, so it serves nothing` warning as the app starts | The endpoint file is outside the folder of the router it is built with, which serves only the files in its folder; or its router isn't in the app, as a root router not given to `NestjsEndpoints.forRoot({ router })`. Move the file, or give the app the router. `warnOfUnservedEndpoints: false` turns the warning off. |
| `No endpoint files found in <folder>` warning as the app starts | The root router's folder, the one of its `router.ts`, has no endpoint file in it or under it. |
| Routes disappear in production | The build bundles the app into one file. File-based routing needs each file on disk. |

## Requests and responses

| Symptom | Cause |
| --- | --- |
| `400` "Validation failed" on path or search parameters, or headers | `path`, `query` and `headers` values arrive as strings. Use [`z.coerce.number()`](https://zod.dev/api#coercion), [`z.stringbool()`](https://zod.dev/api#stringbool) or [`z.coerce.date()`](https://zod.dev/api#coercion). |
| `400` `Body cannot be empty when content-type is set to 'application/json'`, on Fastify | A request with `Content-Type: application/json` and no body. Send `{}`, or leave the header off. |
| `` a GET endpoint cannot declare `input` `` (or `HEAD`) at startup | An endpoint with `method: 'get'` or `'head'` declares `input`. Its request has no body: use `query`, or another `method`. |
| `` the header `X-Tenant` of `headers` is not in lowercase `` at startup | A request has its headers' names in lowercase. Name the key in lowercase, as `x-tenant`. |
| `` the header `…` of `headers` is not a header name `` at startup | A key of `headers` has a character a header's name can't have, such as a space or a colon. Use lowercase letters, digits and ``!#$%&'*+-.^_`\|~``. |
| `` the header `authorization` of `headers` is one OpenAPI ignores `` (or `accept`, `content-type`) at startup | An OpenAPI document leaves those out of an operation's parameters, so a generated client would not send them. Check `authorization` in a [guard](../guide/nestjs.md#guards-interceptors-filters-and-pipes); a request sets `accept` and `content-type` itself. |
| `` the header `…` of `headers` is not a single value `` at startup | A header has one value. Give it a string, number or boolean schema, not an array or an object. |
| `` answers 302, which an `HttpCode` of its `decorators` sets: an endpoint answers a success status `` at startup | An endpoint answers a success status. Give [`HttpCode()`](https://docs.nestjs.com/controllers#status-code) a 2xx status, or throw a NestJS HTTP exception for another. |
| `` answers 204, which an `HttpCode` of its `decorators` sets, and a response of that status has no body `` at startup | A `204` or `205` response has no body for `output` to describe. Drop `output`, or set another success status. |
| `` a HEAD endpoint cannot declare `output` `` at startup | A `HEAD` response has no body. Drop `output`, and throw an HTTP exception for a status other than a success. |
| A long type error on `handler`: `Type '(…) => …' is not assignable to type 'HandlerMethod<…>'` | The handler's return value doesn't match `output`. The last line of the message names the field. TypeScript reports it on `handler` for a block body ([microsoft/TypeScript#42161](https://github.com/microsoft/TypeScript/issues/42161)): to have it on the value, annotate the return type, as `async (…): Promise<z.input<typeof order>> => { … }`. |
| `500` on a response that looks right | The return value doesn't match `output` (`ZodSerializationException`). |
| `` `output` must be a Zod schema `` at startup | `output` is given something else, such as an object of schemas by status code. Give it one schema; for several kinds of result, a [union](../guide/result-unions.md). |
| `Type 'string' is not assignable to type '"…"'` on a handler that returns a literal, such as `{ result: 'paid' }` | The handler takes no argument, so its literals are typed before `output` is. Take the argument, as `({ path }) => …`, or write the literal `as const`. |
| A response's schema is `{}` or wrong, in the generated client or an OpenAPI document | A [`.transform()`](https://zod.dev/api#transform) in the output schema. Use [`.overwrite()`](https://zod.dev/v4#overwrite), or [`.meta({ type })`](https://zod.dev/metadata#meta). See [Transforms in output schemas](../guide/responses.md#transforms-in-output-schemas). |

## Setup

| Symptom | Cause |
| --- | --- |
| `this app has N routers made with router() and no root` when the app starts | The app imports several routers and has no root. Add [`NestjsEndpoints.forRoot`](./router.md#nestjsendpoints-forroot) to the app module, with the app's root router if it has one. |
| `NestjsEndpoints.forRoot() is called more than once` | An app calls `forRoot` once, in its root module. Every other router is imported as it is. |
| `NestjsEndpoints.forRoot({ router }) takes a router made with router(), imported from its file` | `router` is given something else, such as an options object. Make the root router in its own `router.ts` with [`router()`](./router.md#router), and import it. |
| `NestjsEndpoints.forRoot() is given the router of <file>, which is a subrouter of <parent>` | `forRoot` takes the top of a router tree. Give it the router made with `router()`. |
| `Vitest must process this package to load endpoint files. Add it to "server.deps.inline" in your Vitest config`, in a test run | The Vitest config the run uses doesn't inline the package. Add [the setting](../guide/testing.md#vitest) to each of your Vitest configs. |

## Routers and injections

| Symptom | Cause |
| --- | --- |
| `<file>, found by <router file>, threw as it was imported` as the app starts | The file's own error, which the message quotes. When the error is about reading a router, it is one of the next two. |
| `Cannot access 'router' before initialization`, or `Cannot read properties of undefined (reading 'query')` (or `'mutation'`, or `'subrouter'`) | An import cycle: a router file imports, directly or through a provider or a guard, a file that imports its own endpoints or subrouters. Move what it needs out of that file. |
| `Cannot read properties of undefined` as above, for a file that imports its router by name | A router file default-exports its router: `import router from './router.js'`, not `import { router } from './router.js'`. |
| `does not provide an export named …` as the app starts | Node's own error, on native ES modules, for an import by a name the file doesn't export, such as a router imported as `import { router } from './router.js'`. Import the router file's default: `import router from './router.js'`. |
| `<endpoint file> is in the folder of <router A> but is built with <router B>` | The endpoint is built with another router than the one of its folder, such as one further up. Build it with the router of its folder: the error prints the lines. |
| `<endpoint file> is in the folder of <router file> but is built with another router that file makes` | The router file exports a second router by name, and the endpoint imports that one. Build the endpoint with the router the file default-exports, or give the second router a folder and a `router.ts` of its own. |
| ``externalRouters` lists a router made by another version of nestjs-endpoints``, or `forRoot({ router }) is given` one | A package of the monorepo, such as a library whose router the app lists, installs another version of nestjs-endpoints. Every package that makes or lists routers uses the same version. |
| `<router file> is a subrouter of <router A> but is in the folder of <router B>` | A [subrouter](../guide/routers.md#subrouters) sits in the folder of a router other than its parent. Make it with the `subrouter()` of the router of its folder: the error prints the lines. |
| `<router file> is made with router() but is in the folder of <router>` | A router made with `router()` sits in another router's folder, where it is that router's subrouter. Make it with that router's `subrouter()`, or, for a router a module imports, move it outside the folders of the app's routers. |
| `<router file> exports a router by name, in the folder of <router>` | A router file default-exports its router. |
| `<router file> is a subrouter of <router> outside that router's folder` | A subrouter's file is in a folder under its parent's, which gives it its base route. Move it there, or set its `baseRoute`. |
| `` `path` must be a plain z.object() `` | A router's `context.path`, or the `path` of an endpoint whose router declares some, is behind a transform or a preprocess step. Declare a plain object, and transform each value with its own schema. |
| ``the `path` of its router includes the path parameter `x`, but its URL, …, has no `:x` `` | The endpoint is built with a router that declares `x`, and sits outside the `$x` folder. Move it under that folder, or declare `x` on a [router in the folder](../guide/router-context.md#path-parameters). |
| ``its `path` includes `x`, but its URL, …, has no `:x` `` | The endpoint declares `x` in its own `path`, and nothing in its URL names it. Remove `x`, or add it to the URL: a `$x` folder or file name, or `:x` in `route`. |
| `Nest can't resolve dependencies` of a provider, `in the RouterProvidersModule module` | A router with [subrouters](../guide/what-flows-down.md#context) keeps its `providers` in that module. One of them injects something the router neither provides nor imports. |
| `Nest could not find X element` from [`ModuleRef.get()`](https://docs.nestjs.com/fundamentals/module-ref#retrieving-instances) or [`resolve()`](https://docs.nestjs.com/fundamentals/module-ref#resolving-scoped-providers), in a router with subrouters, or with lifecycle hooks, `properties` or `methods` | The router's providers are in a module of their own. Pass [`{ strict: false }`](https://docs.nestjs.com/fundamentals/module-ref#retrieving-instances), which looks in the whole app. |
| `` `inject`, `context.inject`, `properties` or `methods` declares `x` … `this` has one member of each name `` | The name is already taken on [`this`](./endpoint.md#this), by another declaration, by `handler`, `invoke` or `configure`, or by a lifecycle hook. Rename it. |
| `declares onModuleInit, but NestJS makes it for each request` | An endpoint or a router with a lifecycle hook depends on a request-scoped provider, itself or through a guard, interceptor, pipe or filter of its own or of the app's. Do what the hook does in a provider that is not request-scoped. |
| A `404` for a URL whose value of a path parameter is the name of a route beside it, as `/recipes/featured/view` beside `recipes/featured` | A path parameter doesn't take a [name beside it](../guide/file-based-routing.md#a-name-beside-a-parameter) as a value. Rename the route, or the value. |
| `` has a path parameter beside routes with a name there `` warning as the app starts, and a `404` for a URL of a name | On Express, the route with the parameter was registered first, and answers the name's URLs. Create the app with [`routeResolutionStrategy: 'specificity'`](https://docs.nestjs.com/controllers#route-conflicts-and-resolution-order). |

## Generated clients

| Symptom | Cause |
| --- | --- |
| Nothing is regenerated after an endpoint changes | The app has not restarted, or it does not [write its clients as it starts](../clients/codegen.md#when-they-are-written): `NODE_ENV` is set to a value other than `development`, `generateClientsOnStart` is `false`, or the app never calls `listen()`; or the route isn't in that client, because it is a plain controller's, or in a namespace the client's `namespaces` leaves out. [`nestjs-endpoints generate`](../clients/codegen.md#the-command) writes every client. |
| An endpoint is in no generated client | It is a plain controller's route, or in a namespace the client's `namespaces` leaves out. |
| `Unsupported JSON Schema keyword "…" in operation "…" at …` | A schema of that operation, at that place of the OpenAPI document, has a keyword the clients can't type, one added with `.meta()`. Remove it, or describe the value with Zod. |
| `nestjs-endpoints generate` fails with `could not load` a `.ts` file | Node cannot run the file by itself. Name the file a build wrote, such as `dist/app.module.js`, or give a TypeScript loader with `--import`. |
| `Two operations resolve to the same wrapper property` | Two operations have the same name in the same namespace. Rename an endpoint file, or a namespace. See [How names are derived](../clients/namespaces.md#how-names-are-derived). |
| An operation keeps its full name inside its namespace, such as `client.shop.recipes.shopRecipes` | A bare `endpoint.ts` whose URL is the namespace itself. Give the file a name of its own. |
| A generated React Query client fails to compile under [`noUnusedLocals`](https://www.typescriptlang.org/tsconfig/#noUnusedLocals) with `'…' is declared but never used` (TS6196) | One operation's name is another's followed by `Input`, `Response` or `Responses`, as for the routes `/foo/:id` and `/foo/input`, so their type names meet. Rename one of the routes. |
| `useApiClient must be used within an <ApiClientProvider>` | No `<ApiClientProvider>` above the component. |
| Type errors about [`XMLHttpRequest`](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest) or `BodyInit` in a generated client | The project compiles without the `dom` lib. Add it: [`"lib": ["esnext", "dom"]`](https://www.typescriptlang.org/tsconfig/#lib). |
