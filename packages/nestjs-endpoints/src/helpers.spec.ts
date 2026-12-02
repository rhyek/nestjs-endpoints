import { ApiQuery } from '@nestjs/swagger';
import { vi } from 'vitest';
import z from 'zod';
import { ApiQueries } from './helpers';

vi.mock('@nestjs/swagger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@nestjs/swagger')>()),
  ApiQuery: vi.fn(() => () => {}),
  ApiParam: vi.fn(() => () => {}),
}));

describe('ApiQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** What each `ApiQuery()` call documented: the parameter, and its schema as it is read. */
  const documented = () =>
    vi.mocked(ApiQuery).mock.calls.map(([options]) => {
      const { standardSchema, ...parameter } = options as unknown as {
        standardSchema: { '~standard': { jsonSchema: { input: () => unknown } } };
      };
      return { ...parameter, schema: standardSchema['~standard'].jsonSchema.input() };
    });

  test('should create ApiQuery decorator for each key in schema', () => {
    const schema = z.object({ a: z.string() });
    ApiQueries(schema);

    expect(documented()).toEqual([
      { name: 'a', required: true, schema: { type: 'string', $defs: {} } },
    ]);
  });

  test('should create ApiQuery decorators for an object schema with a preprocess', () => {
    const schema = z.preprocess((arg) => arg, z.object({ a: z.string() }));
    ApiQueries(schema);

    expect(documented()).toEqual([
      { name: 'a', required: true, schema: { type: 'string', $defs: {} } },
    ]);
  });

  test('should create ApiQuery decorators for nested object schema', () => {
    const schema = z.object({
      a: z.string(),
      b: z.object({ c: z.string() }),
    });
    ApiQueries(schema);

    expect(documented()).toEqual([
      { name: 'a', required: true, schema: { type: 'string', $defs: {} } },
      {
        name: 'b',
        required: true,
        style: 'deepObject',
        explode: true,
        schema: {
          type: 'object',
          properties: { c: { type: 'string' } },
          required: ['c'],
          $defs: {},
        },
      },
    ]);
  });
});
