import { HttpCode } from '@nestjs/common';
import { z } from 'zod';
import router from './router';

// An endpoint that answers another success status, which an `HttpCode` of its decorators sets.
export default router.mutation({
  input: z.object({ amount: z.number() }),
  output: z
    .object({ id: z.number(), amount: z.number() })
    .meta({ description: 'The receipt issued' }),
  decorators: [HttpCode(201)],
  handler: ({ input }) => ({ id: 1, amount: input.amount }),
});
