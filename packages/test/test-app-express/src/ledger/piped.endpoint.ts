import { type PipeTransform, UsePipes } from '@nestjs/common';
import router from './router';

/** Marks a string it is given: a pipe registered on the handler. */
const marking: PipeTransform = {
  transform: (value: unknown) => (typeof value === 'string' ? `handler(${value})` : value),
};

// A pipe of its own handler: what its router's async interceptor is given has not passed it.
export default router.mutation({
  decorators: [UsePipes(marking)],
  handler: ({ tenant }) => ({ tenant: tenant ?? null }),
});
