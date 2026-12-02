import { timedBody } from '../../shared';
import router from './router';

// GET /timed-class/view
export default router.query({ method: 'get', handler: () => timedBody });
