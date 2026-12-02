import { z } from 'zod';
import { outputOf } from './schema-options';

const fail = (message: string) => new Error(message);

describe("an endpoint's output schema", () => {
  test('is none without `output`', () => {
    expect(outputOf(undefined, fail)).toBeUndefined();
  });

  test('is the schema, with its description', () => {
    const schema = z.object({ id: z.string() }).meta({ description: 'The recipe' });
    expect(outputOf(schema, fail)).toEqual({ schema, description: 'The recipe' });
  });

  test("is a schema of another copy of zod, which no class of this one's made", () => {
    // As zod tells its schemas: by what each is, not by the class that made it.
    class OtherCopy {
      readonly _zod = { traits: new Set(['$ZodType']) };
      readonly description = 'Elsewhere';
    }
    expect(outputOf(new OtherCopy(), fail)?.description).toBe('Elsewhere');
  });

  test('fails for an object of schemas, pointing at a union', () => {
    expect(() => outputOf({ 200: z.string(), 404: z.string() }, fail)).toThrow(
      '`output` must be a Zod schema. For several kinds of result, make it a union, such as a ' +
        '`z.discriminatedUnion()`.',
    );
  });
});
