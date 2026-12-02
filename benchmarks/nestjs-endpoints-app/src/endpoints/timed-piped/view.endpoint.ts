import { pageBody } from '../../shared';
import router from './router';

// GET /timed-piped/view?page=3
export default router.query({ method: 'get', handler: ({ page }) => pageBody(page) });
