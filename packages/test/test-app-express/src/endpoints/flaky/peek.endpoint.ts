import { z } from 'zod';
import router from '../router';
import { attempt } from './attempts';

// A `GET` read that answers `503` the first `failures` times a `key` asks.
export default router.query({
  method: 'get',
  query: z.object({ key: z.string(), failures: z.coerce.number().int() }),
  output: z.object({ attempts: z.number() }),
  handler: ({ query }) => attempt(query.key, query.failures),
});
