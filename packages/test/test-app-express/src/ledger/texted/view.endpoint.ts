import { z } from 'zod';
import router from './router';

export default router.mutation({
  output: z.object({ said: z.string() }).nullable(),
  handler: () => null,
});
