import { z } from 'zod';
import router from '../router';

// Declares a path parameter that no folder or file of its URL names.
export default router.query({
  path: z.object({ clinicId: z.string() }),
  handler: () => null,
});
