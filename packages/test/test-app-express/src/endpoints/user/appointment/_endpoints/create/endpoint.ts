import assert from 'node:assert';
import { Inject, Req, UseGuards } from '@nestjs/common';
import { decorated } from 'nestjs-endpoints';
import { z } from 'zod';
import { AuthGuard } from '../../../../../auth.guard';
import { CurrentUser } from '../../../../../decorators/current-user.decorator';
import router from '../../../../router';
import { UserService } from '../../../user.service';
import {
  AppointmentRepositoryToken,
  IAppointmentRepository,
} from '../../appointment-repository.interface';

export const appointmentInput = z.object({
  userId: z.number(),
  date: z.coerce.date(),
});

export const appointmentCreated = z.object({
  id: z.number(),
  date: z
    .date()
    .transform((date) => date.toISOString())
    .meta({
      type: 'string',
      format: 'date-time',
    }),
  address: z.string(),
});

// What a request to book can come to: the appointment, or why there is none. Each is a 200,
// told apart by `result`.
export const appointmentResult = z
  .discriminatedUnion('result', [
    z.object({ result: z.literal('created'), appointment: appointmentCreated }),
    z.object({ result: z.literal('user-not-found') }),
    z.object({ result: z.literal('conflict'), message: z.string() }),
  ])
  .meta({ description: 'The appointment, or why there is none' });

export default router.mutation({
  summary: 'Create an appointment',
  input: appointmentInput,
  output: appointmentResult,
  decorators: [UseGuards(AuthGuard)],
  inject: {
    userService: UserService,
    appointmentsRepository: decorated<IAppointmentRepository>(Inject(AppointmentRepositoryToken)),
  },
  injectOnRequest: {
    currentUser: decorated<{ name: string; isSuperAdmin: boolean }>(CurrentUser()),
    req: decorated<{ ip: string | undefined }>(Req()),
  },
  handler: async ({ input, userService, appointmentsRepository, currentUser, req }) => {
    assert(typeof req.ip === 'string');
    assert(currentUser.isSuperAdmin);
    const user = userService.find(input.userId);
    if (!user) {
      return { result: 'user-not-found' };
    }
    if (appointmentsRepository.hasConflict(input.date)) {
      return { result: 'conflict', message: 'Appointment has conflict' };
    }
    return {
      result: 'created',
      appointment: await appointmentsRepository.create(input.userId, input.date, req.ip),
    };
  },
});
