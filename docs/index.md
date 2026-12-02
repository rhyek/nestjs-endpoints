---
layout: home
title: nestjs-endpoints
titleTemplate: Small files, serious APIs. End-to-end type safety, built on NestJS controllers

intro:
  name: nestjs-endpoints
  text: Small files, serious APIs.
  # Non-breaking hyphens (U+2011), so a line never ends inside "End-to-end".
  tagline: End‑to‑end type safety, built on NestJS controllers.
  file: src/endpoints/orders/create.endpoint.ts
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Why nestjs-endpoints
      link: /guide/why
    - theme: alt
      text: GitHub
      link: https://github.com/rhyek/nestjs-endpoints
  yieldsLead: What comes with that one file
  yields:
    - label: Route
      value: POST /orders/create
      details: Derived from where the file sits. There is no decorator to write and no module to add it to.
    - label: Schemas
      value: 'input.quantity: number'
      details: Zod validates the request in and the response out, and types both.
    - label: Router scope
      value: orders/router.ts
      details: The guards, middleware, providers and path parameters its folder declares once, for every endpoint in it, typed in the handler.
    - label: Client
      value: client.orders.create()
      details: A generated fetch or axios call and a React Query hook, typed from the same schemas.

types:
  handler:
    eyebrow: Server
    title: Your schemas type the handler.
    details: The body, search parameters and path parameters arrive parsed and typed, and so does everything you inject. You write no DTO classes, and no type annotations to keep in step with a schema.
    file: src/endpoints/orders/list.endpoint.ts
    linkText: Writing an endpoint
    link: /guide/endpoints
  client:
    eyebrow: Client
    title: Your front end knows the API.
    details: Generate a fetch, axios or React Query client from the same schemas. Routes, request bodies and responses autocomplete as you type, nested the way your routers are, and a change on the server reaches the front end as types.
    linkText: Generating clients
    link: /clients/codegen

context:
  row:
    eyebrow: Router scope
    title: Declare it once, on the router.
    details: A router is a scope. The path parameters, providers, per-request values, guards, interceptors and middleware it declares belong to its folder, to every <span class="endpoint-term">endpoint</span> in it and every subrouter below, typed in each handler. Each part of your API carries its own rules, written once, where they belong.
    linkText: Router scope
    link: /guide/router-scope
    moreLinks:
      - text: Recommended architecture
        link: /guide/architecture
  files:
    parent: src/endpoints/teams/router.ts
    child: src/endpoints/teams/$teamId/router.ts
    endpoint: src/endpoints/teams/$teamId/members/find.endpoint.ts

interceptors:
  eyebrow: Async interceptors
  title: Code around every request.
  details: A function in a router's or an endpoint's <code>interceptors</code> runs before and after <code>await next()</code>, given the router's context, typed. NestJS's interceptors, without the observables. Return a value to replace the response.
  file: src/endpoints/teams/$teamId/router.ts
  linkText: Async interceptors
  link: /guide/async-interceptors

testing:
  eyebrow: Testing
  title: Test endpoints.
  details: Import the router of an endpoint's folder into NestJS's testing module, and call the endpoint with <code>invoke()</code>. It calls the handler directly, skipping HTTP, guards and middleware. Your schemas still validate what goes in and what comes out.
  file: src/endpoints/teams/$teamId/members/find.spec.ts
  linkText: Testing
  link: /guide/testing#invoke

nest:
  eyebrow: NestJS
  title: It's still NestJS.
  details: Each <span class="endpoint-term">endpoint</span> is an ordinary controller class. Providers, guards, interceptors, lifecycle hooks, exception filters and the testing module work the way they do in any Nest app, on Express, Fastify or the Node adapter. Add one endpoint beside the controllers you already have, and move the rest when it suits you.
  points:
    - term: inject
      text: Providers, as a constructor takes them.
    - term: injectOnRequest
      text: '@Req(), @Session() and your own parameter decorators.'
    - term: guards, interceptors
      text: '@UseGuards() and @UseInterceptors().'
    - term: lifecycle
      text: onModuleInit(), onApplicationBootstrap() and the other lifecycle hooks.
    - term: decorators
      text: Any other method decorator, such as @SetMetadata().
  file: src/endpoints/orders/$orderId.refund.endpoint.ts
  linkText: How it fits NestJS
  link: /guide/nestjs

