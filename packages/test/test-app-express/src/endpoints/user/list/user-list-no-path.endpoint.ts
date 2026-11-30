import { Inject } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import router from '../../router';
import { UserRepository } from '../user.repository';
import { UserRepositoryToken } from '../user.repository.token';

export default router.query({
  output: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      email: z.string(),
    }),
  ),
  inject: {
    userRepository: decorated<UserRepository>(Inject(UserRepositoryToken)),
  },
  handler: ({ userRepository }) => userRepository.findAll(),
});
