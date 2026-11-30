import { probe } from '../../../../../probe';
import parent from '../router';

export default parent.subrouter({
  lifecycle: {
    onModuleInit() {
      // The parent's own.
      expectTypeOf(this).not.toHaveProperty('mine');
      probe.values.set('child', ['own' in this, 'mine' in this]);
    },
  },
});
