---
description: How to lay out an API built with nestjs-endpoints - one root in the app module, the resource in the path, a router for everything a folder shares, self-contained endpoints, outcomes as results and failures as exceptions, and GET where it fits.
---

# Recommended architecture

nestjs-endpoints serves any layout you give it. The one below uses what the library is built
for: URLs that name what they act on, folders that declare what they share once, endpoint files
that hold their own logic, and responses that name every outcome a caller acts on. Start new APIs this way, and write new endpoints this way in
an API that is laid out otherwise.

## One root, in the app module {#root}

The app module calls `NestjsEndpoints.forRoot` once. It holds what the whole API has: its root
[router](./routers.md#the-root-router), made with `router()` in `src/endpoints/router.ts`, which
serves every endpoint file under that folder, and the [clients](../clients/codegen.md) generated
from them.

```ts
// src/app.module.ts
import path from 'node:path';
import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router.js';

@Module({
  imports: [
    NestjsEndpoints.forRoot({
      router,
      clients: () => [
        {
          type: 'react-query',
          outputFile: path.join(
            import.meta.dirname,
            '../../web/src/api-client.tsx',
          ),
        },
      ],
    }),
  ],
})
export class AppModule {}
```

- **Every other router is a `router.ts`** in the folder it owns, made with the `subrouter()` of
  the router above it, which finds it. The app module lists none of them.
- **The root router file stays lean.** A test of a router under it imports it, with what it
  imports. See [Invoking an endpoint directly](./testing.md#invoke).
- **Clients are declared here, not in `main.ts`**, and
  [`nestjs-endpoints generate`](../clients/codegen.md#the-command) writes them where the app is
  not running, in place of a script that creates the app to generate them.

## The resource in the path {#path}

The id of the thing an endpoint acts on goes in its URL, as a [path parameter](./file-based-routing.md#path-parameters),
not in its body. The URL then says what the request is about to everything that sees it: logs,
guards and middleware, rate limits, caches, and the generated client, where the call reads
`client.orders.cancel({ path: { orderId } })`.

```ts
// src/endpoints/orders/cancel.endpoint.ts  →  POST /orders/cancel
export default router.mutation({
  // The order acted on, hidden in the body.
  input: z.object({ orderId: z.number() }),
  // …
});
```

```ts twoslash
// @filename: src/endpoints/orders/$orderId.cancel.sample.ts
import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
import router from './router.js';
// ---cut---
// src/endpoints/orders/$orderId.cancel.endpoint.ts
//   →  POST /orders/:orderId/cancel
export default router.mutation({
  path: z.object({ orderId: z.coerce.number() }),
  output: orderSchema,
  inject: { orders: OrdersService },
  handler: ({ path, orders }) => orders.cancel(path.orderId),
});
```

- **Several actions on one resource follow its parameter in the file name:** `$orderId.view`,
  `$orderId.cancel`, `$orderId.refund`, since a `.` in a name splits it into segments. Each
  stays one file, and the folder needs no subfolder per action. See
  [How a path is built](./file-based-routing.md#how-a-path-is-built).
- **An id that is the request's data stays in the body,** such as the product an order is for.

## A router for what a folder shares {#router}

What several endpoints in a folder all need goes on a `router.ts` in that folder, once: their
path parameters, the providers and per-request values they inject, their guards, middleware and
interceptors, and their group in the generated client. One or two endpoints that share something
declare it themselves. From three, give their folder a router.

A router reaches down its whole folder, so each level of a tree declares only what it adds:

```
src/endpoints/projects/
├── router.ts               guards, namespace, context
├── list.endpoint.ts
└── $projectId/
    ├── router.ts           guards, context.path
    ├── view.endpoint.ts
    ├── rename.endpoint.ts
    └── tasks/$taskId/
        ├── router.ts       context.path
        ├── rename.endpoint.ts
        ├── assign.endpoint.ts
        └── complete.endpoint.ts
```

The top router declares what every project endpoint shares:

```ts twoslash
// @filename: src/endpoints/projects/router.sample.ts
import type { CanActivate } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { CurrentUser, type User } from '../../auth/current-user.decorator.js';
import { ProjectsService } from './projects.service.js';
declare class SignedInGuard implements CanActivate {
  canActivate(): boolean;
}
// ---cut---
// src/endpoints/projects/router.ts
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  namespace: true,
  providers: [ProjectsService],
  guards: [SignedInGuard],
  context: {
    inject: { projects: ProjectsService },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
```

Each router below it is made with its parent's [`subrouter()`](./router-scope.md), and
adds its parameter, and a guard where it needs one:

```ts twoslash
// @filename: src/endpoints/projects/$projectId/router.sample.ts
import type { CanActivate } from '@nestjs/common';
import { z } from 'zod';
declare class ProjectMemberGuard implements CanActivate {
  canActivate(): boolean;
}
// ---cut---
// src/endpoints/projects/$projectId/router.ts
import projectsRouter from '../router.js';

export default projectsRouter.subrouter({
  guards: [ProjectMemberGuard],
  context: {
    path: z.object({ projectId: z.uuid() }),
  },
});
```

```ts twoslash
// @filename: src/endpoints/projects/$projectId/tasks/$taskId/router.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/$projectId/tasks/$taskId/router.ts
import projectRouter from '../../router.js';

export default projectRouter.subrouter({
  context: {
    path: z.object({ taskId: z.coerce.number() }),
  },
});
```

An endpoint three levels down declares none of it. Its handler receives both parameters, the
service and the current user, typed, and it runs behind both guards:

```ts twoslash
// @filename: src/endpoints/projects/$projectId/tasks/$taskId/router.ts
import { z } from 'zod';
import projectRouter from '../../router.js';

export default projectRouter.subrouter({
  context: { path: z.object({ taskId: z.coerce.number() }) },
});
// @filename: src/endpoints/projects/$projectId/tasks/$taskId/complete.sample.ts
import { z } from 'zod';
// ---cut---
// src/endpoints/projects/$projectId/tasks/$taskId/complete.endpoint.ts
//   →  POST /projects/:projectId/tasks/:taskId/complete
import taskRouter from './router.js';

export default taskRouter.mutation({
  output: z.object({ done: z.boolean() }),
  handler: ({ path, projects, user }) =>
    projects.completeTask(
      path.projectId,
      path.taskId,
      user.id,
    ),
});
```

Down the tree:

- **What a router has reaches everything under it**: its context, its providers and imports,
  and its guards, middleware and interceptors, which run from the outermost router in. A task
  endpoint runs `SignedInGuard`, then `ProjectMemberGuard`. See
  [Router scope](./router-scope.md).
- **[`namespace`](../clients/namespaces.md)** groups the endpoints under the router in the
  generated client: `client.projects.view(...)`.
- **A provider a router itself uses**, in its own lifecycle hooks or methods, goes in its
  top-level [`inject`](./routers.md#own), apart from `context`.

## Self-contained endpoints {#repr}

An endpoint file holds its request, its response, and the work between them: the
[REPR pattern](https://www.apitemplatepack.com/docs/introduction/repr-pattern/) (request,
endpoint, response). Reading one file tells you everything the endpoint does. The handler does
the work, with what it injects directly: the database, a queue, a mail client. Here `DbService`
is the app's Drizzle database, which a module provides under that class, as
`{ provide: DbService, useFactory: () => drizzle(process.env.DATABASE_URL!, { schema }) }`, so
endpoints inject it by its class.

```ts twoslash
// @filename: src/endpoints/orders/$orderId.cancel.sample.ts
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { DbService } from '../../db/db.service.js';
import { orders } from '../../db/schema.js';
import router from './router.js';
// ---cut---
// src/endpoints/orders/$orderId.cancel.endpoint.ts
//   →  POST /orders/:orderId/cancel
import { NotFoundException } from '@nestjs/common';

export default router.mutation({
  path: z.object({ orderId: z.coerce.number() }),
  output: z
    .discriminatedUnion('result', [
      z.object({
        result: z.literal('cancelled'),
        id: z.number(),
      }),
      z.object({ result: z.literal('paid') }),
    ])
    .meta({ description: 'The order cancelled, or why not' }),
  inject: { db: DbService },
  handler: async ({ path, db }) => {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, path.orderId));
    if (!order) {
      throw new NotFoundException('No such order');
    }
    if (order.status === 'paid') {
      return { result: 'paid' };
    }
    await db
      .update(orders)
      .set({ status: 'cancelled' })
      .where(eq(orders.id, order.id));
    return { result: 'cancelled', id: order.id };
  },
});
```

- **An outcome the caller handles is a kind of result**: a paid order is refunded, not
  cancelled. See [Outcomes are results](#results).
- **A request the endpoint can't serve throws**, with its status, as one for an order that
  doesn't exist.
- **The schema's [`.meta({ description })`](https://zod.dev/metadata#meta)** describes the response
  in the [OpenAPI document](../clients/openapi.md).

An endpoint keeps its own helpers and state too, as a controller does. `properties` are its
fields, `methods` its methods, and `lifecycle` its setup and teardown:

```ts twoslash
// @filename: src/endpoints/products/$productId.price.sample.ts
import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { DbService } from '../../db/db.service.js';
import { products } from '../../db/schema.js';
import router from '../router.js';
// ---cut---
// src/endpoints/products/$productId.price.endpoint.ts
//   →  POST /products/:productId/price
export default router.query({
  path: z.object({ productId: z.string() }),
  output: z.object({ price: z.number() }),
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
    const price = this.prices.get(path.productId);
    if (price === undefined) {
      throw new NotFoundException('No such product');
    }
    return { price };
  },
});
```

See [State and lifecycle](./state-and-lifecycle.md) for what each of them reaches.

### When to write a service {#services}

Write a service for domain knowledge that several endpoints need: the rules for pricing an
order, the steps of a sign-up that three endpoints start. Inject it where it is needed, and keep
the rest of each endpoint's work in the endpoint.

- **Infrastructure is injected directly.** A service that only forwards to the database adds a
  file to read and nothing to know.
- **One endpoint's logic stays in that endpoint,** however long it is. Its `methods` split it up.
- **Pure logic a folder's endpoints share** can be plain functions in a file beside them, with no
  provider at all.

## Outcomes are results, failures are exceptions {#results}

When a request can end in several ways its caller has to tell apart, each is a kind of result of
the endpoint's `output`: a [result union](./result-unions.md), one object per outcome, tagged by
the same key, as `cancel` above answers `cancelled` or `paid`. Every result is a `200`. What
stops the request from being served stays an HTTP error, with its status.

| When the request… | Answer with |
| --- | --- |
| Ends in an outcome the caller acts on: a paid order to refund instead, a slot already taken, a code that expired | A kind of result |
| Fails its schemas | A `400`, which the endpoint answers before its handler runs |
| Is refused by a guard | A `401` or `403`, from the guard |
| Asks for what doesn't exist, or what the handler can't do | One of [NestJS's HTTP exceptions](./nestjs.md#errors) |

The caller switches on the tag, with each branch typed, and a `default` that takes no kind has
the compiler find every caller that doesn't handle a kind the endpoint adds:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
declare const orderId: number;
declare function notify(message: string): void;
// ---cut---
const { data } = await client.orders.cancel({
  path: { orderId },
});

switch (data.result) {
  case 'cancelled':
    notify('The order is cancelled');
    break;
  case 'paid':
    notify('The order is paid: refund it instead');
    break;
  default:
    data satisfies never;
}
```

- **A result is handled where the endpoint is called**, since its kinds are that endpoint's own.
- **An error is handled once, where the app handles errors**: a
  [`ResponseError`](../clients/calls.md#errors) for a status, and a
  [`ConnectionError`](../clients/calls.md#errors) for a request nothing answered. They're the
  same for every endpoint.

## One client per app, configured once {#clients}

Each app that calls the API gets the client that fits it, declared in `clients`: a
[React Query client](../clients/react-query.md) for a React front end, and a
[fetch client](../clients/fetch.md) for anything else: a server, a script, another service, your
tests. Both send through `fetch`, so they need nothing installed beyond TanStack Query for React.
Reach for the [axios client](../clients/axios.md) only where an app already builds on axios and
wants its instance: its interceptors, its adapters, its defaults.

Make the client in one place of the app, and put what every call needs there: the API's
`baseURL`, the `headers` every call sends, and an
[interceptor](../clients/calls.md#interceptors) for what depends on the request, such as a
token that changes:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
declare const session: { token(): Promise<string> };
// ---cut---
export const api = createApiClient({
  baseURL: 'https://api.example.com',
  headers: { 'x-client': 'admin' },
});

api.interceptors.request.use(async (request) => {
  const token = await session.token();
  request.headers['authorization'] = `Bearer ${token}`;
  return request;
});
```

Every client takes the same config and calls an operation the same way, so an app that moves
from one client to another keeps its calls. See [Calling the API](../clients/calls.md).

## `GET` where the use case calls for it {#get}

An endpoint is a `POST` unless it sets `method`, and the generated client calls every method the
same way. Use `GET` where a caller other than the client needs it: a health check, a URL a
browser or another system requests directly, or a response that HTTP caches should hold.

```ts twoslash
// @filename: src/endpoints/health.sample.ts
import { z } from 'zod';
import router from './router.js';
// ---cut---
// src/endpoints/health.endpoint.ts  →  GET /health
export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
```

A `GET` takes [`query`](./endpoints.md#the-request), not `input`. A read is `router.query()`
whatever its method.

## In an API laid out otherwise {#existing}

Write what you add this way, even where the endpoints around it are not. Leave the others as
they are until you set out to change them.

## What to reach for {#features}

| You need | Use |
| --- | --- |
| The API's root router | A [`router()`](../reference/router.md#router) in `src/endpoints/router.ts`, given to [`NestjsEndpoints.forRoot`](../reference/router.md#nestjsendpoints-forroot) once, in the app module |
| The API's generated clients | `clients`, in the same [`NestjsEndpoints.forRoot`](../clients/codegen.md#set-it-up) |
| The id of what an endpoint acts on | A `$param` file or folder, and [`path`](./file-based-routing.md#path-parameters) |
| Several actions on one resource | [A `.` after the parameter](./file-based-routing.md#how-a-path-is-built): `$orderId.cancel` |
| A parameter, an injection, a guard or middleware three endpoints share | A `router.ts`, with [`context`](./routers.md#router-context) |
| A router for a folder under another router's | A `router.ts` made with the [`subrouter()`](./router-scope.md) of the router above |
| The current user, or another per-request value | [`injectOnRequest`](./dependency-injection.md#injectonrequest-per-request-values) with `decorated()` |
| An endpoint's own helpers and state | [`methods` and `properties`](./state-and-lifecycle.md), on `this` |
| Setup or teardown | [`lifecycle`](./state-and-lifecycle.md#lifecycle-hooks), on an endpoint or [a router](./routers.md#own) |
| A provider the router itself uses | The router's own [`inject`](./routers.md#own) |
| Endpoints several apps of a monorepo share | A library's router, in the [`externalRouters`](./routers.md#a-router-from-another-package) of one of the app's |
| A folder's guards, middleware or interceptors | [Its router](./routers.md#middleware-interceptors-and-guards), not `app.use()` in `main.ts` |
| Code before and after a folder's requests, with what its router gives | An [async interceptor](./async-interceptors.md) in the router's `interceptors` |
| A guard that treats some of a folder's endpoints differently | A mark on those endpoints, set with [`decorators`](./dependency-injection.md#per-endpoint-decorators) and read by the router's guard |
| Several kinds of result | A [result union](./result-unions.md) as `output` |
| A front end's client | A [React Query client](../clients/react-query.md) in `clients` |
| A client for a server, a script or tests | A [fetch client](../clients/fetch.md) |
| A client on an axios instance an app already configures | An [axios client](../clients/axios.md) |
| A header or a token on every call | The client's [`headers`](../clients/calls.md#create-a-client), or a request [interceptor](../clients/calls.md#interceptors) |
| A server nothing answers from | [`isConnectionError()`](../clients/calls.md#errors), where the app shows errors |
| A request the endpoint can't serve | [NestJS's HTTP exceptions](./nestjs.md#errors) |
| A description in the OpenAPI document | [`.meta({ description })`](../clients/openapi.md) |
| A group in the generated client | [`namespace`](../clients/namespaces.md) |
| A URL a browser or another system calls | [`method: 'get'`](./endpoints.md#http-method), with `query` |
