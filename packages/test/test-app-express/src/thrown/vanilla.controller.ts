import { Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { throwFor } from './thrown';

// A plain NestJS controller, for what it answers when it throws.
@Controller('vanilla-thrown')
export class VanillaThrownController {
  @Post()
  @HttpCode(200)
  throw(@Headers('x-throw') throws: string | undefined) {
    throwFor(throws);
    return { ok: true };
  }
}
