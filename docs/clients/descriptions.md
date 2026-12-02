---
description: An endpoint's summary and description, and its fields' descriptions, on hover in its generated clients and in the OpenAPI document.
---

# Descriptions

An endpoint's `summary` and `description`, and the
[`.describe()`](https://zod.dev/metadata#describe) of its fields, show on hover in its generated
clients and describe it in the [OpenAPI document](./openapi.md):

```ts
export default router.mutation({
  summary: 'Place an order',
  description: 'Places an order, which starts out pending.',
  input: z.object({
    quantity: z.number().int().describe('How many to order'),
  }),
  // …
});
```

```ts twoslash
import { createApiClient } from './generated/fetch-client.js';
const client = createApiClient();
// ---cut---
client.orders.create;
//            ^?
```
