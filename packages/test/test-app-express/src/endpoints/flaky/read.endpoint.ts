import { z } from 'zod';
import router from '../router';
import { attempt } from './attempts';

// A read that answers `503` the first `failures` times a `key` asks: a `POST`, as an endpoint is
// unless it says otherwise.
export default router.query({
  input: z.object({ key: z.string(), failures: z.number().int() }),
  output: z.object({ attempts: z.number() }),
  handler: ({ input }) => attempt(input.key, input.failures),
});
