import { BadRequestException, HttpStatus, InternalServerErrorException } from '@nestjs/common';
import { ZodError, type z } from 'zod';

export class ZodValidationException extends BadRequestException {
  constructor(private error: ZodError) {
    super({
      statusCode: HttpStatus.BAD_REQUEST,
      message: 'Validation failed',
      errors: error.issues,
    });
  }

  public getZodError() {
    return this.error;
  }
}

export class ZodSerializationException extends InternalServerErrorException {
  constructor(private error: ZodError) {
    super();
  }

  public getZodError() {
    return this.error;
  }
}

/** A parse's data, or the 400 its issues make. */
export function validated<T>(parsed: z.ZodSafeParseResult<T>): T {
  if (!parsed.success) {
    throw new ZodValidationException(parsed.error);
  }
  return parsed.data;
}
