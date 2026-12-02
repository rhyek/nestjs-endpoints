import { router } from 'nestjs-endpoints';
import part from '../part/router';
import { Store } from '../seen';

// Lists the part router, and gives its endpoints a provider: refused once a subrouter of the
// part router has loaded.
export default router({
  providers: [Store],
  context: { inject: { store: Store } },
  externalRouters: [part],
});
