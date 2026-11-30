import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
import router from './router.js';

export default router.mutation({
  path: z.object({ orderId: z.coerce.number() }),
  output: z.discriminatedUnion('result', [
    z.object({ result: z.literal('cancelled'), order: orderSchema }),
    z.object({ result: z.literal('paid'), total: z.number() }),
  ]),
  inject: { orders: OrdersService },
  handler: ({ path, orders }) => {
    const order = orders.find(path.orderId);
    if (order.status === 'paid') {
      return { result: 'paid', total: order.total };
    }
    return { result: 'cancelled', order: orders.cancel(order.id) };
  },
});
