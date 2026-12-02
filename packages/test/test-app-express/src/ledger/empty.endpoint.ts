import { HttpCode } from '@nestjs/common';
import router from './router';

// Answers 204, which has no body.
export default router.mutation({
  decorators: [HttpCode(204)],
  handler: () => undefined,
});
