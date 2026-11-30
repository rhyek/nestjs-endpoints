import { given, router } from 'nestjs-endpoints';
import { ListedGuard, middleware } from './ran';
import type { Tenants } from './tenants';

// A router as a library of the app's monorepo has one, which the clinics router lists in its
// `externalRouters`: it says what its endpoints are given, and the router that lists it gives
// it. It has a subrouter of its own, `audit`.
export default router({
  baseRoute: 'shared',
  namespace: 'shared',
  description: 'What the apps share',
  middleware: [middleware('listed')],
  guards: [ListedGuard],
  expects: { tenants: given<Tenants>(), tenant: given<string>() },
});
