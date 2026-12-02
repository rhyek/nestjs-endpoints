import { ConflictException } from '@nestjs/common';
import router from './router';
import { flow } from './seen';

// Throws after a moment: an async interceptor that did not wait for it has gone on by then.
export default router.mutation({
  handler: async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    flow.push('handler');
    throw new ConflictException('boom');
  },
});
