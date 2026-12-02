import router from './router';
import { throwFor } from './thrown';

// Throws what the `x-throw` header names where `x-throw-in` is `handler`.
export default router.mutation({
  handler: ({ throws, throwsIn }) => {
    if (throwsIn === 'handler') {
      throwFor(throws);
    }
    return { ok: true };
  },
});
