import { recording } from '../../../order';
import clients from '../router';

// The deepest router of the tree, with no router under it: the routers above it apply their
// guards, interceptors and middleware to it, and start before it.
export default clients.subrouter({ ...recording('archive') });