performance:
  eyebrow: Performance
  title: Faster than a controller that validates.
  details: Validating a request and its response costs less in an <span class="endpoint-term">endpoint</span> than in a NestJS controller with NestJS's own schema validation. The same API, with the same Zod schemas, serves about a quarter more requests per second where both are validated, and the same number where nothing is.
  linkText: Performance
  link: /guide/performance

routes:
  title: Your folders are your API.
  details: A router finds the endpoint files in a folder and derives each URL from the file's path. A router.ts gives a folder its own providers, guards and interceptors, and its own namespace in the generated client. Services, guards and tests sit beside the endpoints they belong to.
  columns:
    file: src/endpoints/
    route: Route
    client: Generated client
  rows:
    - file: router.ts
      depth: 0
      note: The root router, given to NestjsEndpoints.forRoot.
    - file: health.endpoint.ts
      depth: 0
      method: GET
      path: /health
      client: client.health()
    - file: orders/
      depth: 0
      note: A folder is a path segment.
    - file: router.ts
      depth: 1
      note: 'The folder''s providers and guards, and the client''s "orders" namespace.'
    - file: orders.service.ts
      depth: 1
      note: Not an endpoint file, so not a route.
    - file: create.endpoint.ts
      depth: 1
      method: POST
      path: /orders/create
      client: client.orders.create()
    - file: list.endpoint.ts
      depth: 1
      method: POST
      path: /orders/list
      client: client.orders.list()
    - file: $orderId.view.endpoint.ts
      depth: 1
      method: POST
      path: /orders/:orderId/view
      client: client.orders.view()
    - file: $orderId.cancel.endpoint.ts
      depth: 1
      method: POST
      path: /orders/:orderId/cancel
      client: client.orders.cancel()
  linkText: File-based routing
  link: /guide/file-based-routing

featuresTitle: What else is in the box

features:
  - icon: 🤖
    title: Ready for coding agents
    details: One command links the package's skill into your repository, so Claude Code and Codex read the installed version's docs, playbook and recommended architecture before they write an endpoint.
    link: /ai/overview
  - icon: 🚀
    title: Production-ready
    details: Built on NestJS's foundations, and covered by {{ testCount }} tests, run on Express, Fastify and the Node adapter.
    link: /guide/nestjs
  - icon: 🔀
    title: Typed result unions
    details: A Zod discriminated union as an endpoint's output gives each result its own shape, and the generated client branches on it, typed.
    link: /guide/result-unions
  - icon: 🔄
    title: Clients that keep up
    details: In development, saving an endpoint updates its clients. No codegen step to run.
    link: /clients/codegen#when-they-are-written
  - icon: ⚙️
    title: One config, every client
    details: The fetch, axios and React Query clients take the same baseURL, headers and interceptors, retry a failed query, and throw a ConnectionError when no response comes.
    link: /clients/calls
  - icon: 📝
    title: Forms from your schemas
    details: Each React Query operation carries its request as typed JSON Schema, ready for your form library to validate with.
    link: /clients/react-query#request-schemas
  - icon: 📜
    title: Works with @nestjs/swagger
    details: Endpoints carry the metadata SwaggerModule reads, so they are in the OpenAPI document your app builds.
    link: /clients/openapi
  - icon: ♻️
    title: State and lifecycle hooks
    details: An endpoint or a router keeps its own properties and methods, and runs NestJS's lifecycle hooks, such as onModuleInit, with all of it on this.
    link: /guide/state-and-lifecycle

install:
  title: Add it to a NestJS app.
  details: Install the package, make a root router, and give it to NestjsEndpoints.forRoot in your app module. It needs Node.js 24.22+ or 26.9+, and NestJS 12, TypeScript 6 and Zod 4.1 or later, in an ESM project.
  linkText: Get started
  link: /guide/getting-started
---
