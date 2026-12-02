import { hooks, KidGuard, KidInterceptor } from '../../../log';
import inner from '../router';

// A subrouter three routers down.
export default inner.subrouter({
  guards: [KidGuard],
  interceptors: [KidInterceptor],
  ...hooks('kid'),
});
