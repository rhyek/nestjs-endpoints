---
description: Inject providers and per-request values into endpoints and routers - for one endpoint, or once on a router for every endpoint under it.
---

# Dependency injection

Endpoints and routers take dependencies in two maps, `inject` and `injectOnRequest`, which
correspond to the two places a NestJS controller receives them: its constructor, and its
method's parameters. An endpoint declares them for itself, and a router
[for every endpoint under it](#router).

```ts twoslash
// @filename: src/endpoints/orders/$orderId.refund.sample.ts
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { CurrentUser, type User } from '../../auth/current-user.decorator.js';
import { PaymentsService } from '../../payments/payments.service.js';
import router from './router.js';
// ---cut---
export default router.mutation({
  // ---cut-start---
  path: z.object({ orderId: z.coerce.number() }),
  input: z.object({ reason: z.string() }),
  output: z.object({ refunded: z.boolean() }),
  // ---cut-end---
  // …
  // resolved once, as a controller's constructor arguments are
  inject: { payments: PaymentsService },
  // resolved on every request
  injectOnRequest: { user: decorated<User>(CurrentUser()) },
  handler: ({ path, input, payments, user }) =>
    payments.refund(path.orderId, input.reason, user.id),
});
```

Inject what an endpoint works with directly: the database, a queue, a mail client. Write a
service, as `PaymentsService` is here, for domain logic several endpoints share. See
[When to write a service](./architecture.md#services).

## `inject`: providers

`inject` is constructor injection. Each value is a provider's class, and the handler receives
its instance.

A provider registered under a token that is not a class needs [`decorated<T>()`](#decorated), which pairs
NestJS's [`@Inject()`](https://docs.nestjs.com/fundamentals/custom-providers#non-class-based-provider-tokens) with the type the handler should see:

```ts
import { Inject } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';

export default router.query({
  inject: {
    db: DbService,
    orders: decorated<OrderRepository>(Inject(ORDER_REPOSITORY)),
  },
  handler: ({ db, orders }) => {
    // …
  },
});
```

Register a provider in the `providers` of the [router](./routers.md) that owns the endpoint, or
export it from a module in that router's `imports`. A subrouter has
[its parent's](./router-scope.md#context) too.

## `injectOnRequest`: per-request values

`injectOnRequest` is parameter injection. Each value is a NestJS parameter decorator, wrapped in
[`decorated<T>()`](#decorated) to give it a type:

```ts
injectOnRequest: {
  req: decorated<Request>(Req()),
  session: decorated<SessionData>(Session()),
  // your own, made with createParamDecorator()
  user: decorated<User>(CurrentUser()),
}
```

## On a router {#router}

A router declares the same two maps in its `context`, and every endpoint under it, in its
subrouters' folders too, receives them as if it had declared them itself:

```ts
export default rootRouter.subrouter({
  context: {
    inject: { db: DbService },
    injectOnRequest: { user: decorated<User>(CurrentUser()) },
  },
});
```

A key both declare is the endpoint's. The router's top-level `inject`,
outside `context`, is for the router itself: see
[A router's own hooks and state](./routers.md#own). More in
[Router context](./routers.md#router-context).

## `decorated<T>()` {#decorated}

In a NestJS controller, a decorator says what to inject, and the type annotation of the
parameter it decorates says what that is:

```ts
// a NestJS controller
constructor(
  @Inject(ORDER_REPOSITORY) private orders: OrderRepository,
) {}

@Get()
find(@CurrentUser() user: User) {}
```

An endpoint has no parameter to annotate, so `decorated<T>()` carries both: the decorator,
which NestJS applies as it would to a parameter, and the type the handler receives:

```ts
inject: {
  orders: decorated<OrderRepository>(Inject(ORDER_REPOSITORY)),
},
injectOnRequest: {
  user: decorated<User>(CurrentUser()),
},
```

It is needed:

- **In `inject`, for a provider registered under a token that is not a class**, such as a
  string or a symbol. A class needs none: it is the token and the type at once.
- **In `injectOnRequest`, for every value**, since each is a parameter decorator.

### Typed once, used anywhere {#typed-once}

`decorated<T>()` returns a value any number of endpoints and routers can share. Declare it
once, beside the token or the decorator it types. A token's can take its interface's name,
as a class does, and a parameter decorator made for endpoints can be called once inside it:

```ts
// src/auth/current-user.ts
export const CurrentUser = decorated<User>(
  createParamDecorator((_, ctx) => /* … */)(),
);

// src/orders/order.repository.ts
export const OrderRepository =
  decorated<OrderRepository>(Inject(ORDER_REPOSITORY));
```

and an endpoint names it, typed, without repeating the type:

```ts
export default router.query({
  inject: { orders: OrderRepository },
  injectOnRequest: { user: CurrentUser },
  // …
});
```

## Per-endpoint guards, interceptors and decorators {#per-endpoint-decorators}

`guards` and `interceptors` take what [`@UseGuards()`](https://docs.nestjs.com/guards#binding-guards) and [`@UseInterceptors()`](https://docs.nestjs.com/interceptors#binding-interceptors) take, classes or
instances, for one endpoint. `decorators` takes any other method decorator, applied to the
endpoint's handler method, such as metadata a guard reads:

```ts
import { SetMetadata } from '@nestjs/common';

export default router.mutation({
  guards: [AdminGuard],
  interceptors: [AuditInterceptor],
  decorators: [SetMetadata('audit', 'refund')],
  // …
});
```

An endpoint's guards run after those of its routers, and its interceptors inside theirs.

For anything a whole folder needs, declare it once on the
[router](./routers.md#middleware-interceptors-and-guards).
