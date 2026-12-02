import { type CallHandler, HttpCode, Injectable, type NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';
import router from './router';

/** Maps what passes it, as an interceptor that wraps every answer in `data`. */
@Injectable()
class Wrap implements NestInterceptor {
  intercept(_context: unknown, next: CallHandler) {
    return next.handle().pipe(map((data: unknown) => ({ data })));
  }
}

// Answers 204, with an interceptor of its own that maps the nothing it answers.
export default router.mutation({
  decorators: [HttpCode(204)],
  interceptors: [Wrap],
  handler: () => undefined,
});
