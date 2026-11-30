---
description: Answer with one of several kinds of result, with a Zod discriminated union as an endpoint's output, and branch on it in a generated client and in React Query.
---

# Result unions

An endpoint has one `output` schema. When a request can come to several outcomes the caller
must handle, make that schema a
[discriminated union](https://zod.dev/api#discriminated-unions): one object per kind of result,
each tagged by the same key. The handler returns one of them, and the client branches on the
tag, with each branch typed.

A paid order can't be cancelled, only refunded. Cancelling one is an outcome the caller acts on,
not a failure of the request:

```ts twoslash
// @filename: src/endpoints/orders/$orderId.cancel.sample.ts
import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
// ---cut---
// src/endpoints/orders/$orderId.cancel.endpoint.ts
import router from './router.js';

export default router.mutation({
  path: z.object({ orderId: z.coerce.number() }),
  output: z.discriminatedUnion('result', [
    z.object({
      result: z.literal('cancelled'),
      order: orderSchema,
    }),
    z.object({ result: z.literal('paid'), total: z.number() }),
  ]),
  inject: { orders: OrdersService },
  handler: ({ path, orders }) => {
    const order = orders.find(path.orderId);
    if (order.status === 'paid') {
      return { result: 'paid', total: order.total };
    }
    const cancelled = orders.cancel(order.id);
    return { result: 'cancelled', order: cancelled };
  },
});
```

- **Every result is a `200`.** The tag tells them apart, so the response's status stays what it
  is in HTTP: the request was served.
- **The handler returns the result as it is.** Each one is checked against its kind: a
  `{ result: 'paid' }` without `total` doesn't compile.
- **The union is the response's one schema**, in the generated clients and the
  [OpenAPI document](../clients/openapi.md), where it is a `oneOf`.

## With a client

A call resolves with the result. Switch on its tag, and each branch has that kind's keys:

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
declare const orderId: number;
// ---cut---
const { data } = await client.orders.cancel({
  path: { orderId },
});

switch (data.result) {
  case 'cancelled':
    console.log(`Order #${data.order.id} is cancelled`);
    //                         ^?
    break;
  case 'paid':
    console.log(`Refund ${data.total} instead`);
    //                         ^?
    break;
}
```

To have the compiler find every caller that doesn't handle a kind of result the endpoint adds,
end the `switch` with a `default` that takes none:

```ts
default:
  data satisfies never;
```

## With React Query

What a mutation's [`onSuccess`](https://tanstack.com/query/latest/docs/framework/react/guides/mutations#mutation-side-effects) is given is the result. Every kind arrives there, as the
success it is:

```tsx twoslash
import { useApiClient } from './generated/react-query-client.js';
declare function notify(message: string): void;
// ---cut---
export function CancelOrder({ orderId }: { orderId: number }) {
  const client = useApiClient();
  const cancel = client.orders.useCancel({
    mutation: {
      onSuccess: (data) => {
        switch (data.result) {
          case 'cancelled':
            notify(`Order #${data.order.id} is cancelled`);
            //                    ^?
            break;
          case 'paid':
            notify(`Refund ${data.total} instead`);
            //                    ^?
            break;
        }
      },
    },
  });

  return (
    <button onClick={() => cancel.mutate({ path: { orderId } })}>
      Cancel
    </button>
  );
}
```

A mutation's or a query hook's [`data`](https://tanstack.com/query/latest/docs/framework/react/guides/queries) is the result too. [`error`](https://tanstack.com/query/latest/docs/framework/react/guides/mutations), [`onError`](https://tanstack.com/query/latest/docs/framework/react/guides/mutations#mutation-side-effects) and [`isError`](https://tanstack.com/query/latest/docs/framework/react/guides/mutations) are for a
request that failed, never for a kind of result.
