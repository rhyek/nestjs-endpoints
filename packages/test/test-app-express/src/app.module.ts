import { CallHandler, ExecutionContext, Injectable, Module, NestInterceptor } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { NestjsEndpoints, ZodValidationException } from 'nestjs-endpoints';
import { Observable, catchError, throwError } from 'rxjs';
import { ZodError } from 'zod';
import { AuthModule } from './auth/auth.module';
import blogRouter from './blog/router';
import router from './endpoints/router';
import securedRouter from './secured/router';
import shopRouter from './shop/router';
import { VanillaController } from './vanilla.controller';
import venuesRouter from './venues/router';
import workspaceRouter from './workspace/router';

@Injectable()
export class ZodErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error) => {
        if (error instanceof ZodError) {
          return throwError(() => new ZodValidationException(error));
        }
        return throwError(() => error);
      }),
    );
  }
}

@Module({
  imports: [
    AuthModule,
    NestjsEndpoints.forRoot({ router }),
    shopRouter,
    blogRouter,
    securedRouter,
    workspaceRouter,
    venuesRouter,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: ZodErrorInterceptor,
    },
  ],
  controllers: [VanillaController],
})
export class AppModule {}
