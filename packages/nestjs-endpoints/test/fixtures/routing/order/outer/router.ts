import { hooks, OuterGuard, OuterInterceptor } from '../log';
import root from '../router';

// Found by the root; the routers under it are its subrouters, and theirs.
export default root.subrouter({
  guards: [OuterGuard],
  interceptors: [OuterInterceptor],
  ...hooks('outer'),
});
