import { z } from 'zod';
import router from './router';

export default router.query({
  output: z.object({
    tagline: z.string(),
  }),
  handler: () => ({ tagline: 'Welcome to the shop!' }),
});
