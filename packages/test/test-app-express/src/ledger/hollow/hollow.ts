import { Injectable, type NestInterceptor } from '@nestjs/common';
import { EMPTY } from 'rxjs';

/** Ends with no value, and never calls the handler. */
@Injectable()
export class Hollow implements NestInterceptor {
  intercept() {
    return EMPTY;
  }
}
