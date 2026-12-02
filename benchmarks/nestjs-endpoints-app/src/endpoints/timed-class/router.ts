import { TimingInterceptor } from '../../timing.interceptor';
import router from '../router';

// Code before and after a handler, as plain NestJS has it: the same interceptor class the other
// app has on its controller, on this folder's router.
export default router.subrouter({ interceptors: [TimingInterceptor] });
