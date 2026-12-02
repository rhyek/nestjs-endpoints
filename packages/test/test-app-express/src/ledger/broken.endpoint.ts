import { z } from 'zod';
import router from './router';

// Returns what its output refuses.
export default router.mutation({
  output: z.object({ id: z.number() }),
  handler: () => ({ id: 'one' }) as never,
});
