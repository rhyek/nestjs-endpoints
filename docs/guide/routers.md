---
description: Routers — NestJS modules that serve a folder's endpoints and give them a URL prefix, providers, middleware, interceptors and guards.
---

# Routers

A router is a NestJS module that owns a folder of endpoints: the folder of its `router.ts`. It
finds the endpoint files under that folder, registers them, and gives each one its URL.

A router also carries what its endpoints share: a URL prefix, providers, middleware,
interceptors, guards, a [context](#router-context) of path parameters and injections, and a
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
});
```

```ts
// src/endpoints/orders/list.endpoint.ts
import ordersRouter from './router.js';

export default ordersRouter.query({ handler: () => [] });
```

A subrouter owns its folder: the router above doesn't serve the endpoints in it. It has
everything its parent has, under what it declares itself: its parent's `context`, providers,
imports, middleware, guards and interceptors. See [Router scope](./router-scope.md).

A `router.ts` that exports no router is an ordinary file, and its folder stays with the router
above.

## Middleware, interceptors and guards

A router's `middleware`, `interceptors` and `guards` apply to every endpoint in its folder, at
any depth of subrouters. [Router scope](./router-scope.md#guards) shows the order they run
in.

A function in a router's `interceptors` is an
[async interceptor](./async-interceptors.md): it runs code before and after the rest of the
request, around `await next()`, with what the router gives its endpoints.

## Router context

A router's `context` gives every endpoint under it, in its subrouters' folders too, providers
(`inject`), per-request values (`injectOnRequest`) and path parameters (`path`). Each handler
receives them, typed:

```ts twoslash
// @filename: src/endpoints/projects/$projectId/router.sample.ts
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { CurrentUser, type User } from '../../../auth/current-user.decorator.js';
import projectsRouter from '../router.js';
import { ProjectsService } from '../projects.service.js';
// ---cut---
// src/endpoints/projects/$projectId/router.ts
export default projectsRouter.subrouter({
  providers: [ProjectsService],
  context: {
    path: z.object({ projectId: z.uuid() }),
    inject: { projects: ProjectsService },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
```

```ts twoslash
// @filename: src/endpoints/projects/$projectId/view.sample.ts
import router from './router.js';
// ---cut---
// src/endpoints/projects/$projectId/view.endpoint.ts
export default router.query({
  handler: ({ path, projects, user }) =>
//            ^?
    projects.find(path.projectId, user.id),
});
```

A key an endpoint declares again replaces its router's, as a subrouter's replaces its parent's.
The router itself doesn't receive its context: it has its own [`inject`](#own).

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
  The endpoints under it get what its [`context`](#router-context) gives, not this.
- **A router starts before the routers and endpoints under it**, and stops after them. See
  [Router scope](./router-scope.md#lifecycle).

## A router from another package

A router a library of your monorepo exports goes in the `externalRouters` of one of the app's
routers. It sits under that router as a subrouter does, with its context, providers, guards and
interceptors:

```ts
// apps/api/src/endpoints/router.ts
import { sharedRouter } from 'shared-backend';

export default router({
  baseRoute: 'api',
  externalRouters: [
    sharedRouter.register({ baseRoute: 'v1/common' }),
  ],
});
```

`register()` gives it a base route of its own. A library's router names what it needs from the
app in `expects`, and the app's router gives it in `context`:

```ts
// libs/shared-backend/src/endpoints/router.ts
import { given, router } from 'nestjs-endpoints';
import type { Db } from 'di';

export default router({
  expects: { db: given<Db>() },
});
```

See the [router options reference](../reference/router.md#options).
