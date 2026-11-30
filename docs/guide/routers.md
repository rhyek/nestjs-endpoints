---
description: Routers — NestJS modules that serve a folder's endpoints and give them a URL prefix, providers, middleware, interceptors and guards.
---

# Routers

A router is a NestJS module that owns a folder of endpoints: the folder of its `router.ts`. It
finds the endpoint files under that folder, registers them, and gives each one its URL.

A router also carries what its endpoints share: a URL prefix, providers, middleware,
interceptors, guards, a [context](./router-context.md) of path parameters and injections, and a
[namespace](../clients/namespaces.md) in the generated client.

```
src/endpoints/
├── router.ts             ← the root router
├── health.endpoint.ts            → /health
└── orders/
    ├── router.ts         ← a subrouter: owns this folder
    ├── orders.service.ts
    ├── create.endpoint.ts        → /orders/create
    └── list.endpoint.ts          → /orders/list
```

<llm-only>

## Which router a file imports

Everything a router gives flows by import, so two rules decide every import:

- **An endpoint file imports the router of its folder**: the nearest `router.ts` at or above
  it. `health.endpoint.ts` imports the root router, and `orders/create.endpoint.ts` the orders
  router.
- **A router file imports its parent**: the nearest `router.ts` above its own folder.
  `orders/router.ts` imports the root router, and is made with its `subrouter()`.

A file built with another router fails as the app starts, with the lines that fix it:

```
nestjs-endpoints: src/endpoints/orders/list.endpoint.ts is in
the folder of src/endpoints/orders/router.ts but is built with
src/endpoints/router.ts. Build it with the router of its folder:

  import router from './router.js';

  export default router.query({ ... });
```

</llm-only>

## The root router

An app's root router is a file of its own, made with `router()`:

```ts
// src/endpoints/router.ts
import { router } from 'nestjs-endpoints';

export default router();
```

The app module gives it to `NestjsEndpoints.forRoot`:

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

Its endpoints import it and are built with its `query()` or `mutation()`:

```ts
// src/endpoints/health.endpoint.ts
import router from './router.js';

export default router.query({ handler: () => ({ ok: true }) });
```

The root router serves every endpoint file in `src/endpoints` and the folders below it, except
those in the folder of a subrouter. It takes `providers` and `imports` as any Nest module does.

## Subrouters

A folder becomes a router of its own when it has a `router.ts` that default-exports a subrouter
of its parent, made with the parent's `subrouter()`. The parent finds it and imports it; nothing
is registered by hand.

```ts
// src/endpoints/orders/router.ts
import rootRouter from '../router.js';
import { OrdersService } from './orders.service.js';

export default rootRouter.subrouter({
  providers: [OrdersService],
  namespace: true,
  description: 'Placing and tracking orders.',
});
```

```ts
// src/endpoints/orders/list.endpoint.ts
import ordersRouter from './router.js';

export default ordersRouter.query({ handler: () => [] });
```

A subrouter owns its folder: the router above doesn't serve the endpoints in it. It has
everything its parent has, under what it declares itself: its parent's `context`, providers,
imports, middleware, guards and interceptors. See [What flows down](./what-flows-down.md).

`namespace` groups the router's operations in the generated client (`client.orders.list()`),
and `description` becomes a comment on that [namespace](../clients/namespaces.md).

A `router.ts` that exports no router is an ordinary file, and its folder stays with the router
above.

## Base route

A router's `baseRoute` is the URL prefix of everything it owns.

| Router | `baseRoute` |
| --- | --- |
| Made with `router()` | `/` |
| Made with `subrouter()` | Its parent's `baseRoute`, then its folder's path under its parent's folder. A `$param` folder is a [path parameter](./file-based-routing.md#path-parameters), as in an endpoint's path |

Pass `baseRoute` to set it yourself. A subrouter's own `baseRoute` is its whole prefix, not joined
under its parent's.

```ts
// src/endpoints/router.ts
// Every route is under /api.
export default router({ baseRoute: 'api' });
```

## Middleware, interceptors and guards

