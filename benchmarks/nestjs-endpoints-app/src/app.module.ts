import { Module } from '@nestjs/common';
import { NestjsEndpoints } from 'nestjs-endpoints';
import router from './endpoints/router';

@Module({
  imports: [NestjsEndpoints.forRoot({ router })],
})
export class AppModule {}
