import { Headers } from '@nestjs/common';
import { decorated, router } from 'nestjs-endpoints';
import { z } from 'zod';
import { middleware, ran } from '../shared/ran';
import sharedRouter from '../shared/router';
import { Tenants } from '../shared/tenants';
import { ListingGuard, ListingInterceptor } from './checks';

// Lists the shared router under its own base path, with no endpoint of its own: it gives the
// shared router's endpoints a provider, a request value and a path parameter, and runs its
// middleware, guard and interceptor for them.
export default router({
  baseRoute: 'clinics/:clinicId',
  namespace: 'clinics',
  providers: [Tenants],
  context: {
    path: z.object({ clinicId: z.coerce.number() }),
    inject: { tenants: Tenants },
    injectOnRequest: { tenant: decorated<string>(Headers('x-tenant')) },
  },
  middleware: [middleware('listing'), { exclude: ['common/items/:itemId/rename'] }],
  guards: [ListingGuard],
  interceptors: [
    async ({ context, next }) => {
      ran.push(`listing around ${context.path.clinicId}`);
      await next();
    },
    ListingInterceptor,
  ],
  externalRouters: [sharedRouter.register({ baseRoute: 'common' })],
});
