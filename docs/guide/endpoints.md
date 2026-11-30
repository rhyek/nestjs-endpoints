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
// @filename: src/endpoints/orders/create.sample.ts
// ---cut---
// src/endpoints/orders/create.endpoint.ts  →  POST /orders/create
import { z } from 'zod';
import { DbService } from '../../db/db.service.js';
import { orders } from '../../db/schema.js';
import router from './router.js';

export default router.mutation({
  input: z.object({
    productId: z.string(),
    quantity: z.number().int().min(1),
  }),
  output: z.object({
    id: z.number(),
    status: z.enum(['pending', 'paid', 'cancelled']),
  }),
  inject: { db: DbService },
  handler: async ({ input, db }) => {
    const [order] = await db
      .insert(orders)
      .values(input)
      .returning();
    return order;
  },
});
```

Use `router.query()` for reads and `router.mutation()` for writes. They serve requests the
same way; the builder only decides whether the [React Query client](../clients/react-query.md)
generates a query hook or a mutation hook.

## The request

An endpoint reads a request from up to four places, each with its own schema:

| Option | Reads | In the handler |
| --- | --- | --- |
| `path` | The path parameters (`/orders/:orderId`) | `path` |
| `query` | The search parameters (`?page=2`) | `query` |
| `headers` | The headers (`x-tenant: acme`) | `headers` |
| `input` | The JSON body | `input` |

```ts twoslash
// @filename: src/endpoints/orders/list.sample.ts
import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
// ---cut---
// src/endpoints/orders/list.endpoint.ts
//   →  POST /orders/list?page=2
import router from './router.js';

export default router.query({
  query: z.object({ page: z.coerce.number().default(1) }),
  input: z.object({
    status: z.enum(['pending', 'paid', 'cancelled']).optional(),
  }),
  output: z.array(orderSchema),
  inject: { orders: OrdersService },
  handler: ({ query, input, orders }) =>
    orders.list(input.status, query.page),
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

- **A `GET` or a `HEAD` takes `query`, not `input`:** its request has no body.
- **A `HEAD` takes no `output` either:** its response has no body. It answers `200`, or the
  status an [`HttpCode()`](https://docs.nestjs.com/controllers#status-code) of its `decorators` sets or an HTTP exception its handler throws, and the generated client's `data` is `void`.
  A `GET` endpoint answers `HEAD` at its own URL already.

## The response

`output` is a Zod schema for the response body. See [Responses](./responses.md).

## Descriptions

An endpoint's `summary` and `description`, and the
[`.describe()`](https://zod.dev/metadata#describe) of its schemas and their fields, describe it
in the [OpenAPI document](../clients/openapi.md) and in its generated clients:

```ts
export default router.mutation({
  summary: 'Place an order',
  description: 'Places an order, which starts out pending.',
  input: z.object({
    productId: z.string(),
    quantity: z.number().int().describe('How many to order'),
  }),
  // …
});
```

A client's method shows the endpoint's route, description and summary on hover:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
client.orders.create;
//            ^?
```

and a field its description, at the call:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
await client.orders.create({
  body: { productId: 'p1', quantity: 2 },
  //                       ^?
});
```

A field's description is also in the React Query client's
[request schemas](../clients/react-query.md#request-schemas).

## The handler

The handler receives one object: the parsed `path`, `query`, `headers` and `input`, and everything from
[`inject` and `injectOnRequest`](./dependency-injection.md) under the names you gave them. It
returns the response body, or a promise of it. See the
[endpoint options reference](../reference/endpoint.md) for every option.
