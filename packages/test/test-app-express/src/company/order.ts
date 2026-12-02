import {
  CallHandler,
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Module,
  NestInterceptor,
  NestMiddleware,
  type Type,
} from '@nestjs/common';
import type { AsyncInterceptor } from 'nestjs-endpoints';
import { tap } from 'rxjs';

/** What the routers of the company tree, and their endpoints, do, in the order they do it. */
@Injectable()
export class OrderLog {
  readonly entries: string[] = [];
}

/** Imported by the company router, for every router of its tree. */
@Module({ providers: [OrderLog], exports: [OrderLog] })
export class OrderModule {}

/**
 * A guard, an interceptor of each kind, a middleware and the five lifecycle hooks, for the
 * router `name`: each notes in the log what it did. The router injects the log into itself for
 * its hooks, and its context gives it to its async interceptor.
 */
export function recording(name: string) {
  const note = (log: OrderLog, what: string) => log.entries.push(`${name} ${what}`);

  @Injectable()
  class Guard implements CanActivate {
    constructor(@Inject(OrderLog) private readonly log: OrderLog) {}

    canActivate() {
      note(this.log, 'guard');
      return true;
    }
  }

  @Injectable()
  class Interceptor implements NestInterceptor {
    constructor(@Inject(OrderLog) private readonly log: OrderLog) {}

    intercept(_context: ExecutionContext, next: CallHandler) {
      note(this.log, 'interceptor before');
      return next.handle().pipe(tap(() => note(this.log, 'interceptor after')));
    }
  }

  @Injectable()
  class Middleware implements NestMiddleware {
    constructor(@Inject(OrderLog) private readonly log: OrderLog) {}

    // A property, not a method of the class: NestJS takes either.
    use = (_req: unknown, _res: unknown, next: () => void) => {
      note(this.log, 'middleware');
      next();
    };
  }

  // Around the rest of the request: it notes on the way in, and on the way back.
  const around: AsyncInterceptor<{ log: OrderLog }> = async ({ context, next }) => {
    note(context.log, 'around before');
    await next();
    note(context.log, 'around after');
  };

  type This = { log: OrderLog };
  return {
    // For the hooks below, on the router's own `this`.
    inject: { log: OrderLog },
    guards: [Guard],
    // The function first: it runs around the class.
    interceptors: [around, Interceptor],
    middleware: [Middleware],
    lifecycle: {
      onModuleInit(this: This) {
        note(this.log, 'init');
      },
      onApplicationBootstrap(this: This) {
        note(this.log, 'bootstrap');
      },
      onModuleDestroy(this: This) {
        note(this.log, 'destroy');
      },
      beforeApplicationShutdown(this: This) {
        note(this.log, 'before shutdown');
      },
      onApplicationShutdown(this: This) {
        note(this.log, 'shutdown');
      },
    },
  };
}

/**
 * The guard and the interceptor class of `recording(name)`, for an endpoint, whose own
 * `interceptors` take NestJS interceptors only.
 */
export function recordingOfEndpoint(name: string) {
  const { guards, interceptors } = recording(name);
  return { guards, interceptors: [interceptors[1] as Type<NestInterceptor>] };
}
