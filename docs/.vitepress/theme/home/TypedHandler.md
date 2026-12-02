```ts twoslash
// @filename: src/endpoints/orders/list.sample.ts
import { z } from 'zod';
import router from './router.js';
// ---cut---
export default router.query({
  description: 'Lists orders, a page at a time.',
  query: z.object({ page: z.coerce.number().default(1) }),
  input: z.object({
    status: z.enum(['pending', 'paid', 'cancelled']).optional()
      .describe('Only orders with this status'),
  }),
  // ...
  handler: ({ query, input }) => {
    //               ^?
    // ...
  },
});
```
