import { Controller, Get, Headers, Ip, ParseIntPipe, Query, UseInterceptors } from '@nestjs/common';
import { pageBody, timedBody } from './shared';
import { TimingInterceptor } from './timing.interceptor';

// Code before and after a handler, as plain NestJS has it: an interceptor class on the controller.
// Each controller here is one scenario, beside the router of the same name in the other app.

// The interceptor alone.
@Controller('timed-class')
@UseInterceptors(TimingInterceptor)
export class TimedClassController {
  @Get('view')
  view() {
    return timedBody;
  }
}

// With two values of the request that no pipe is applied to.
@Controller('timed')
@UseInterceptors(TimingInterceptor)
export class TimedController {
  @Get('view')
  view(@Headers('user-agent') _agent: string | undefined, @Ip() _ip: string) {
    return timedBody;
  }
}

// With a value of the request a pipe makes a number of.
@Controller('timed-piped')
@UseInterceptors(TimingInterceptor)
export class TimedPipedController {
  @Get('view')
  view(@Query('page', new ParseIntPipe()) page: number) {
    return pageBody(page);
  }
}
