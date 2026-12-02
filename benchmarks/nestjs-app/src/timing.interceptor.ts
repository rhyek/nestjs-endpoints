import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type Observable, tap } from 'rxjs';
import { noteTiming } from './shared';

// The NestJS docs' own example of an interceptor that does something before and after a handler,
// its `LoggingInterceptor`, with the two `console.log()` calls replaced: the first has nothing to
// note, and the second notes the time where it would print it.
@Injectable()
export class TimingInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const now = Date.now();
    return next.handle().pipe(tap(() => noteTiming(Date.now() - now)));
  }
}
