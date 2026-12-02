import { type CallHandler, Injectable, type NestInterceptor } from '@nestjs/common';
import { tap } from 'rxjs';
import ledger from '../router';
import { flow } from '../seen';

/** A NestJS interceptor, between two async ones. */
@Injectable()
class Middle implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler) {
    flow.push('class before');
    return next.handle().pipe(tap(() => flow.push('class after')));
  }
}

// Both kinds in one list: they run in the order it lists them, and back in reverse.
export default ledger.subrouter({
  interceptors: [
    async ({ next }) => {
      flow.push('first before');
      await next();
      flow.push('first after');
    },
    Middle,
    async ({ next }) => {
      flow.push('last before');
      await next();
      flow.push('last after');
    },
  ],
});
