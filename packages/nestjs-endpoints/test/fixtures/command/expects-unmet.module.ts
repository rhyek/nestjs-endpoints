import { Module } from '@nestjs/common';
import { NestjsEndpoints } from '../../../src/nestjs-endpoints';
import router from './expects-unmet/app/router';

// The app's root router lists a library's router that expects a name it does not give.
@Module({ imports: [NestjsEndpoints.forRoot({ router, clients: [] })] })
export class AppModule {}
