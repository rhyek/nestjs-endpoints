import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

// What the thrown router's async interceptor, its endpoint's handler and a plain NestJS
// controller throw, by the `x-throw` header of a request: the same error for each.

/** Each error, by its name in `x-throw`. */
export const thrown = {
  // A built-in exception, with a message and an error code.
  'bad-request': () =>
    new BadRequestException('Password is too weak', { errorCode: 'WEAK_PASSWORD' }),
  // One with nothing given: NestJS's own message.
  'not-found': () => new NotFoundException(),
  // One with a description and a cause.
  forbidden: () =>
    new ForbiddenException('Not yours', { cause: new Error('owner'), description: 'Denied' }),
  // One whose message is a list, as a validation's.
  unprocessable: () => new UnprocessableEntityException(['name is short', 'age is negative']),
  // An `HttpException` with a body of its own, and a status no built-in one has.
  'own-body': () =>
    new HttpException({ reason: 'teapot', tries: [1, 2] }, HttpStatus.I_AM_A_TEAPOT),
  // An `HttpException` with a string body.
  'string-body': () => new HttpException('Plain words', HttpStatus.CONFLICT),
  // No HTTP exception: NestJS answers 500.
  error: () => new Error('something broke'),
} as const;

export type Thrown = keyof typeof thrown;

/** The error `x-throw` names, thrown; nothing for a request without it. */
export function throwFor(header: string | undefined): void {
  if (header !== undefined && header in thrown) {
    throw thrown[header as Thrown]();
  }
}
