import { createApiClient, type UserAppointmentCreateOutput } from '../generated/axios-client';
import { AppModule } from '../src/app.module';
import { appWith } from './app-with';

// An endpoint whose output is a discriminated union: each kind of result is a 200, which the
// generated client resolves with, and which a caller tells apart by its discriminant.
describe('a result union, through the generated client', () => {
  type Created = Extract<UserAppointmentCreateOutput, { result: 'created' }>;
  type Conflict = Extract<UserAppointmentCreateOutput, { result: 'conflict' }>;
  type NotFound = Extract<UserAppointmentCreateOutput, { result: 'user-not-found' }>;

  test('the client types the output as the union', () => {
    expectTypeOf<UserAppointmentCreateOutput['result']>().toEqualTypeOf<
      'created' | 'user-not-found' | 'conflict'
    >();
    expectTypeOf<Created>().toEqualTypeOf<{
      result: 'created';
      appointment: { id: number; date: string; address: string };
    }>();
    expectTypeOf<Conflict>().toEqualTypeOf<{ result: 'conflict'; message: string }>();
    expectTypeOf<NotFound>().toEqualTypeOf<{ result: 'user-not-found' }>();
  });

  test.concurrent('each result resolves the call, and narrows on its discriminant', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      client.axios.defaults.headers.common.Authorization = 'secret';
      const date = new Date(2025, 3, 7).toISOString();

      /** What a caller does with a result: one branch per kind, each with its own keys. */
      const describe = (data: UserAppointmentCreateOutput): string => {
        switch (data.result) {
          case 'created':
            expectTypeOf(data).toEqualTypeOf<Created>();
            return `booked #${data.appointment.id}`;
          case 'conflict':
            expectTypeOf(data).toEqualTypeOf<Conflict>();
            return data.message;
          case 'user-not-found':
            expectTypeOf(data).toEqualTypeOf<NotFound>();
            return 'no such user';
          default:
            // Every kind is handled: a new one fails the type check here.
            expectTypeOf(data).toBeNever();
            return data satisfies never;
        }
      };

      const missing = await client.userAppointmentCreate({ body: { userId: 1, date } });
      expect([missing.status, describe(missing.data)]).toEqual([200, 'no such user']);

      await client.userCreate({ body: { name: 'Jake', email: 'jake@example.com' } });
      const created = await client.userAppointmentCreate({ body: { userId: 1, date } });
      expect(created.status).toBe(200);
      expect(created.data).toEqual({
        result: 'created',
        appointment: { id: 1, date, address: expect.any(String) },
      });
      expect(describe(created.data)).toBe('booked #1');

      const conflict = await client.userAppointmentCreate({ body: { userId: 1, date } }).unwrap();
      expect(describe(conflict)).toBe('Appointment has conflict');
    } finally {
      await app.close();
    }
  });

  test.concurrent('a request that fails its schema is still an error, not a result', async () => {
    const { app } = await appWith([AppModule]);
    try {
      const client = createApiClient({ baseURL: await app.getUrl() });
      client.axios.defaults.headers.common.Authorization = 'secret';
      await expect(
        client.userAppointmentCreate({ body: { userId: 1, date: 'not a date' } }),
      ).rejects.toMatchObject({ name: 'ResponseError', status: 400 });
    } finally {
      await app.close();
    }
  });
});
