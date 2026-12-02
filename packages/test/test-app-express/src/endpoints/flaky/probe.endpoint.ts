import { z } from 'zod';
import router from '../router';
import { attempt } from './attempts';

// A `HEAD` read that answers `503` the first `failures` times a `key` asks.
export default router.query({
  method: 'head',
  query: z.object({ key: z.string(), failures: z.coerce.number().int() }),
  handler: ({ query }) => {
    attempt(query.key, query.failures);
  },
});
