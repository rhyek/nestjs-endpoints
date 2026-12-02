import { z } from 'zod';
import router from './router';

// A parameter under a name: `/names/extra/list` is this endpoint's, with `list` as the item.
export default router.query({
  path: z.object({ item: z.string() }),
  handler: ({ path }) => 'item ' + path.item,
});
