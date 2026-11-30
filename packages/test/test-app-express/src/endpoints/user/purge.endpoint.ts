import { Inject } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import router from '../router';
import { UserRepository } from './user.repository';
import { UserRepositoryToken } from './user.repository.token';

export default router.mutation({
  inject: {
    userRepository: decorated<UserRepository>(Inject(UserRepositoryToken)),
  },
  handler: ({ userRepository }) => {
    userRepository.purge();
  },
});
