import { createUser, createUserInput, user } from '../../shared';
import router from '../router';

// POST /users/create
export default router.mutation({
  input: createUserInput,
  output: user,
  handler: ({ input }) => createUser(input),
});
