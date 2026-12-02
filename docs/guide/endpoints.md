---
description: Define an endpoint with its router's query() or mutation() — its request schemas, HTTP method, output and handler.
---

# Writing an endpoint

An endpoint is built with the `query()` or `mutation()` of the [router](./routers.md) of its
folder, the nearest `router.ts` at or above the endpoint file, which the file imports. Both take
the same options and return a NestJS controller class. Its URL comes from the file's place in the
folder: see [File-based routing](./file-based-routing.md). Every option is in the
[endpoint reference](../reference/endpoint.md).

```ts twoslash
// @filename: src/endpoints/hello.sample.ts
import { z } from 'zod';
import router from './router.js';
// ---cut---
// src/endpoints/hello.endpoint.ts  →  POST /hello
export default router.query({
  input: z.object({ name: z.string() }),
  output: z.string(),
  handler: ({ input }) => `Hello, ${input.name}!`,
});
```

Use `router.query()` for reads and `router.mutation()` for writes. They serve requests the
same way; the builder only decides whether the [React Query client](../clients/react-query.md)
generates a query hook or a mutation hook.

For one endpoint that uses most options at once, see [A full endpoint](./full-endpoint.md).

## The request

An endpoint reads a request from up to four places, each with its own schema:

| Option | Reads | In the handler |
| --- | --- | --- |
| `path` | The path parameters (`/orders/:orderId`) | `path` |
| `query` | The search parameters (`?page=2`) | `query` |
| `headers` | The headers (`x-tenant: acme`) | `headers` |
| `input` | The JSON body | `input` |

```ts twoslash
// @filename: src/endpoints/orders/by-customer/$customerId.sample.ts
import { z } from 'zod';
import { orderSchema } from '../order.schema.js';
import { OrdersService } from '../orders.service.js';
import router from '../router.js';
// ---cut---
// src/endpoints/orders/by-customer/$customerId.endpoint.ts
//   →  POST /orders/by-customer/:customerId?page=2
export default router.query({
  path: z.object({ customerId: z.coerce.number() }),
  query: z.object({ page: z.coerce.number().default(1) }),
  headers: z.object({ 'x-tenant': z.string() }),
  input: z.object({
    status: z.enum(['pending', 'paid', 'cancelled']).optional(),
  }),
  output: z.array(orderSchema),
  inject: { orders: OrdersService },
  handler: ({ path, query, headers, input, orders }) =>
    orders.listFor(
      headers['x-tenant'],
      path.customerId,
      input.status,
      query.page,
    ),
});
```

- **`path`, `query` and `headers` values arrive as strings.** Read numbers with [`z.coerce.number()`](https://zod.dev/api#coercion),
  dates with [`z.coerce.date()`](https://zod.dev/api#coercion) and booleans with [`z.stringbool()`](https://zod.dev/api#stringbool).
- **Path parameters** come from the `$` segments of the file's path. See
  [File-based routing](./file-based-routing.md#path-parameters).
- **`headers` names each header in lowercase**, as a request has it: `'x-tenant'`. A header it
  doesn't name is ignored, whatever the object's strictness, as browsers and proxies add their
  own.
- **A request that fails a schema is answered `400`** with the Zod issues, before the handler
  runs.

## HTTP method

An endpoint is a `POST` unless it sets `method` to `'get'`, `'head'`, `'put'`, `'patch'`,
`'delete'` or `'options'`. Set it only for a caller other than the generated client that needs a
particular method, such as a health probe or an OAuth callback that must be a `GET`.

## Responses

`output` is the Zod schema of an endpoint's response body. The compiler checks the handler's
return value against it, the response is parsed with it before it is sent, and the
[generated clients](../clients/codegen.md) take the response's type from it. Without `output`,
the response is sent unvalidated and the generated client types it as `unknown`.

When a request can come to several outcomes the caller must handle, make `output` a union of
them. See [Typed result unions](./result-unions.md).

### Transforms in output schemas

An `output` schema with a [`.transform()`](https://zod.dev/api#transform) fails as the app
starts, since the generated clients can't know what it produces. Use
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

## The handler

The handler receives one object: the parsed `path`, `query`, `headers` and `input`, and everything from
[`inject` and `injectOnRequest`](./dependency-injection.md) under the names you gave them. It
returns the response body, or a promise of it. See the
[endpoint options reference](../reference/endpoint.md) for every option.
