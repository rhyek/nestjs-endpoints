import { z } from 'zod';
import router from './router';

export default router.query({
  output: z.object({ venues: z.array(z.string()), tenant: z.string().optional() }),
  handler: ({ venues, tenant }) => ({ venues: venues.names(), tenant }),
});
