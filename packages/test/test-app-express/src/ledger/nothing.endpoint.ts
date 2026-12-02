import { z } from 'zod';
import router from './router';

// Answers `null`, which its output allows.
export default router.mutation({
  output: z.object({ said: z.string() }).nullable(),
  handler: () => null,
});
