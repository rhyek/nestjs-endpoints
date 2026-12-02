import ledger from '../router';
import { wrapping } from './wrap';

// An interceptor of its own, under the ledger router's async interceptor: what it maps, the
// ledger router's `next()` resolves to.
export default ledger.subrouter({ interceptors: [wrapping('router')] });
