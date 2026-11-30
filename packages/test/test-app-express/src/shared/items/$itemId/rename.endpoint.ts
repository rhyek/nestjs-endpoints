import { z } from 'zod';
import router from '../../router';

export default router.mutation({
  path: z.object({ itemId: z.coerce.number() }),
  input: z.object({ name: z.string().min(1) }),
  output: z.discriminatedUnion('result', [
    z.object({ result: z.literal('renamed'), name: z.string() }).loose(),
    z.object({ result: z.literal('taken') }),
  ]),
  handler: ({ input }) =>
    input.name === 'taken' ? { result: 'taken' } : { result: 'renamed', name: input.name },
});
