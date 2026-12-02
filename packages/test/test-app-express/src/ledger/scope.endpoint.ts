import router from './router';
import { scope } from './scope';

// What its handler runs in: the scope an async interceptor ran `next()` in.
export default router.mutation({
  handler: () => ({ from: scope.getStore()?.from ?? null }),
});
