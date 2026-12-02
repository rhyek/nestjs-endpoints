import { z } from 'zod';
import router from './router';
import { flow } from './seen';

// Its input is validated after its router's async interceptor has begun.
export default router.mutation({
  input: z.object({ amount: z.number() }),
  handler: ({ input }) => {
    flow.push('handler');
    return input;
  },
});
