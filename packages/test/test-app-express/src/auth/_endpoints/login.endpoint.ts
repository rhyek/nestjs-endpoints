import { z } from 'zod';
import router from '../router';

export default router.mutation({
  input: z.object({
    email: z.string().email(),
    password: z.string(),
  }),
  output: z.object({
    token: z.string(),
  }),
  handler: () => {
    return {
      token: '123',
    };
  },
});
