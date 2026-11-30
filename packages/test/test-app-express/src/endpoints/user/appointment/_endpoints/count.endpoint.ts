import { Inject } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import router from '../../../router';
import {
  AppointmentRepositoryToken,
  IAppointmentRepository,
} from '../appointment-repository.interface';

export default router.query({
  input: z.object({
    userId: z.coerce.number(),
  }),
  output: z.number(),
  inject: {
    appointmentsRepository: decorated<IAppointmentRepository>(Inject(AppointmentRepositoryToken)),
  },
  handler: ({ input, appointmentsRepository }) => appointmentsRepository.count(input.userId),
});
