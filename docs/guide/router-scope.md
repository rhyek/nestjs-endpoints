---
description: Router scope - what a router declares applies to its folder and every subrouter under it, and to nothing outside - context and providers, lifecycle hooks, guards, interceptors and middleware, and the order each runs in.
---

# Router scope

In NestJS a guard or an interceptor is
[global-scoped, controller-scoped or method-scoped](https://docs.nestjs.com/guards#binding-guards),
and middleware runs for the path strings or controller classes that a module's
[`configure()`](https://docs.nestjs.com/middleware#applying-middleware) lists, anywhere in the
app.

A nestjs-endpoints router adds a scope between global and controller, for all of them: what it
declares applies to every <Endpoint>endpoint</Endpoint> in its folder, to its subrouters and to
theirs, and to nothing outside it. That holds for its guards, interceptors and middleware, its
`context`, its providers and imports, and its lifecycle hooks.

<llm-exclude>
<ScopeGraph />
</llm-exclude>

This page follows one folder, with a parent router and two child routers under it. The samples
below are the parent, the `$childId/` router and its `edit` endpoint:

```
src/endpoints/parent/
├── router.ts              parent router
├── $childId/
│   ├── router.ts          child router, the parent's subrouter()
│   ├── edit.endpoint.ts
│   └── view.endpoint.ts
└── other/
    ├── router.ts          another child router
    ├── list.endpoint.ts
    └── create.endpoint.ts
```

::: code-group

```ts [parent/router.ts]
import rootRouter from '../router.js';

export default rootRouter.subrouter({
  imports: [ParentModule],
  context: { inject: { store: ParentStore } },
  middleware: [ParentMiddleware],
  guards: [ParentGuard],
  interceptors: [ParentInterceptor],
});
```

```ts [parent/$childId/router.ts]
import parentRouter from '../router.js';

export default parentRouter.subrouter({
  context: { path: z.object({ childId: z.uuid() }) },
  middleware: [ChildMiddleware],
  guards: [ChildGuard],
  interceptors: [ChildInterceptor],
});
```

:::

```ts
// src/endpoints/parent/$childId/edit.endpoint.ts
import childRouter from './router.js';

export default childRouter.mutation({
  input: z.object({ name: z.string() }),
  guards: [EndpointGuard],
  handler: ({ path, input, store }) =>
    store.save(path.childId, input.name),
});
```

In the diagrams below, <Owner parent>parent</Owner> is the parent router,
<Owner child>child</Owner> the child router, and <Owner endpoint>endpoint</Owner> the endpoint.

## Context and providers {#context}

The handler receives what every router above it declares in [`context`](./routers.md#router-context):

| In the handler | Declared by |
| --- | --- |
| `store` | <Owner parent>parent</Owner> `context.inject` |
| `path.childId` | <Owner child>child</Owner> `context.path` |
| `input` | <Owner endpoint>endpoint</Owner> `input` |

<Owner child>child</Owner> also has the `imports` and `providers` of
<Owner parent>parent</Owner>, so it lists only its own.

## Lifecycle hooks {#lifecycle}

Each of the three can declare NestJS's
[lifecycle hooks](https://docs.nestjs.com/fundamentals/lifecycle-events) in `lifecycle`. At each
lifecycle event, NestJS calls that hook on all three, in this order:

<FlowPair>
<FlowLane>

**Startup**

- `onModuleInit()`
  1. <Owner parent>parent</Owner> router
  2. <Owner child>child</Owner> router
  3. <Owner endpoint>endpoint</Owner>
- `onApplicationBootstrap()`
  1. <Owner parent>parent</Owner> router
  2. <Owner child>child</Owner> router
  3. <Owner endpoint>endpoint</Owner>

</FlowLane>
<FlowLane>

**Shutdown**

- `onModuleDestroy()`
  1. <Owner endpoint>endpoint</Owner>
  2. <Owner child>child</Owner> router
  3. <Owner parent>parent</Owner> router
- `beforeApplicationShutdown()`
  1. <Owner endpoint>endpoint</Owner>
  2. <Owner child>child</Owner> router
  3. <Owner parent>parent</Owner> router
- `onApplicationShutdown()`
  1. <Owner endpoint>endpoint</Owner>
  2. <Owner child>child</Owner> router
  3. <Owner parent>parent</Owner> router

</FlowLane>
</FlowPair>

Shutdown runs on
[`app.close()`](https://docs.nestjs.com/fundamentals/lifecycle-events#application-shutdown), or on a
signal once the app calls
[`enableShutdownHooks()`](https://docs.nestjs.com/fundamentals/lifecycle-events#application-shutdown).

## Guards and interceptors {#guards}

A request for the endpoint passes each one once, from the outer router in:

<FlowPair>
<FlowLane>

**`POST /parent/:childId/edit`**

- Guards
  1. <Owner parent>parent</Owner> `ParentGuard`
  2. <Owner child>child</Owner> `ChildGuard`
  3. <Owner endpoint>endpoint</Owner> `EndpointGuard`
- Interceptors, before the handler
  1. <Owner parent>parent</Owner> `ParentInterceptor`
  2. <Owner child>child</Owner> `ChildInterceptor`
- Handler
  1. <Owner endpoint>endpoint</Owner> `handler()`

</FlowLane>
<FlowLane :start="7">

**The response**

- Interceptors, after the handler
  1. <Owner child>child</Owner> `ChildInterceptor`
  2. <Owner parent>parent</Owner> `ParentInterceptor`

</FlowLane>
</FlowPair>

An endpoint's own [`interceptors`](../reference/endpoint.md#options) run after those of its
routers too. An [async interceptor](./async-interceptors.md) runs where its router's
`interceptors` lists it.

## Middleware {#middleware}

A NestMiddleware class, and a `(req, res, next)` function, run first, before any guard, from
the outer router in:

<FlowPair>
<FlowLane>

**`POST /parent/:childId/edit`**

- Middleware
  1. <Owner parent>parent</Owner> `ParentMiddleware`
  2. <Owner child>child</Owner> `ChildMiddleware`
- Then the guards, the interceptors and the handler

</FlowLane>
</FlowPair>

## One instance each {#instances}

Each provider, guard and interceptor of a router is one instance, for every endpoint and
router under it: `ParentGuard` is made once, with what <Owner parent>parent</Owner> provides
and imports.

A router's [async interceptors](./async-interceptors.md) are given the providers of its own
router: where a subrouter gives another provider under the same `context` key, each router's
function has its own router's.

A subrouter that lists one again has an instance of its own. So does an endpoint, for a
guard or an interceptor. Both instances run, the parent's first:

```ts
// src/endpoints/parent/$childId/router.ts
export default parentRouter.subrouter({
  // A second ParentGuard, for this folder.
  guards: [ParentGuard, ChildGuard],
});
```

## A router from another package {#external-routers}

A router another lists in its [`externalRouters`](./routers.md#a-router-from-another-package)
has everything a subrouter of that router has, the `context` too, though it was made with
`router()` in a package of its own.
