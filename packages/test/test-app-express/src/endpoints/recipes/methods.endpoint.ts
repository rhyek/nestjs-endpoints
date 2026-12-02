import { z } from 'zod';
import router from './router';

// OPTIONS /recipes/methods
export default router.query({
  method: 'options',
  output: z.object({ methods: z.array(z.string()) }),
  handler: () => ({ methods: ['HEAD', 'OPTIONS', 'POST'] }),
});
