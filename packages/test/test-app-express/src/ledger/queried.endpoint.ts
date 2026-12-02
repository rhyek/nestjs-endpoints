import { z } from 'zod';
import router from './router';

// A query and a header, which its schemas validate after its router's async interceptors begin.
export default router.mutation({
  query: z.object({ n: z.coerce.number() }),
  headers: z.object({ 'x-n': z.coerce.number() }),
  handler: ({ query, headers }) => ({ n: query.n, header: headers['x-n'] }),
});
