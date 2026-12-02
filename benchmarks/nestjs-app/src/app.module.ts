import { Module } from '@nestjs/common';
import { HealthController, UsersController } from './app.controller';
import { TimedClassController, TimedController, TimedPipedController } from './timed.controller';

@Module({
  controllers: [
    HealthController,
    UsersController,
    TimedClassController,
    TimedController,
    TimedPipedController,
  ],
})
export class AppModule {}
