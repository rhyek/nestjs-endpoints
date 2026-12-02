import { z } from 'zod';
import router from '../router';
import { UserService } from './user.service';

export default router.query({
  input: z.object({
    id: z.coerce.number(),
  }),
  output: z
    .object({
      id: z.number(),
      name: z.string(),
      email: z.string(),
    })
    .nullable(),
  inject: {
    userService: UserService,
  },
  handler: ({ input, userService }) => userService.find(input.id),
});
