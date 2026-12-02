import { router } from '../../../../../src/endpoint-router';
import { probe } from '../../../../probe';
import { Access } from '../access';
import { Clock } from '../clock';

// What its own `inject` gives its hooks, beside what its `context` gives its endpoints.
export default router({
  providers: [Clock, Access],
  inject: { clock: Clock },
  context: { inject: { access: Access } },
  lifecycle: {
    onModuleInit() {
      expectTypeOf(this.clock).toEqualTypeOf<Clock>();
      // Its endpoints', not the router's.
      expectTypeOf(this).not.toHaveProperty('access');
      probe.values.set('hooks', [this.clock instanceof Clock, 'access' in this]);
    },
  },
});
