import { Module } from '@nestjs/common';
import { NestjsEndpoints } from '../../../src/nestjs-endpoints';
import router from './empty/router';

// A root router whose folder has no endpoint file, which the app warns of.
@Module({
  imports: [
    NestjsEndpoints.forRoot({
      router,
      clients: () => [
        { type: 'axios', outputFile: `${process.env.COMMAND_FIXTURE_OUT}/client.ts` },
      ],
      generateClientsOnStart: false,
    }),
  ],
})
export class AppModule {}
