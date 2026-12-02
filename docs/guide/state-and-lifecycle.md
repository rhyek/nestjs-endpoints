---
description: Give an endpoint or a router its own state, helper methods and NestJS lifecycle hooks with properties, methods and lifecycle, and reach them from this.
---

# State and lifecycle

Endpoints and routers are classes NestJS makes once, as it does a controller, so each can keep
state between requests, split its work into methods, and run code as the app starts and stops,
with `properties`, `methods` and `lifecycle`. The samples here are endpoints;
[a router](#router) takes the same three options.

```ts twoslash
// @filename: src/endpoints/products/$productId.price.sample.ts
import { z } from 'zod';
import { DbService } from '../../db/db.service.js';
import { products } from '../../db/schema.js';
import router from '../router.js';
// ---cut---
// src/endpoints/products/$productId.price.endpoint.ts
export default router.query({
  path: z.object({ productId: z.string() }),
  output: z.object({ price: z.number().nullable() }),
  inject: { db: DbService },
  properties: () => ({ prices: new Map<string, number>() }),
  methods: {
    async load() {
      const rows = await this.db.select().from(products);
      this.prices = new Map(
        rows.map((row) => [row.id, row.price]),
      );
    },
  },
  lifecycle: {
    async onApplicationBootstrap() {
      await this.load();
    },
  },
  handler({ path }) {
    return { price: this.prices.get(path.productId) ?? null };
  },
});
```

## Properties

`properties` is a function that returns the endpoint's fields, as a controller's are. It is
called once for each instance NestJS makes, so every instance has its own.

```ts
properties: () => ({
  hits: 0,
  startedAt: new Date(),
}),
```

## Methods

`methods` are the endpoint's methods. They call each other and read the properties through
`this`.

```ts
methods: {
  isStale() {
    return Date.now() - this.startedAt.getTime() > 60_000;
  },
},
```

## Lifecycle hooks

`lifecycle` takes NestJS's [lifecycle hooks](https://docs.nestjs.com/fundamentals/lifecycle-events),
called as a controller's are:

| Hook | Called |
| --- | --- |
| [`onModuleInit`](https://docs.nestjs.com/fundamentals/lifecycle-events#lifecycle-events-1) | Once the endpoint's module has its dependencies. |
| [`onApplicationBootstrap`](https://docs.nestjs.com/fundamentals/lifecycle-events#lifecycle-events-1) | Once every module has started. |
| [`onModuleDestroy`](https://docs.nestjs.com/fundamentals/lifecycle-events#lifecycle-events-1) | When the app is told to stop. |
| [`beforeApplicationShutdown`](https://docs.nestjs.com/fundamentals/lifecycle-events#lifecycle-events-1) | Before connections close. |
| [`onApplicationShutdown`](https://docs.nestjs.com/fundamentals/lifecycle-events#lifecycle-events-1) | After connections close. |

The three shutdown hooks run only when the app has
[shutdown hooks enabled](https://docs.nestjs.com/fundamentals/lifecycle-events#application-shutdown)
or is closed with [`app.close()`](https://docs.nestjs.com/fundamentals/lifecycle-events#application-shutdown).

## `this`

A handler, a method or a hook written as a method, and not as an arrow function, has the
endpoint's instance as `this`:

| On `this` | From |
| --- | --- |
| Providers | `inject`, the endpoint's and its [router's](./routers.md#router-context) |
| Fields | `properties` |
| Methods | `methods` |

What a request gives stays in the handler's argument: `path`, `query`, `headers`, `input` and everything
from `injectOnRequest`. TypeScript types `this` under [`strict`](https://www.typescriptlang.org/tsconfig/#strict) or [`noImplicitThis`](https://www.typescriptlang.org/tsconfig/#noImplicitThis).

## An endpoint made for each request

NestJS makes an endpoint again for each request when it, or a guard, interceptor, pipe or filter
of its own or of the app's, depends on a request-scoped provider. Its `properties` are then made
for each request too, so they hold nothing between requests. A router's guard or interceptor
that does is made for each request itself, and the endpoints under it once.

## On a router {#router}

A router takes the same three options, for code that belongs to a whole folder, such as
checking a connection before any of its endpoints serves a request:

- **Its `this` has its own `inject`**, the top-level one, with its `properties` and `methods`.
  The endpoints under it have none of them.
- **It starts before the routers and endpoints under it**, and stops after them.

See [A router's own hooks and state](./routers.md#own).
