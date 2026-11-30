import { z } from 'zod';
import router from '../router';

// A path parameter at the root, beside the name `list`.
export default router.query({
  path: z.object({ id: z.string() }),
  handler: ({ path }) => 'rooted view ' + path.id,
});
