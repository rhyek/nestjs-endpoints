import ledger from '../router';
import { Hollow } from './hollow';

// An interceptor of its own that ends with no value, under the ledger router's context
// middleware.
export default ledger.subrouter({ interceptors: [Hollow] });
