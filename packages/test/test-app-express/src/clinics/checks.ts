import {
  type CallHandler,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { map } from 'rxjs';
import { ran } from '../shared/ran';

/** Refuses a request that says so, for a route of either router. */
@Injectable()
export class ListingGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    ran.push('listing guard');
    const { headers } = context.switchToHttp().getRequest<{ headers: Record<string, string> }>();
    return !headers['x-refuse'];
  }
}

/** Tells in each body that it ran. */
@Injectable()
export class ListingInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler) {
    ran.push('listing interceptor');
    return next.handle().pipe(map((body: object) => ({ ...body, through: 'listing' })));
  }
}
