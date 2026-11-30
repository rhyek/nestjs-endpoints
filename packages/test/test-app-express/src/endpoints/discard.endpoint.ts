import { HttpCode } from '@nestjs/common';
import { z } from 'zod';
import router from './router';

// An endpoint that answers 204, which has no body.
export default router.mutation({
  input: z.object({ id: z.number() }),
  decorators: [HttpCode(204)],
  handler: () => undefined,
});