A router's `middleware`, `interceptors` and `guards` apply to every endpoint in its folder, at
any depth of subrouters. [What flows down](./what-flows-down.md#guards) shows the order they run
in.

Plain NestJS has no such scope: a guard or an interceptor is either global
([`APP_GUARD`](https://docs.nestjs.com/guards#binding-guards),
[`APP_INTERCEPTOR`](https://docs.nestjs.com/interceptors#binding-interceptors)) or repeated on each
controller. On a router you declare it once, for the whole folder.

```ts
// src/endpoints/admin/router.ts
import type { IncomingMessage, ServerResponse } from 'node:http';
import router from '../router.js';

export default router.subrouter({
  guards: [AdminGuard],
  interceptors: [AuditInterceptor],
  middleware: [
    // a NestMiddleware class
    RequestIdMiddleware,
    // or a function
    (
      _req: IncomingMessage,
      _res: ServerResponse,
      next: () => void,
    ) => {
      next();
    },
    // options, as the last entry: skips /admin/login
    { exclude: ['login'] },
  ],
});
```

For a single endpoint, use its own [`guards` and `interceptors`](./dependency-injection.md#per-endpoint-decorators),
which run after those of its routers.

## Router context

A router can also declare, in its `context`, what every handler under it receives: path
parameters (`path`), providers (`inject`) and per-request values (`injectOnRequest`). See
[Router context](./router-context.md).

## A router's own hooks and state {#own}

A router takes `properties`, `methods` and `lifecycle`, as
[an endpoint does](./state-and-lifecycle.md), for code that belongs to a whole folder: checking a
connection before any of its endpoints serves a request, or closing one as the app stops.

```ts twoslash
// @filename: src/endpoints/reports/router.sample.ts
import { DbModule } from '../../db/db.module.js';
import { DbService } from '../../db/db.service.js';
import { products } from '../../db/schema.js';
// ---cut---
// src/endpoints/reports/router.ts
import router from '../router.js';

export default router.subrouter({
  imports: [DbModule],
  inject: { db: DbService },
  properties: () => ({ ready: false }),
  lifecycle: {
    async onModuleInit() {
      await this.db.select().from(products).limit(1);
      this.ready = true;
    },
  },
});
```

- **The router's top-level `inject` is its own**, for `this` in its hooks, methods and getters.
  The endpoints under it get what its [`context`](./router-context.md) gives, not this.
- **A router starts before the routers and endpoints under it**, and stops after them. See
  [What flows down](./what-flows-down.md#lifecycle).

## A router from another package

A router from another package, as one a library of your monorepo exports, goes in the
`externalRouters` of one of the app's routers:

::: code-group

```ts [libs/shared-backend/src/endpoints/router.ts]
import { router } from 'nestjs-endpoints';

export default router({
  baseRoute: 'shared',
  namespace: 'shared',
});
```

```ts [libs/shared-backend/src/index.ts]
export { default as sharedRouter } from './endpoints/router.js';
```

```ts [apps/api/src/endpoints/router.ts]
import { router } from 'nestjs-endpoints';
import { sharedRouter } from 'shared-backend';

export default router({
  baseRoute: 'api',
  externalRouters: [sharedRouter],
});
```

:::

The library's router is under the router that lists it, as a subrouter is: its routes are
under `/api/shared`. It has what a subrouter of that router has: its `context`, `providers` and
`imports`, and its middleware, guards and interceptors. Any router has `externalRouters`, not
only the root one.

`externalRouters` is for routers of other packages only. Inside a package, a router file always
imports its parent and is made with its `subrouter()`.

The library's endpoints are in the app's [clients](../clients/codegen.md).

### Its base route

A listed router's `baseRoute` is joined under that of the router that lists it. The app gives it
another with `register()`:

```ts
// The library's routes are under /api/v1/common.
externalRouters: [
  sharedRouter.register({ baseRoute: 'v1/common' }),
],
```

A library can read its own from the environment:

```ts
baseRoute: process.env.SHARED_BASE_ROUTE ?? 'shared',
```

### What it expects from the app

A library can't import the app's types. Its router names what its endpoints are given, each
typed with `given<T>()`, and the app's router says what each is in its `context`:

::: code-group

```ts [libs/shared-backend/src/endpoints/router.ts]
import { given, router } from 'nestjs-endpoints';
import type { AppUser, Db } from 'di';

export default router({
  baseRoute: 'shared',
  expects: {
    db: given<Db>(),
    user: given<AppUser>(),
  },
});
```

```ts [apps/api/src/endpoints/router.ts]
export default router({
  providers: [PgDb],
  context: {
    inject: { db: PgDb },
    injectOnRequest: {
      user: decorated<AppUser>(CurrentUser()),
    },
  },
  externalRouters: [sharedRouter],
});
```

:::

`Db` and `AppUser` are interfaces in a package both import, so neither imports from the other.
The handlers of the library's endpoints, built with its router's `query()` and `mutation()`,
have `db` and `user`, typed. An app whose router doesn't give a name the library's router
expects fails as it starts, naming it.

See the [router options reference](../reference/router.md) for every option.
