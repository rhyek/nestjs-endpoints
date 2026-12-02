import { flow } from '../seen';
import router from './router';

export default router.mutation({
  handler: () => {
    flow.push('handler');
    return { mixed: true };
  },
});
