import { ParseIntPipe, Query } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { noteTiming } from '../../shared';
import router from '../router';

// Code before and after a handler, as an async interceptor, with a value of the request a pipe
// makes a number of: once for the function, and once for the handler.
export default router.subrouter({
  context: {
    injectOnRequest: { page: decorated<number>(Query('page', new ParseIntPipe())) },
  },
  interceptors: [
    async ({ next }) => {
      const now = Date.now();
      await next();
      noteTiming(Date.now() - now);
    },
  ],
});
