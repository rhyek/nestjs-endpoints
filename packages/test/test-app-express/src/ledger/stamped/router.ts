import {
  type CallHandler,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import ledger from '../router';
import { given } from '../seen';

/** Sets a stamp on the request, as an interceptor that provides something for the handler. */
@Injectable()
class Stamping implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    context.switchToHttp().getRequest<{ stamp?: string }>().stamp = 'stamped';
    return next.handle();
  }
}

/** The stamp of the request, if it has one yet. */
const Stamp = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ stamp?: string }>().stamp,
);

// Gives its endpoints a request value an interceptor of its own provides: its context
// middleware runs before that interceptor, and its handler after it.
export default ledger.subrouter({
  context: { injectOnRequest: { stamp: decorated<string | undefined>(Stamp()) } },
  // One listed before the interceptor that provides the value, and one after it: each is
  // given the value as it is where it runs.
  interceptors: [
    async ({ context, next }) => {
      given.push({ router: 'stamped', before: true, stamp: context.stamp });
      await next();
    },
    Stamping,
    async ({ context, next }) => {
      given.push({ router: 'stamped', before: false, stamp: context.stamp });
      await next();
    },
  ],
});
