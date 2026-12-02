import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
import router from './router.js';

export default router.query({
  description: 'Lists orders, a page at a time.',
  query: z.object({ page: z.coerce.number().default(1) }),
  input: z.object({
    status: z
      .enum(['pending', 'paid', 'cancelled'])
      .optional()
      .describe('Only orders with this status'),
  }),
  output: z.array(orderSchema),
  inject: { orders: OrdersService },
  handler: ({ query, input, orders }) => orders.list(input.status, query.page),
});
