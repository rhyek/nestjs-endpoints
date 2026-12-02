import { ImATeapotException, Injectable, type NestInterceptor } from '@nestjs/common';
import ledger from '../router';

/** Throws, before the handler. */
@Injectable()
export class Failing implements NestInterceptor {
  intercept(): never {
    throw new ImATeapotException('interceptor');
  }
}

// An interceptor of its own that throws, under the ledger router's async interceptor.
export default ledger.subrouter({ interceptors: [Failing] });
