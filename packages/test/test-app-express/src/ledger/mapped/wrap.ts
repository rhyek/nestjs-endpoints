import { type CallHandler, Injectable, type NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';

/** An interceptor that wraps what passes it on the way back, under `key`. */
export function wrapping(key: string) {
  @Injectable()
  class Wrap implements NestInterceptor {
    intercept(_context: unknown, next: CallHandler) {
      return next.handle().pipe(map((result: unknown) => ({ [key]: result })));
    }
  }
  return Wrap;
}
