---
description: Async interceptors - an async function in a router's or an endpoint's interceptors that runs before and after the rest of the request, around await next(), with what the handler is given.
---

# Async interceptors

A function in a router's or an endpoint's `interceptors` runs around the rest of the request,
as a NestJS interceptor does, with `await next()` in place of an observable. What it does before
`await next()` runs before the handler. What it does after runs once the
handler has returned, before the response is sent. It is given what a handler under it is
given: on a router, the router's [`context`](./routers.md#router-context):

```ts twoslash
// @filename: src/endpoints/billing/router.sample.ts
import { Logger } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import {
  CurrentUser,
  type User,
} from '../../auth/current-user.decorator.js';
import router from '../router.js';
// ---cut---
export default router.subrouter({
  providers: [Logger],
  context: {
    inject: { logger: Logger },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
  interceptors: [
    async ({ context, req, res, next }) => {
      const { logger, user } = context;
      const started = Date.now();
      try {
        await next();
      } finally {
        const took = Date.now() - started;
        logger.log(`user ${user.id}: ${took}ms`);
      }
    },
  ],
});
```

On a router, it applies to every endpoint under it, as the router's guards and interceptors
do. See [Router scope](./router-scope.md). On an endpoint, it applies to that endpoint alone,
runs inside its routers' interceptors, and is given everything its handler is:

```ts twoslash
// @filename: src/endpoints/orders/$orderId.view.sample.ts
import { z } from 'zod';
import router from './router.js';
// ---cut---
export default router.query({
  path: z.object({ orderId: z.coerce.number() }),
  interceptors: [
    async ({ context, next }) => {
      await next();
      console.log(`viewed order ${context.path.orderId}`);
    },
  ],
  handler: ({ path }) => ({ id: path.orderId }),
});
```

## What it is given {#given}

- **`context`** has the `path`, and each key of `inject` and `injectOnRequest`: on a router,
  those of its `context` and of the routers above it; on an endpoint, its own as well.
- **`req` and `res`** are the request and the response, the same objects `@Req()` and `@Res()`
  give the endpoint. They are [typed by your app](#typing), and `any` until it says how.
- **`next`** runs the rest of the request, once.

## `await next()` {#next}

It continues the request: any subsequent interceptors, and finally the
<Endpoint>endpoint</Endpoint> handler. The guards and the NestJS middleware have run by then.

It throws what fails after it:

- **The request's validation:** a `path`, `query`, `headers` or `input` its schema refuses,
  a `400` with Zod's issues.
- **The response's validation:** a result `output` refuses, a `500`.
- **The handler:** what it throws, an HTTP exception or any other error.
- **An interceptor** after it: what it throws.

## When it runs {#order}

With the other interceptors of the same `interceptors`, in the order it lists them. A
router's run before the routers' and endpoints' under it, and an endpoint's last:

<FlowLane narrow>

- Middleware
  1. Every NestJS middleware
- Guards
  1. Every guard
- <mark>Interceptors</mark>
  1. Before the handler, in list order
- Endpoint
  1. Its handler
- <mark>Interceptors</mark>
  1. After the handler, in reverse

</FlowLane>

See [Router scope](./router-scope.md#middleware) for the whole order.

## Stopping a request {#stopping}

To stop a request, throw a [NestJS HTTP exception](https://docs.nestjs.com/exception-filters#built-in-http-exceptions)
for a status. It is answered as a controller's error is, through your exception filters.

## What it returns {#returns}

If it returns nothing, the client gets the endpoint's response. If it returns a value, the client
gets that value instead, and the endpoint's `output` schema doesn't check it. If it returns a
value without calling `next()`, the endpoint's handler never runs, which is how a cache works.

```ts twoslash
// @filename: src/endpoints/billing/router.sample.ts
import router from '../router.js';
// ---cut---
export default router.subrouter({
  interceptors: [
    // Returns nothing: the response is the endpoint's.
    async ({ next }) => {
      const started = Date.now();
      await next();
      console.log(`took ${Date.now() - started}ms`);
    },
    // Returns a value: it replaces the response.
    async ({ next }) => {
      const data = await next();
      return { data, servedAt: new Date().toISOString() };
    },
  ],
});
```

## Typing `req` and `res` {#typing}

They are typed as your HTTP adapter types them once the app declares its application type, the
one it gives `NestFactory.create()`, in `Register`:

```ts
// src/main.ts, or any file of the app
import type {
  NestExpressApplication,
} from '@nestjs/platform-express';
// import type {
//   NestFastifyApplication,
// } from '@nestjs/platform-fastify';
// import type {
//   NestNodeApplication,
// } from '@nestjs/platform-node';

declare module 'nestjs-endpoints' {
  interface Register {
    app: NestExpressApplication;
  }
}
```

An async interceptor then has them typed, on a router or an endpoint:

```ts twoslash
// @filename: src/endpoints/billing/router.sample.ts
import type { NestExpressApplication } from '@nestjs/platform-express';
import router from '../router.js';

declare module 'nestjs-endpoints' {
  interface Register {
    app: NestExpressApplication;
  }
}
// ---cut---
export default router.subrouter({
  interceptors: [
    async ({ req, res, next }) => {
      //     ^?
      await next();
    },
  ],
});
```

## In a module of its own {#module}

A function written in a module of its own, to share between routers and endpoints, takes
the context it needs as a type argument:

```ts
import type { Logger } from '@nestjs/common';
import type { AsyncInterceptor } from 'nestjs-endpoints';

export const timed: AsyncInterceptor<{
  logger: Logger;
}> = async ({ context, next }) => {
  await next();
  context.logger.log('done');
};
```

## Testing {#testing}

An endpoint's [`invoke()`](./testing.md#invoke) runs no interceptors: test an async
interceptor over HTTP.
