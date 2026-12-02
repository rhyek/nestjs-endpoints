import { HttpCode } from '@nestjs/common';
import router from './router';

// Answers 201, which an async interceptor's answer has too.
export default router.mutation({
  decorators: [HttpCode(201)],
  handler: () => ({ created: true }),
});
