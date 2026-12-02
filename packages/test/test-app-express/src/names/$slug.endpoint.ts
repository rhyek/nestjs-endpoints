import { z } from 'zod';
import router from './router';

// A parameter of an endpoint file, beside `list`, `extra/` and the controller at `legacy`.
export default router.query({
  path: z.object({ slug: z.string() }),
  handler: ({ path }) => 'slug ' + path.slug,
});
