# Changelog

## 3.3.0

### Features

- **A fetch client, `type: 'fetch'`**, which sends through `fetch` in a browser, Node or anywhere else, with nothing to install. See [fetch client](docs/clients/fetch.md).
- **Every client takes the same config, `baseURL`, `headers`, `credentials` and `options`, and has `client.interceptors`** for its requests, results and errors. See [Calling the API](docs/clients/calls.md).
- **A client retries a failed query with `retry`, given per call or for every call, and never a mutation.** See [Retries](docs/clients/calls.md#retries).
- **A React Query client's operations carry their whole request as JSON Schema, in `schemas.path`, `schemas.query`, `schemas.headers` and `schemas.input`**, path parameters and headers included. See [Request schemas](docs/clients/react-query.md#request-schemas).
- **A request that gets no response throws a `ConnectionError`, on every client**, which `isConnectionError()` recognizes, with fetch's or axios's own error as its `cause`. See [Errors](docs/clients/calls.md#errors).
- **An endpoint declares the headers it reads in `headers`**, a Zod object its handler gets parsed, as `query`, and a generated client's call takes them, typed, in `headers`. See [The request](docs/guide/endpoints.md#the-request).
- **An endpoint takes a `description`**, beside its `summary`, for its operation in the OpenAPI document and its clients' methods. See [Descriptions](docs/clients/descriptions.md).
- **An endpoint answers the success status an `HttpCode()` among its `decorators` sets**, which the OpenAPI document and the clients have in place of `200`, and the handler of one that answers `204` or `205` returns nothing. See [Responses](docs/reference/endpoint.md#options).
- **An endpoint's `method` takes `'head'` and `'options'`**, and a `HEAD` endpoint has no `input` or `output` and its handler returns nothing. See [HTTP method](docs/guide/endpoints.md#http-method).
- **A file in a router's folder that is built with another router fails as the app starts, with the lines that fix it.** See [Subrouters](docs/guide/routers.md#subrouters).
- **An import cycle through a router file fails as the app starts, naming the file and the router that found it.** See [Troubleshooting](docs/reference/troubleshooting.md#routers-and-injections).
- **The app warns as it starts of an endpoint file no router of it serves**, as one outside its router's folder, when `NODE_ENV` is `development` or not set, unless `warnOfUnservedEndpoints` is off. See [Router options](docs/reference/router.md).
- **A router's and an endpoint's `interceptors` take async functions, which run before and after the rest of the request around `await next()`, with what the handler is given, and may replace the response.** See [Async interceptors](docs/guide/async-interceptors.md).
- **An app types its async interceptors' `req` and `res` by declaring its application type, as `NestExpressApplication`, in `Register`.** See [Async interceptors](docs/guide/async-interceptors.md).
- **`nestjs-endpoints skills sync` links the package's skill into your repository for Claude Code and Codex**, from any folder of a single app or a monorepo, so an upgrade updates the docs an agent reads. See [Built for agents](docs/ai/overview.md).

### Fixes

- **An endpoint that returns a `StreamableFile` sends it with its own content type**, not JSON's.
- **A client that fails to generate stays as it was on disk**, so the app that imports it keeps building until a generation succeeds.
- **An app writes its clients once it listens**, so a page the new client reloads finds the API up; an app that never calls `listen()` writes none. See [When they are written](docs/clients/codegen.md#when-they-are-written).
- **A generated client's methods and React Query hooks show the endpoint's route, summary and description on hover.**
- **The headers of a call's `options` are sent**, over the client's own. See [Per-call options](docs/clients/calls.md#per-call-options).
- **An app on Linux under `node --watch` with `watch` on serves every endpoint file you add, not only the first.**
- **An endpoint file that an endpoint of another router imports is served by its own router.**
- **A handler that takes its argument can return a literal for an enum or a union in its `output`**, as `{ status: 'paid' }`, without `as const`.
- **The OpenAPI document has every path parameter of an endpoint's URL**, as a string where its `path` doesn't declare it.
- **The OpenAPI document has an endpoint's own success response, whatever other responses its decorators add.**
- **A schema whose `.meta({ id })` has a `/` or a `~` is in the OpenAPI document and the generated clients.**
- **React Query hooks no longer loop until React throws `Maximum update depth exceeded` on `@tanstack/react-query` 5.107 and later.**
- **A call with a missing or empty path parameter throws instead of requesting another endpoint's URL.**
- **Generated types drop the `@type` tags that repeated each type, and their trailing semicolons.**

### Breaking changes

- **Importing the package throws on a Node.js version other than 24.22+ or 26.9+**, which leaves out 25 and 26.0–26.8: upgrade Node.js. See [Node.js versions](docs/reference/node-versions.md).
- **The package no longer exports `z`**: import it from `zod`, which the app already installs.
- **The React Query client sends through fetch**, and has no `client.axios`: pass `fetch` in place of an axios instance, move axios interceptors to `client.interceptors`, give `credentials: 'include'` for `withCredentials`, and give a call's `options` as `RequestInit`. See [React Query](docs/clients/react-query.md).
- **On the axios client, a request that gets no response throws a `ConnectionError`** in place of axios's own error: check it with `isConnectionError()`, and read axios's error from its `cause`. See [Errors](docs/clients/calls.md#errors).
- **`interceptors` is taken at the top of every client, as `axios` is**: rename a top-level namespace, or an operation outside any namespace, of that name. See [Namespaces](docs/clients/namespaces.md#how-names-are-derived).
- **The axios client's `createApiClient` takes its instance, or axios defaults, under `axios`**: replace `createApiClient(instance)` with `createApiClient({ axios: instance })`, `withCredentials: true` with `credentials: 'include'`, and move every other axios default but `baseURL` and `headers`, such as `timeout`, under `axios`. See [axios client](docs/clients/axios.md#create-a-client).
- **A generated client names each operation's body type `<Operation>Input` and its response type `<Operation>Output`**: replace `<Operation>Body` and `<Operation>Status200` with them. See [Codegen](docs/clients/codegen.md).
- **A generated client types a `z.record()` keyed by a `z.enum()` as a `Partial<Record<…>>` of the enum's keys**: index it with those keys, not any string.
- **A generated client types a body without `input`'s read-only properties as `<Operation>RequestBody`, and a response without `output`'s write-only ones as `<Operation>ResponseBody`**: use those names where `<Operation>Input` or `<Operation>Output` typed such a body or response. See [What is written](docs/clients/codegen.md#what-is-written).
- **A generated client types an `input` or `output` that is a schema with its own `.meta({ id })` whole, read-only and write-only properties included**: send or read such a property where the client asks for it, or give the endpoint a schema without it.
- **A generated client has no type of its own for a `query` or `path` object with a `.meta({ id })`**: use `<Operation>Query` or `<Operation>Path`.
- **A generated client names the enum of a path or query parameter `<operation><Parameter>Enum`**, as `ordersListSortEnum` and its `OrdersListSortEnumKey`: rename imports of `ordersListSort` and `OrdersListSortKey`.
- **The React Query client's `InputSchema` type is `RequestSchema`**: rename it where you import it. See [Request schemas](docs/clients/react-query.md#request-schemas).
- **The React Query client asks for `@tanstack/react-query` 5.102 or later**, whose `queryClient.query()` its route loaders use: upgrade it. See [React Query](docs/clients/react-query.md#outside-react).
- **An endpoint whose `decorators` set a status outside 2xx with `HttpCode()`, or a `204` or `205` beside an `output`, fails as the app starts**: throw a NestJS HTTP exception for that status, or drop `output`.
- **An endpoint's `output` is one Zod schema, and the handler's `response()` and the `EndpointResponse` export are gone**: for several kinds of result, make `output` a `z.discriminatedUnion()`; for another status, throw a NestJS HTTP exception. See [Typed result unions](docs/guide/result-unions.md).
- **An endpoint's path parameters are `path`, and its URL is `route`**: rename an endpoint's `path` to `route`, then `params` to `path` in endpoints, handlers, a router's `context` and `invoke()`, and `basePath` to `baseRoute` in `router()`, `subrouter()` and `register()`.
- **An endpoint validates a request's `path`, `query`, `headers` and `input` in that order, and answers the first that fails**: expect the error of `path` or `query`, not `input`, for a request invalid in its body and in one of those.
- **An endpoint's `injectMethod` and `injectAtRequest` are removed**: rename them to `injectOnRequest`.
- **Endpoints and nested routers are built with the router they belong to**: replace `endpoint.query()`, `router.endpoint.query()` and `child()` with `router.query()`, `router.mutation()` and `router.subrouter()`, where `router` is the default import of the nearest `router.ts`. See [Routers](docs/guide/routers.md).
- **The app's root router is a `router()` in a file of its own, given to `NestjsEndpoints.forRoot({ router })`**: move what `forRoot({ router: { … } })` took to `src/endpoints/router.ts`. See [The root router](docs/guide/routers.md#the-root-router).
- **`EndpointRouter.create()` is `router()`, and a router's folder is its file's**: remove `rootDirectory`, and make a router inside another router's folder that router's `subrouter()`. See [Subrouters](docs/guide/routers.md#subrouters).
- **A router's file is `router.ts`**: rename a `router.module.ts` or `<name>.router.module.ts` to `router.ts`, with the imports of it.
- **A router made with `router()` is at `/` unless it sets `baseRoute`, and its `namespace: true` is that base route's last segment, or `root` at `/`**: give a router a module imports the `baseRoute` its folder's name gave it. See [Base route](docs/reference/router.md#options).
- **A router lists the routers of other packages in `externalRouters`, typing what they expect with `given<T>()`**: rename `routers` and `EndpointRouter.given()`. See [A router from another package](docs/guide/routers.md#a-router-from-another-package).
- **A router made by an earlier version of the package can't be listed in `externalRouters` or given to `forRoot`**: upgrade every package of your monorepo that makes or lists routers to 3.3.0 together.
- **A router serves only the endpoint files in its folder, and its `endpoints` option is removed**: move each endpoint that a router's `endpoints` or a module's `controllers` listed to a `<name>.endpoint.ts` of its own in a router's folder, default-exported and built with that router; its `route` is then under the router's `baseRoute`. See [Endpoint options](docs/reference/endpoint.md#options).
- **Installing the package no longer writes coding-agent files**: run `npx nestjs-endpoints skills sync` once and commit the links, which also removes the files 3.2.0 wrote, and drop `nestjs-endpoints` from pnpm's `allowBuilds` or bun's `trustedDependencies`. See [Built for agents](docs/ai/overview.md).
- **The docs inside the package are in `agent-skills/nestjs-endpoints/docs/`**; `require.resolve('nestjs-endpoints/docs/llms.txt')` still finds them.
- **The `nestjs-endpoints-refactor` skill is removed**: `skills sync` deletes the copy 3.2.0 wrote, unless you edited it.

## 3.2.0

### Features

- **An app declares its clients in `NestjsEndpoints.forRoot({ clients })`, and writes them as it starts in development**, or wherever `generateClientsOnStart` says. See [Generating clients](docs/clients/codegen.md#when-they-are-written).
- **`nestjs-endpoints generate <module file>` writes an app's clients without starting it.** See [The command](docs/clients/codegen.md#the-command).
- **`setupCodegen(app)` with no `clients` writes those `forRoot` declares.** See [The command](docs/clients/codegen.md#the-command).
- **A router lists the routers it doesn't find in its folders in `routers`**, as those a library of your monorepo exports, and each has its `context`, providers, middleware, guards and interceptors. See [A router from another package](docs/guide/routers.md#a-router-from-another-package).
- **`router.register({ basePath })` places a listed router**, and a library's router names what the app gives its endpoints in `expects`. See [What it expects from the app](docs/guide/routers.md#a-router-from-another-package).
- **The types `ClientOptions`, `ClientsOption`, `ListedRouter` and `RegisteredRouter` are exported**, for a client, for `clients`, and for a router another lists. See [Exports](docs/reference/exports.md#types).
- **Generating a client again rewrites only the files that changed.**
- **The app warns as it starts when its root router finds no endpoint files, and of an endpoint file that default-exports no endpoint.**

### Fixes

- **Generating a client no longer fails in a project that installed the package recently.**
- **A client for an API with no endpoints compiles.**
- **The module a React Query client's `customOptions` names keeps your edits when the client is generated again.**
- **An `endpoint.ts` at the root of a router whose `basePath` is `/` is served at `/`.**
- **An endpoint at `/` is `root` in the generated client, which then compiles.**
- **An `output` status map made with `Object.create(null)` is read as a status map.**
- **A client that fails to generate says why, with the error of the Kubb plugin that failed.**
- **A generated client exports `ResponseError` beside an app schema whose name only resembles it**, such as `responseerror`.
- **The coding-agent files a prerelease of the package wrote are refreshed when you upgrade.**
- **The library's log lines read `[nestjs-endpoints] <message>`, with no name repeated.**
- **A page open under a dev server keeps working when its React Query client is generated again**, where it failed with `useApiClient must be used within an <ApiClientProvider>`.

## 3.1.1

### Fixes

- **A test can replace a router's guards and interceptors with NestJS's `overrideGuard()` and `overrideInterceptor()`.** See [Testing](docs/guide/testing.md#over-http).

## 3.1.0

### Features

- **A router declares the path parameters of its folder in `context.params`**, and every endpoint built with its `endpoint` receives them, validated and typed. See [Router context](docs/guide/routers.md#router-context).
- **`router.child()` creates a nested router that inherits its parent's `context`, `providers` and `imports`**, through every level. See [Router scope](docs/guide/router-scope.md).
- **An endpoint may declare a key its router injects, and its own wins.**
- **A router file can be named `router.ts`**, and `router.module.ts` keeps working. See [Routers](docs/guide/routers.md#subrouters).
- **Endpoints and routers take NestJS's lifecycle hooks in `lifecycle`**, such as `lifecycle: { onModuleInit() {} }`, and a router starts after the routers above it. See [Endpoint options](docs/reference/endpoint.md#options).
- **A child router loads by itself in a test with everything the routers above it give**, and none of their endpoints. See [Testing](docs/guide/testing.md).
- **A router's guards and interceptors are one instance for every endpoint under it**, made with what that router provides, and a router that lists one again has its own. See [Router scope](docs/guide/router-scope.md).
- **Endpoints take `guards` and `interceptors`**, which run after those of their routers. See [Endpoint options](docs/reference/endpoint.md#options).
- **Endpoints and routers declare `properties` and `methods`, and a handler, method or hook written as a method reads them, and what is injected, from `this`.** See [`this`](docs/reference/endpoint.md#this).
- **A router's `inject` is for its own lifecycle hooks and methods**, and its endpoints get what its `context` gives. See [Router options](docs/reference/router.md#options).
- **The docs recommend an architecture, and a `/nestjs-endpoints-refactor` skill reworks an API to it.** See [Recommended architecture](docs/guide/architecture.md).

### Fixes

- **A router's guard or interceptor that depends on a request-scoped provider no longer makes the endpoints under it for each request**, so their lifecycle hooks run.
- **A router file in a `$param` folder gets the path parameter in its base path**, as in `/clinics/:clinicId`.
- **`invoke()` can leave out `params` that have no required key**, as it can `query`.
- **A router's middleware runs for an endpoint at the router's own base path**, as an `endpoint.ts` in its folder.
- **An endpoint whose `path` has a wildcard, or text beside a parameter as in `files/:name.json`, gets the right OpenAPI path, operation name and path parameters.**
- **A router's middleware runs for its endpoints that have a version of their own**, and its `exclude` works, in an app with versions in its URLs.

### Breaking changes

- **A router's guards and interceptors are made with that router's providers and imports**, not those of the routers under it. One that injects what only a router under it provides fails at startup: provide it on the router that lists the guard.
- **`invoke()` takes one object, `{ params, query, input }`, each key optional.** Move the input under `input`: `invoke(body, { params })` becomes `invoke({ params, input: body })`. See [`invoke()`](docs/reference/endpoint.md#invoke).
- **A router's `endpointConfig` is renamed `context`**, which takes `params` too. Rename the key. See [Router context](docs/guide/routers.md#router-context).
- **`EndpointRouterModule` is renamed `EndpointRouter`**, and the deprecated `EndpointsRouterModule` and `register()` are removed. Rename the import, and call `create()`.
- **`getHttpPathPascalName`, `getEndpointHttpPath`, `getCallsiteFile` and `moduleAls` are not exported**: they were the library's internals.
- **`schema()` is removed: a schema's `.meta({ description })` describes its response in the OpenAPI document**, as in `201: created.meta({ description: 'Created' })`, and an `input`'s describes the request body. See [Responses](docs/guide/endpoints.md#responses).
- **Routers have no `exports`.** Provide what another module needs in a module, and import it in both.
- **A router file is one that exports a router.** Import a module that a `router.module.ts` default-exports where the app needs it.
- **A router's `endpoints` refuses an entry that is not an endpoint.** Remove it, or list a controller in a module's `controllers`.
- **A namespace is a name: letters, digits, `-` and `_`, starting with a letter.** A router whose `namespace: true` finds none, or one that isn't a name, stops the app from starting: give `namespace` a string.
- **A router's `description` needs `namespace` on the same router.** Add `namespace`, or remove the description.
- **An `inject` key cannot be named `handler`, `invoke`, `configure` or as a lifecycle hook.** Rename the key.
- **An endpoint cannot declare one key in both `inject` and `injectOnRequest`**, as a router cannot. Remove it from one of them.
- **An endpoint whose `params` declare a key its URL lacks stops the app from starting.** Remove the key, or add it to the URL.
- **A nested router's guards and interceptors run after those of the routers above it.**
- **Two router files in one folder that both export a router stop the app from starting**, as `a.router.module.ts` beside `b.router.module.ts`. Keep one of them.
- **A path parameter doesn't take the name of a route beside it as its value**: `/recipes/featured/view` is a 404 beside `recipes/featured`. On Express, create the app with `routeResolutionStrategy: 'specificity'`. See [Path parameters](docs/guide/file-based-routing.md#a-name-beside-a-parameter).
- **A router created in a file named `router.ts` takes its folder's name as base path, and is found by the router of a folder above it**, as one in a `router.module.ts` is. Set `basePath`, or rename the file, to keep its routes where they were.

## 3.0.0

### Features

- **Endpoints take path parameters: declare them with `params`, and in file-based routing prefix a file or folder segment with `$`**, as in `recipes/edit/$recipeId.endpoint.ts` for `/recipes/edit/:recipeId`. See [File-based routing](docs/guide/file-based-routing.md#path-parameters).
- **Endpoints declare search parameters with `query`, on any method**, and react-query operations carry them as `schemas.query`. See [Queries and mutations](docs/guide/endpoints.md).
- **A router's `namespace` nests its endpoints in the generated clients**, as `client.shop.recipes.create(...)` next to `client.shop.recipes.useCreate()`. See [Namespaces](docs/clients/namespaces.md).
- **A client's `namespaces` limits it to those top-level namespaces**, so one app can generate a narrower client for each front end. See [Per-client namespace filter](docs/clients/namespaces.md#a-client-per-front-end).
- **A router module declares `inject` and `injectOnRequest` once for its endpoints**, in `endpointConfig`. See [Router context](docs/guide/routers.md#router-context).
- **Each react-query client operation carries its `queryOptions` / `queryKey` or `mutationOptions` / `mutationKey`, bound to the client instance**, so route loaders can use `queryClient.ensureQueryData(...)` outside React. See [react-query](docs/clients/react-query.md).
- **Generated clients make their requests with Kubb's own axios client**: each exports `ResponseError` and `isResponseError`, and a call's `.unwrap()` resolves to the body alone. See [Codegen](docs/clients/codegen.md).
- **Endpoints handle up to 10% more requests per second.**
- **Works with NestJS's Node adapter (`@nestjs/platform-node`)**, alongside Express and Fastify.
- **Works with TypeScript 7.**
- **`@nestjs/swagger` is an optional peer dependency**: install it only to build an OpenAPI document. See [OpenAPI](docs/clients/openapi.md).
- **Installing the package gives coding agents a rules file and a skill that point them at its docs**, which ship inside the package with an `llms.txt` index. See [Built for agents](docs/ai/overview.md).

### Fixes

- **File-based routing now works when the project path contains a space**, and on Windows.

### Breaking changes

- **`endpoint()` is replaced by `endpoint.query()` and `endpoint.mutation()`, which decide whether the react-query client gives an operation query or mutation hooks.** Rename each `endpoint(` to the builder for its kind. See [Queries and mutations](docs/guide/endpoints.md).
- **Endpoints are POSTs by default, and `input` is always the JSON body.** Send a read's input as the body, or add `method: 'get'` to an endpoint that must stay a GET and declare its input as `query`.
- **This package is now ESM-only.** Set `"type": "module"` in your project; CommonJS is no longer supported.
- **`setupOpenAPI` and `setupCodegen`'s `openapi` option are removed.** Build the document with `@nestjs/swagger`'s `SwaggerModule.createDocument()`, which finds everything it needs on the endpoints. See [OpenAPI](docs/clients/openapi.md).
- **NestJS >= 12 is required, and `@nestjs/swagger` >= 12 where it is installed.** Run `nest upgrade` to migrate.
- **Node.js >= 24.22 is required.**
- **TypeScript >= 6 is required.**
- **The library is set up with `NestjsEndpoints.forRoot` in the app's root module, and an app that imports several routers does not start without it.** Replace the app module's `EndpointRouterModule.create({ … })` with `NestjsEndpoints.forRoot({ router: { … } })`. See [Setup](docs/guide/getting-started.md#set-up-the-app-module).
- **Under Vitest, file-based routing needs `nestjs-endpoints` in `server.deps.inline`.** Add it to each of your Vitest configs. See [Vitest](docs/guide/testing.md#vitest).
- **A `.` in an endpoint file or folder name splits the URL into segments, and a leading `$` makes a path parameter.** Set `path` on an endpoint whose URL must keep the dot or the `$`.
- **Generated client methods and hooks take one object that groups the request into `path`, `query` and `body`.** Change `client.userCreate({ name })` to `client.userCreate({ body: { name } })`, and `mutateAsync({ data })` to `mutateAsync({ body })`. See [Codegen](docs/clients/codegen.md).
- **The react-query client's hooks are on the client object, not top-level exports.** Replace `useUserCreate()` with `useApiClient().useUserCreate()`. See [react-query](docs/clients/react-query.md).
- **Generated clients cover endpoints only.** Call the routes of plain Nest controllers through `client.axios`, or generate a client for them from the OpenAPI document. See [OpenAPI](docs/clients/openapi.md).
- **`orval` is no longer installed with the package.** Add it to your own dependencies if you run it against the OpenAPI document.
- **Each client is written as its `outputFile` plus a folder of the same name beside it.** Commit or ignore the folder with the file, and import only from the file.
- **Generated client calls take no per-call `headers`.** Set request headers on the client's axios instance, `client.axios`.
- **Generated client calls resolve to `{ status, data, error, headers, … }` and throw a `ResponseError`, not an `AxiosResponse` and an `AxiosError`; so do react-query hooks' errors.** Read `error.status` and `error.data` instead of `error.response.status` and `error.response.data`. See [Codegen](docs/clients/codegen.md).
- **A call's axios config goes in its object, under `options`, not in a second argument.** Change `client.userFind({ id }, { timeout: 5000 })` to `client.userFind({ body: { id }, options: { timeout: 5000 } })`.
- **Response interceptors on `client.axios` see every status as a success, with the body not yet decoded.** Handle a failed call where it throws its `ResponseError`.
- **The generated clients type-check with the `dom` lib.** Add `"dom"` to `lib` in a Node-only project's tsconfig.
- **A react-query client's `options` are [`@kubb/plugin-react-query` 5's](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options), not orval's.** Rewrite the ones you pass.
- **The react-query client requires `@tanstack/react-query` >= 5.82, and every client `axios` >= 1.20.**
- **Query keys are `[{ url, params? }, query?, body?]`.** Build a key you wrote by hand with the operation's `queryKey(...)`. See [react-query](docs/clients/react-query.md).
- **Generated per-operation type names changed; `<Operation>Input` and `<Operation>Output` keep theirs.** Replace `<Operation>Params` with `<Operation>Input` or `<Operation>Query`, and `<Operation>QueryResult` and `<Operation>MutationResult` with `<Operation>Output`.
- **A `z.bigint()` in an endpoint schema needs `.meta({ type })`, or startup throws.** Add it to the `z.bigint()` itself, as in `z.coerce.bigint().meta({ type: 'string' })`.
- **A `.meta({ id })` that names two different schemas in requests, or two in responses, is an error: `setupCodegen` throws, and so does building the OpenAPI document.** Give one of them a different id.
- **Each OpenAPI operation has one automatic tag, its namespace or its URL's folders, instead of one per path prefix.** Add any other tag an endpoint must keep to its `tags`.
- **`shouldJson` is no longer exported.** Replace it with `typeof value !== 'string'`.

## 2.3.0 (2026-04-18)

### Features

- **Renamed to `EndpointRouterModule` / `create()`**: The module is now `EndpointRouterModule` and its static method is `create()`. The old `EndpointsRouterModule` + `register()` names remain as deprecated aliases — existing code keeps working unchanged.
- **`guards` on `EndpointRouterModule.create()`**: New `guards` option, mirroring `interceptors`. Applied controller-scoped to every endpoint owned by the router (including nested subtrees) via `@UseGuards(...)`.

## 2.2.0 (2026-04-18)

### Features

- **`rootDirectory` accepts `string | string[]`**: An `EndpointsRouterModule` can now scan multiple folders. Each entry is scanned the same way as a single root: any directory encountered that contains a `router.module.*` is auto-discovered as a nested router (at any depth, including the entry itself).
- **Folder-inferred `basePath` for `router.module.ts` files**: When the callsite is a `router.module.ts` and `basePath` is omitted, the `basePath` is inferred from the folder containing the router module — at the top level from `path.basename(definedAtDir)`, and for nested routers from the parent's `basePath` joined with the child's folder relative to the parent's folder. Pass `basePath: ''` to opt out.

## 2.1.0 (2026-04-18)

### Features

- **Nested router modules**: A subdirectory under a parent `EndpointsRouterModule`'s `rootDirectory` can now own its endpoints and providers by default-exporting an `EndpointsRouterModule` from a `router.module.ts` file. The parent auto-discovers it, imports it, and derives the child's `basePath` from its folder name.
- **Middleware and interceptors on `EndpointsRouterModule`**: `register()` now accepts `middleware` (class-based or functional, with an optional trailing `{ exclude: string[] }` options entry whose paths are resolved against the router's `basePath`) and `interceptors` (controller-scoped). Both apply to every endpoint in the router's subtree, including nested router modules.
- Now handles digit path segments (e.g. `recipes-v2/list` → `RecipesV2List`).

## 2.0.4 (2026-01-18)

### Fixes

- Allow `z.preprocess()` on input schemas for GET endpoints

## 2.0.3 (2025-11-16)

### Fixes

- Disallow both ZodNull and ZodNullable types for output

## 2.0.2 (2025-11-16)

### Fixes

- Middleware that added response headers after controller execution were failing with `Cannot set headers after they are sent to the client`.

  This was fixed; however, nestjs-endpoints can no longer support endpoint output schemas that are nullable. NestJS does not send `null` when using Express.js. [More info](https://github.com/nestjs/nest/issues/10415).

  So instead of:

  ```ts
  endpoint({
    output: personSchema.nullable(),
    ...
  });
  ```

  now do:

  ```ts
  endpoint({
    output: z.object({
      person: personSchema.nullable()
    }),
    ...
  })
  ```

## 2.0.1 (2025-10-19)

### Deprecations

- Deprecated `injectAtRequest` in favor of `injectOnRequest`

## 2.0.0 (2025-09-15)

### Breaking changes

- **Upgraded to Zod v4**: Zod v3 schemas will have to be upgraded to v4.
- **Upgraded to zod-openapi v5**: See the [v5 migration guide](https://github.com/samchungy/zod-openapi/blob/HEAD/docs/v5.md) if you used `.openapi()` extensions.
- **OpenAPI version upgrade**: Now generates OpenAPI 3.1.1 schemas (previously 3.0.0).

### Deprecations

- Deprecated `injectMethod` parameter in favor of `injectAtRequest` for clarity.

## 1.5.1 (2025-06-28)

- No user-facing changes.

## 1.5.0 (2025-06-22)

### Features

- Replaced `nestjs-zod` with [zod-openapi](https://github.com/samchungy/zod-openapi). The main benefit is output schemas will now emit OpenAPI schemas and consequently TypeScript definitions for endpoint payloads that consider zod transforms.

Example:

```typescript
const schema = z.object({
  age: z.number().default(30),
});
```

The above schema when used in `input` will still mark `age` as optional, but when used in `output` it will not.

```typescript
type ExampleInput = {
  age?: number;
};

type ExampleOutput = {
  age: number;
};
```

## 1.4.0 (2025-06-13)

### Features

- Provide `rawInput` to handlers with input schemas. This is the request body parsed by NestJS, but before zod.

## 1.3.1 (2025-05-26)

### Fixes

- Support OPTIONS HTTP method
- Depend on a patched fork of `nestjs-zod` until [BenLorantfy/nestjs-zod#151](https://github.com/BenLorantfy/nestjs-zod/pull/151) is released.

## 1.3.0 (2025-04-12)

### Features

- Added support for traditional controller imports + explicit HTTP paths
- Can now call `invoke()` on endpoint instances. Useful for integration testing. [Example](https://github.com/rhyek/nestjs-endpoints/blob/1b1242348ebc77abad5ad0c67ab372690102d736/packages/test/test-app-express-cjs/test/app.e2e-spec.ts#L467).

## 1.2.0 (2025-04-05)

### Features

- Integrated orval setup for axios and react-query clients using `setupCodegen`. No longer necessary for users to set this up themselves.

## 1.1.0 (2025-03-29)

### Breaking changes

- Replaced `EndpointsRouterModule.forRoot()` with `EndpointsRouterModule.register()`
- Removed `EndpointsModule` decorator

### Features

- Added support for multiple router registrations in different modules
- Each registration will have its own `rootDirectory` and `basePath`
