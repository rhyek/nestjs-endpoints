import { Headers } from '@nestjs/common';
import { decorated, router } from 'nestjs-endpoints';
import { throwFor } from './thrown';

// A router whose async interceptor throws what the `x-throw` header names, before `next()`
// or after it, as `x-throw-in` says: `middleware-before` or `middleware-after`.
export default router({
  baseRoute: 'thrown',
  context: {
    injectOnRequest: {
      throws: decorated<string | undefined>(Headers('x-throw')),
      throwsIn: decorated<string | undefined>(Headers('x-throw-in')),
    },
  },
  interceptors: [
    async ({ context, next }) => {
      if (context.throwsIn === 'middleware-before') {
        throwFor(context.throws);
      }
      await next();
      if (context.throwsIn === 'middleware-after') {
        throwFor(context.throws);
      }
    },
  ],
});
