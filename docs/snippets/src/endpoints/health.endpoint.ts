import { z } from 'zod';
import router from './router.js';

export default router.query({
  method: 'get',
  output: z.object({ ok: z.boolean() }),
  handler: () => ({ ok: true }),
});
