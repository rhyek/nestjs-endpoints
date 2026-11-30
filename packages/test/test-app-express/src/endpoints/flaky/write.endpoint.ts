import { z } from 'zod';
import router from '../router';
import { attempt } from './attempts';

// A write that answers `503` the first `failures` times a `key` asks.
export default router.mutation({
  input: z.object({ key: z.string(), failures: z.number().int() }),
  output: z.object({ attempts: z.number() }),
  handler: ({ input }) => attempt(input.key, input.failures),
});
