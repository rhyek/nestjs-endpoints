import { router } from '../../../../../src/endpoint-router';

// Nothing provides it: the parent's own endpoints would need it, the child's do not.
class NotProvided {}

export default router({
  context: {
    inject: { tenant: NotProvided },
  },
});
