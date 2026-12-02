import { z } from 'zod';
import { orderSchema } from './order.schema.js';
import { OrdersService } from './orders.service.js';
import router from './router.js';

export default router.query({
  path: z.object({ orderId: z.coerce.number() }),
  output: orderSchema,
  inject: { orders: OrdersService },
  handler: ({ path, orders }) => orders.find(path.orderId),
});
