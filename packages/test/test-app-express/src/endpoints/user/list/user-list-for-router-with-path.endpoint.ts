import { z } from 'zod';
import router from '../../router';

export default router.query({
  route: '/user/list-for-router-with-path',
  output: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      email: z.string(),
    }),
  ),
  handler: () => [],
});
