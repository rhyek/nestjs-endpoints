import router from './router';
import { wrapping } from './wrap';

// An interceptor of its own too, inside its router's.
export default router.mutation({
  interceptors: [wrapping('endpoint')],
  handler: () => ({ said: 'hi' }),
});
