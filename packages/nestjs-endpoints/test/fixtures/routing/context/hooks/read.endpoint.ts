import { Access } from '../access';
import router from './router';

export default router.query({
  handler({ access }) {
    // The router's own.
    expectTypeOf(this).not.toHaveProperty('clock');
    return [access instanceof Access, 'clock' in this];
  },
});
