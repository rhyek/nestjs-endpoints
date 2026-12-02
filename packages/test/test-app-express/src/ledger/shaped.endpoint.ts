import { z } from 'zod';
import router from './router';

// Its output strips what it does not declare, and changes what it does: `overwrite()`, a
// transform an output may have.
export default router.mutation({
  output: z.object({ id: z.number(), code: z.string().overwrite((code) => code.toUpperCase()) }),
  handler: () => ({ id: 1, code: 'abc', secret: 'kept out' }),
});
