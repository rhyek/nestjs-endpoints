import { type CallHandler, Injectable, type NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';
import ledger from '../router';
import { flow } from '../seen';

/** A NestJS interceptor that wraps what passes it on the way back. */
@Injectable()
class Wrap implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler) {
    return next.handle().pipe(map((value: unknown) => ({ class: value })));
  }
}

// An async interceptor outside a class that maps, and one inside it that replaces the answer:
// each is given, and gives, what the other made.
export default ledger.subrouter({
  interceptors: [
    async ({ next }) => {
      flow.push(`outer got ${JSON.stringify(await next())}`);
    },
    Wrap,
    async ({ next }) => {
      flow.push(`inner got ${JSON.stringify(await next())}`);
      return { inner: true };
    },
  ],
});
