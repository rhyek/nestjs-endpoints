import { z } from 'zod';
import router from './router';
import { given } from './seen';

// A path that is no plain object: its async interceptor is given it as the handler is.
export default router.mutation({
  route: 'coded/:code',
  path: z.object({ code: z.string() }).transform(({ code }) => ({ upper: code.toUpperCase() })),
  interceptors: [
    async ({ context, next }) => {
      given.push({ router: 'coded', path: context.path });
      await next();
    },
  ],
  handler: ({ path }) => path,
});
