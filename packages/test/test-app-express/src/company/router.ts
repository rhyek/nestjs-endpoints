import { router } from 'nestjs-endpoints';
import { OrderLog, OrderModule, recording } from './order';

// The top of a tree of four routers, each made with the `subrouter()` of the one above it:
// each records what it does, to show the order it does it in.
export default router({
  baseRoute: 'company',
  imports: [OrderModule],
  context: {
    inject: { log: OrderLog },
  },
  ...recording('company'),
});
