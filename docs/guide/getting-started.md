---
description: Install nestjs-endpoints in a NestJS app, write a first endpoint and call it.
---

# Getting started

nestjs-endpoints lets you write each HTTP endpoint of a NestJS app as one file: Zod schemas for what
comes in and what goes out, and a handler. Each <Endpoint>endpoint</Endpoint> is a regular NestJS
controller underneath, so the rest of the app stays as it is.

From those schemas you get validation and, if you want one, a
[typed client](../clients/codegen.md) for your front end.

## Requirements

- **Node.js 24.22+ or 26.9+**: see [Node.js versions](../reference/node-versions.md) for why.
- **NestJS 12 or later**
- **TypeScript 6 or later**
- **Zod 4.1 or later**
- **An ESM project**, with [`"type": "module"`](https://nodejs.org/api/packages.html#type) in its `package.json`.
- **Run with the Nest CLI** ([`nest start`](https://docs.nestjs.com/cli/usages#nest-start)), or Node with a TypeScript loader. See
  [Development](./development.md#with-node-and-a-typescript-loader).

## Install

::: code-group

```bash [npm]
npm install nestjs-endpoints zod
```

```bash [pnpm]
pnpm add nestjs-endpoints zod
```

:::

## Set up your coding agent

Link the package's [skill](../ai/overview.md) into your repository. Run this where you
installed it; it finds the repository's root itself:

::: code-group

```bash [npm]
npx nestjs-endpoints skills sync
```

```bash [pnpm]
pnpm exec nestjs-endpoints skills sync
```

:::

Claude Code and Codex then read the docs of the version you installed before they touch an
endpoint, and write it the way [Recommended architecture](./architecture.md) describes. Commit
what the command writes. See [Built for agents](../ai/overview.md).

## Make the root router

The app's root [router](./routers.md) finds the endpoint files in its folder and the folders
below, and registers them. It is a `router.ts` of its own:

```ts
// src/endpoints/router.ts
import { router } from 'nestjs-endpoints';
import { OrdersService } from './orders/orders.service.js';

export default router({
  providers: [OrdersService],
});
```

A router's folder is its file's: this one serves everything under `src/endpoints`. A root
router in `src/router.ts` would look through all of `src`. It takes `providers` and `imports` as
any Nest module does.

## Set up the app module

`NestjsEndpoints.forRoot` sets the library up, once, in your app's root module, with the root
router:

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

## Set up Vitest

A new Nest project tests with Vitest. Add `nestjs-endpoints` to [`server.deps.inline`](https://vitest.dev/config/server#server-deps-inline) in both of
its configs, `vitest.config.ts` and `vitest.config.e2e.ts`:

```ts
// vitest.config.e2e.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    server: { deps: { inline: ['nestjs-endpoints'] } }, // [!code ++]
  },
});
```

See [Testing](./testing.md) for how to test endpoints.

## Write an endpoint

An endpoint file is named `<name>.endpoint.ts`. It imports the router of its folder, the nearest
`router.ts` at or above it, and default-exports the endpoint it builds with that router:

```ts twoslash
// @filename: src/endpoints/orders/create.sample.ts
// ---cut---
// src/endpoints/orders/create.endpoint.ts
import { z } from 'zod';
import router from '../router.js';
import { OrdersService } from './orders.service.js';

export default router.mutation({
  input: z.object({
    productId: z.string(),
    quantity: z.number().int().min(1),
  }),
  output: z.object({
    id: z.number(),
    status: z.enum(['pending', 'paid', 'cancelled']),
  }),
  inject: { orders: OrdersService },
  handler: ({ input, orders }) => orders.create(input),
});
```

Hover over `input` or `orders`: both are typed, from the schema and from the provider's class.

- The file's path under its router's folder is the route: `POST /orders/create`. See
  [File-based routing](./file-based-routing.md).
- Once `orders/` has a `router.ts` of its own, a [subrouter](./routers.md#subrouters), its
  endpoints import that one instead.
- `input` is the JSON body. An endpoint is a `POST` unless it [sets `method`](./endpoints.md#http-method).
- `router.mutation()` is for writes and `router.query()` for reads. They serve the same way;
  the choice decides which hooks the [React Query client](../clients/react-query.md) generates.
- `inject` names the providers the handler needs. See [Dependency injection](./dependency-injection.md).

## Call it

Start the app:

```bash
npx nest start --watch
```

The router finds the endpoint files when the app starts, and [`--watch`](https://docs.nestjs.com/cli/usages#nest-start) restarts it when you add
one. See [Development](./development.md). Then send a request:

```bash
$ curl -X POST localhost:3000/orders/create \
    -H 'Content-Type: application/json' \
    -d '{"productId": "sku_42", "quantity": 2}'
{"id":1,"status":"pending"}
```

A body that doesn't match `input` is answered with a `400` and the Zod issues, before the handler
runs:

```bash
$ curl -X POST localhost:3000/orders/create \
    -H 'Content-Type: application/json' \
    -d '{"productId": "sku_42", "quantity": "two"}'
{
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [
    {
      "expected": "number",
      "code": "invalid_type",
      "path": ["quantity"],
      "message": "Invalid input: expected number, received string"
    }
  ]
}
```

## A complete example

The [`examples/file-based-routing`](https://github.com/rhyek/nestjs-endpoints/tree/main/examples/file-based-routing)
folder in the repository is a small working project: a NestJS API with subrouters and
namespaces, and a React front end that calls it through the generated React Query client.

## Next steps

- [Why nestjs-endpoints](./why.md): what it replaces, and what it asks of you.
- [How it fits NestJS](./nestjs.md): what an endpoint is to the rest of a Nest app.
- [Writing an endpoint](./endpoints.md): `path`, `query`, `headers`, `input`, `output` and the handler.
- [Routers](./routers.md) and [Router context](./router-context.md): what a folder shares,
  declared once.
- [Generating clients](../clients/codegen.md): a typed fetch, axios or React Query client.
- [Recommended architecture](./architecture.md): how to lay an API out with all of it.
