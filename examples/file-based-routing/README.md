# file-based-routing example

A self-contained monorepo demonstrating nestjs-endpoints with file-based routing and subrouters. One NestJS backend, one React front-end consuming the auto-generated type-safe client.

```
packages/
├── api/     # NestJS server; file-based routing; generates the client SDK on start
└── client/  # React + Vite app using the generated SDK
```

The API's root router is [`src/endpoints/router.ts`](./packages/api/src/endpoints/router.ts), given to `NestjsEndpoints.forRoot({ router })` in `app.module.ts`. `shop/router.ts` and `shop/recipes/router.ts` below it are subrouters, each made with the `subrouter()` of the router above. Every endpoint file imports the router of its folder, the nearest `router.ts` at or above it, and is built with its `query()` or `mutation()`.

## Run it

Install once at the example root:

```bash
pnpm install
```

Start both packages in parallel — the API boots and writes the client it declares in `NestjsEndpoints.forRoot` into `packages/client/src/generated/`, then Vite serves the front-end:

```bash
pnpm dev
```

Visit the URL Vite prints (defaults to <http://localhost:5173>).

To write the client without starting the API:

```bash
pnpm --filter api codegen
```

## Tests

```bash
pnpm test
```

It runs both packages' tests:

- [`packages/api/test/recipes.spec.ts`](./packages/api/test/recipes.spec.ts): integration-level tests that load individual endpoints without spinning up the full HTTP server.
- [`packages/client/test/catering.spec.tsx`](./packages/client/test/catering.spec.tsx): the catering form, a [TanStack Form](https://tanstack.com/form) built from the client's request schema with [`schemaFormOptions`](./packages/client/src/schema-form-options.ts) (see [Forms with TanStack Form](https://nestjs-endpoints.dev/recipes/tanstack-form)). Its values are typed as the body it sends, and it sends nothing the schema refuses.
