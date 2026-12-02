import { z } from 'zod';
import router from './router';
import { handled } from './seen';

// Notes what its handler is given of what its router gives, after a moment that differs by
// request, so that requests sent together end in another order.
export default router.mutation({
  path: z.object({ parityId: z.coerce.number() }),
  input: z.object({ name: z.string() }),
  handler: async ({ path, input, schemas, rawInput, ...given }) => {
    await new Promise((resolve) => setTimeout(resolve, (path.parityId * 7) % 20));
    handled.push(given);
    return { id: path.parityId, name: input.name, shapes: Object.keys(schemas), raw: !!rawInput };
  },
});
