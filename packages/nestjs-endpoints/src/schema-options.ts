// The schemas an endpoint declares.
import { z, type ZodType } from 'zod';
import type { ObjectSchemaLike } from './object-parameters';

export type Schema = ZodType<any>;

export type SchemaOption = Schema | undefined;

/** A `path` or `query` schema: an object, bare or behind a transform or preprocess. */
export type ObjectSchemaUnion = ObjectSchemaLike | undefined;

/**
 * The output schema, with the description its `.meta()` gives the response; none without
 * `output`.
 */
export function outputOf(
  output: unknown,
  fail: (message: string) => Error,
): { schema: Schema; description: string | undefined } | undefined {
  if (output === undefined) {
    return undefined;
  }
  // Zod tells its schemas by what each is, not by its class, so one of another copy of zod is
  // one too.
  if (!(output instanceof z.core.$ZodType)) {
    throw fail(
      '`output` must be a Zod schema. For several kinds of result, make it a union, such as a ' +
        '`z.discriminatedUnion()`.',
    );
  }
  const schema = output as Schema;
  return { schema, description: schema.description };
}
