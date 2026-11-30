---
description: An endpoint's output schema — the response it validates, several kinds of result, and transforms in output schemas.
---

# Responses

`output` is the Zod schema of an endpoint's response body. The compiler checks the handler's
return value against it, the response is parsed with it before it is sent, and the
[generated clients](../clients/codegen.md) take the response's type from it.

Without `output`, the response is sent unvalidated and the generated client types it as `unknown`.

## One response

With a single schema, return the value. The endpoint answers `200`, whatever its method, unless
an [`HttpCode()`](https://docs.nestjs.com/controllers#status-code) among its
[`decorators`](../reference/endpoint.md#options) sets another success status:

```ts
decorators: [HttpCode(201)],
```

The OpenAPI document and the generated clients have that status in place of `200`. A `204` or
`205` has no body: the endpoint then takes no `output`, and the generated client's `data` is
`void`.

```ts twoslash
// @filename: src/endpoints/orders/$orderId.view.sample.ts
import { z } from 'zod';
import { OrdersService } from './orders.service.js';
import router from './router.js';
// ---cut---
export default router.query({
  path: z.object({ orderId: z.coerce.number() }),
  output: z.object({
    id: z.number(),
    status: z.enum(['pending', 'paid', 'cancelled']),
    total: z.number(),
  }),
  inject: { orders: OrdersService },
  // `orders.find()` returns more fields than `output` declares
  handler: ({ path, orders }) => orders.find(path.orderId),
});
```

Parsing strips the keys the schema doesn't declare, so a handler can return a whole record and
send only what `output` names. A return value that fails `output` is answered `500`.

## Several kinds of result

When a request can come to several outcomes the caller must handle, make `output` a union of
them, each answered with the endpoint's success status. See [Result unions](./result-unions.md).

What stops a request from being served is not a result: throw one of
[NestJS's HTTP exceptions](./nestjs.md#errors), which answers with its own status and reaches the
generated client as a [`ResponseError`](../clients/calls.md#errors).

## Transforms in output schemas

A [`.transform()`](https://zod.dev/api#transform) in an `output` schema hides what it produces from the generated clients. Use
[`.overwrite()`](https://zod.dev/v4#overwrite) for a transform that keeps the type, or say what
it produces with [`.meta()`](https://zod.dev/metadata#meta):

```ts
// the same type in and out
z.string().overwrite((value) => value.toUpperCase());

// another type out: say which
z.date()
  .transform((date) => date.toISOString())
  .meta({ type: 'string', format: 'date-time' });
```
