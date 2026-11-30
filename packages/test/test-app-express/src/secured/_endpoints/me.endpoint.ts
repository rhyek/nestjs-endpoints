import { z } from 'zod';
import router from '../router';

export default router.query({
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
