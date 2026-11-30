import rootRouter from '../router.js';
import { OrdersService } from './orders.service.js';

export default rootRouter.subrouter({
  providers: [OrdersService],
  namespace: true,
  description: 'Placing and tracking orders.',
});
