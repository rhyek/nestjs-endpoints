# nestjs-endpoints

![CI](https://github.com/rhyek/nestjs-endpoints/actions/workflows/ci.yaml/badge.svg)

Small files, serious APIs. End-to-end type safety, built on NestJS controllers.

Write each endpoint as one file, with Zod schemas for its request and response and a handler.
nestjs-endpoints serves it at a route that comes from where the file sits, hands it the path
parameters, providers and guards the routers of its folders declare, validates what goes in and
out, and generates a typed fetch, axios or React Query client from the same schemas.

**Documentation: [nestjs-endpoints.dev](https://nestjs-endpoints.dev)**

## Features

- **NestJS controllers underneath.** Modules, providers, guards, interceptors and the Express,
  Fastify and [`node:http`](https://docs.nestjs.com/http/performance#node-adapter) adapters work as they do in any Nest app.
- **File-based routing.** An endpoint's URL is its path in its router's folder, or a `route` you
  give it under the router's base route.
- **Validation and types from one schema.** Bodies, search parameters and path parameters are
  parsed before the handler runs, and a response that doesn't match its schema doesn't compile.
- **Generated clients.** A typed fetch or axios client, or React Query hooks, nested by the routers'
  namespaces.
- **Routers that share down the tree.** A `router.ts` declares a folder's path parameters,
  providers, guards, middleware and interceptors once, for every endpoint built with it and
  every subrouter made with it.
- **State and lifecycle hooks.** An endpoint or a router keeps its own properties and methods,
  and runs NestJS's lifecycle hooks.
- **Built for coding agents.** `nestjs-endpoints skills sync` links a skill into your
  repository that has Claude Code and Codex read the installed version's docs, playbook and
  [recommended architecture](https://nestjs-endpoints.dev/guide/architecture) before they write
  an endpoint.

## Install

```bash
npm install nestjs-endpoints zod
```

Requires [Node.js 24.22+ or 26.9+](https://nestjs-endpoints.dev/reference/node-versions), and NestJS 12, TypeScript 6 and Zod 4.1 or newer, in an ESM project.

## Quick start

```ts
// src/endpoints/router.ts
import { router } from 'nestjs-endpoints';

export default router();
```

```ts
// src/app.module.ts
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [NestjsEndpoints.forRoot({ router })],
})
export class AppModule {}
```

```ts
// src/endpoints/greet.endpoint.ts  →  POST /greet
import { z } from 'zod';
import router from './router.js';

export default router.query({
  input: z.object({ name: z.string() }),
  output: z.string(),
  handler: ({ input }) => `Hello, ${input.name}!`,
});
```

```ts
// with the generated clients
const greeting = await client.greet({ body: { name: 'Satie' } });
const { data } = client.useGreet({ body: { name: 'Satie' } });
```

## Documentation

- [Getting started](https://nestjs-endpoints.dev/guide/getting-started)
- [Recommended architecture](https://nestjs-endpoints.dev/guide/architecture)
- [Writing an endpoint](https://nestjs-endpoints.dev/guide/endpoints)
- [File-based routing](https://nestjs-endpoints.dev/guide/file-based-routing)
- [Generating clients](https://nestjs-endpoints.dev/clients/codegen)
- [Testing](https://nestjs-endpoints.dev/guide/testing)
- [Built for agents](https://nestjs-endpoints.dev/ai/overview)

A complete example, an API with a React front end, is in
[`examples/file-based-routing`](https://github.com/rhyek/nestjs-endpoints/tree/main/examples/file-based-routing).

For coding agents, run `npx nestjs-endpoints skills sync` once: see
[Built for agents](https://nestjs-endpoints.dev/ai/overview). The docs are also indexed at
[nestjs-endpoints.dev/llms.txt](https://nestjs-endpoints.dev/llms.txt).

## License

MIT
