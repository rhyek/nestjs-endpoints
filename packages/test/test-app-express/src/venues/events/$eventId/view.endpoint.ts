import { z } from 'zod';
import router from '../router';

export default router.query({
  output: z.object({ eventId: z.number(), inherited: z.array(z.string()) }),
  handler: (given) => ({
    eventId: given.path.eventId,
    inherited: ['venues', 'tenant'].filter((key) => key in given),
  }),
});
