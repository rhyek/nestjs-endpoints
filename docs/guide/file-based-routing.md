---
description: How an endpoint file's location becomes its URL — path segments, $param path parameters, _folders and endpoint.ts files.
---

# File-based routing

With file-based routing, an endpoint's URL is where its file sits. You create a file, and
`export default` an endpoint built with the [router](./routers.md) of its folder. The router
finds it and registers it.

```
src/endpoints/
├── router.ts
├── health.endpoint.ts               GET  /health
└── orders/
    ├── router.ts
    ├── orders.service.ts
    ├── create.endpoint.ts           POST /orders/create
    ├── list.endpoint.ts             POST /orders/list
    ├── $orderId.view.endpoint.ts    POST /orders/:orderId/view
    └── $orderId.cancel.endpoint.ts  POST /orders/:orderId/cancel
```

A router scans its folder as the app starts, where the app runs: `src/` under a TypeScript
loader or Vitest, `dist/` when compiled. An endpoint file you add is served after a restart: see
[Development](./development.md).

## Endpoint files

A file is an endpoint file when its name ends in `.endpoint.ts` (or `.js`, `.mjs`, `.mts`), or
is exactly `endpoint.ts`. Every other file is ignored, so services, schemas, guards and tests can
sit beside the endpoints they belong to.

## How a path is built

A URL is its router's `baseRoute`, then the folders between the router's folder, the one of its
`router.ts`, and the file, then the file's own name:

| Rule | Example | URL |
| --- | --- | --- |
| A folder is a segment | `user/create.endpoint.ts` | `/user/create` |
| A file named `endpoint.ts` adds no segment | `shop/recipes/endpoint.ts` | `/shop/recipes` |
| A folder starting with `_` is left out | `user/_mutations/create/endpoint.ts` | `/user/create` |
| A segment starting with `$` is a path parameter | `recipes/edit/$recipeId.endpoint.ts` | `/recipes/edit/:recipeId` |
| A `.` in a name splits it into segments | `recipes/$recipeId.view/endpoint.ts` | `/recipes/:recipeId/view` |

The rules combine, in folder names and file names alike:

| File | URL |
| --- | --- |
| `greet.endpoint.ts` | `/greet` |
| `recipes/$recipeId.delete.endpoint.ts` | `/recipes/:recipeId/delete` |
| `recipes/$recipeId/check-ingredients.endpoint.ts` | `/recipes/:recipeId/check-ingredients` |
| `restaurant/$restaurantId/recipes/$recipeId.view/endpoint.ts` | `/restaurant/:restaurantId/recipes/:recipeId/view` |

Use `_` folders to group files without changing their routes: `_queries/`, `_mutations/`,
`_internal/`.

## Path parameters

Each `$name` segment becomes a `:name` in the URL, and must be declared in the endpoint's
`path` schema. Path parameters arrive as strings, so coerce the ones that aren't:

```ts twoslash
// @filename: src/endpoints/recipes/edit/$recipeId.sample.ts
import { z } from 'zod';
declare class RecipesRepository {
  rename(id: number, name: string): Promise<{ id: number; name: string }>;
}
// ---cut---
// src/endpoints/recipes/edit/$recipeId.endpoint.ts
//   →  POST /recipes/edit/:recipeId
import router from '../../router.js';

export default router.mutation({
  path: z.object({ recipeId: z.coerce.number() }),
  input: z.object({ name: z.string() }),
  output: z.object({ id: z.number(), name: z.string() }),
  inject: { recipes: RecipesRepository },
  handler: ({ path, input, recipes }) =>
    recipes.rename(path.recipeId, input.name),
});
```

A parameter that a whole folder shares, such as the `$recipeId` of everything under
`recipes/$recipeId/`, can be declared once, on a router. See
[Router context](./router-context.md#path-parameters).

### A name beside a parameter

A file or folder with a name, beside a `$param` one, has every URL under that name: a path
parameter never takes a name beside it as its value. With `recipes/featured.endpoint.ts` beside
`recipes/$recipeId/view.endpoint.ts`, `/recipes/featured` is the featured endpoint's, and
`/recipes/featured/view` is a 404. The paths of the app's own controllers count as names too.

On Express, which answers with the first matching route registered, create the app with
[`routeResolutionStrategy: 'specificity'`](https://docs.nestjs.com/controllers#route-conflicts-and-resolution-order)
so that NestJS registers names before parameters. Fastify and the Node adapter always match a name
first.

```ts
const app = await NestFactory.create(AppModule, {
  routeResolutionStrategy: 'specificity',
});
```

## Changing a route without moving the file

- Set [`baseRoute`](../reference/router.md#options) on the router to change the prefix of everything it
  owns.
- Set [`route`](../reference/endpoint.md#options) on an endpoint to give it a path of its own, under its
  router's base route.

## Builds

A URL comes from its file's location, so a build must write one output file per source file, as
[`tsc`](https://www.typescriptlang.org/docs/handbook/compiler-options.html#using-the-cli), SWC and
[`nest build`](https://docs.nestjs.com/cli/usages#nest-build) do. Bundling into one file
(Rspack, `nest build --builder rspack`, or Webpack) is not supported.

Build into a clean folder
([`deleteOutDir`](https://docs.nestjs.com/cli/monorepo#global-compiler-options) in
[`nest-cli.json`](https://docs.nestjs.com/cli/monorepo#cli-properties), on in a new Nest project): a
built app serves every compiled endpoint file it finds, one left from a deleted endpoint included.
