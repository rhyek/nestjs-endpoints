import { z } from 'zod';
import router from './router';

// With a path parameter: it refuses a name beside it before any guard of its routers.
export default router.query({
  path: z.object({ item: z.string() }),
  handler: () => null,
});
