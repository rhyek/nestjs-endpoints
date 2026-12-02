import { Headers, Ip } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { noteTiming } from '../../shared';
import router from '../router';

// Code before and after a handler, as an async interceptor, with two values of the request that
// no pipe is applied to: the function and the handler are each given them.
export default router.subrouter({
  context: {
    injectOnRequest: {
      agent: decorated<string | undefined>(Headers('user-agent')),
      ip: decorated<string>(Ip()),
    },
  },
  interceptors: [
    async ({ next }) => {
      const now = Date.now();
      await next();
      noteTiming(Date.now() - now);
    },
  ],
});
