import { Type } from '@nestjs/common';
import { router } from 'nestjs-endpoints';
import { AuthModule } from '../auth/auth.module';
import { HelloService } from './hello.service';
import {
  AppointmentRepositoryToken,
  IAppointmentRepository,
} from './user/appointment/appointment-repository.interface';
import { AppointmentRepository } from './user/appointment/appointment.repository';
import { UserRepository } from './user/user.repository';
import { UserRepositoryToken } from './user/user.repository.token';
import { IUserRepository, UserService } from './user/user.service';

// The app's root router: every endpoint file in this folder and below, at `/`.
export default router({
  imports: [AuthModule],
  providers: [
    UserService,
    {
      provide: UserRepositoryToken,
      useClass: UserRepository as Type<IUserRepository>,
    },
    {
      provide: AppointmentRepositoryToken,
      useClass: AppointmentRepository as Type<IAppointmentRepository>,
    },
    HelloService,
  ],
});
