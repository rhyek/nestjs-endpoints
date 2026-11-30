import { expectTypeOf } from 'vitest';
import router, { type AppUser, type Db } from './router';

// Given what its router expects, typed as `expects` types it.
export default router.query({
  route: 'rows',
  handler: ({ db, user }) => {
    expectTypeOf(db).toEqualTypeOf<Db>();
    expectTypeOf(user).toEqualTypeOf<AppUser>();
    return db.query('select 1');
  },
});
