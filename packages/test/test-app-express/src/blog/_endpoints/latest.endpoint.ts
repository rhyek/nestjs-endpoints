import { z } from 'zod';
import router from '../router';

export default router.query({
  output: z.object({ title: z.string() }),
  handler: () => ({ title: 'Hello' }),
});
