import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import authRouter from './router';

@Module({
  providers: [AuthService],
  exports: [AuthService],
  imports: [authRouter],
})
export class AuthModule {}
