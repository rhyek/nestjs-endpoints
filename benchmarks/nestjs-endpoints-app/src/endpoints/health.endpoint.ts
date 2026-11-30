import { healthBody } from '../shared';
import router from './router';

// GET /health: no schemas, the framework's own cost.
export default router.query({
  method: 'get',
  handler: () => healthBody,
});
