import { z } from 'zod';
import { OrdersService } from './orders.service.js';
import router from './router.js';

export default router.mutation({
  summary: 'Place an order',
  description: 'Places an order, which starts out pending.',
  input: z.object({
    productId: z.string(),
    quantity: z.number().int().min(1).describe('How many to order'),
  }),
  output: z.object({
    id: z.number(),
    status: z.enum(['pending', 'paid', 'cancelled']),
  }),
  inject: { orders: OrdersService },
  handler: ({ input, orders }) => orders.create(input),
});
