import { hooks, InnerGuard } from '../../log';
import outer from '../router';

// A subrouter of a subrouter.
export default outer.subrouter({ guards: [InnerGuard], ...hooks('inner') });
