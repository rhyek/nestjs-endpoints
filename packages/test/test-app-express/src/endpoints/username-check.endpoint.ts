import { z } from 'zod';
import router from './router';

// A read whose result is one of two kinds, told apart by `result`, from its input alone.
export const usernameCheckResult = z.discriminatedUnion('result', [
  z.object({ result: z.literal('available') }),
  z.object({ result: z.literal('taken'), suggestion: z.string() }),
]);

export default router.query({
  input: z.object({ name: z.string() }),
  output: usernameCheckResult,
  handler: ({ input }) =>
    input.name === 'admin'
      ? { result: 'taken', suggestion: `${input.name}-${input.name.length}` }
      : { result: 'available' },
});
