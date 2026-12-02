import { z } from 'zod';
import router from './router';

// A query whose only header is optional.
export default router.query({
  headers: z.object({ 'x-locale': z.string().optional() }),
  output: z.object({ locale: z.string().nullable() }),
  handler: ({ headers }) => ({ locale: headers['x-locale'] ?? null }),
});
