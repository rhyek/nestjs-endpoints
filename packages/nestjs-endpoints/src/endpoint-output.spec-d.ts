// What the compiler gives an endpoint's `output`: one schema, the body of its 200 response, which a
// union makes several kinds of result. These assert types, not that a line fails to compile: Vitest
// runs the type checker on this file, and fails the test whose assertion fails.
import { z } from 'zod';
import root from '../test/fixtures/routing/unit/router';
import type { SchemaOption } from './schema-options';

const result = z.discriminatedUnion('result', [
  z.object({ result: z.literal('cancelled'), id: z.number() }),
  z.object({ result: z.literal('paid'), total: z.number() }),
]);

// What a service would return. A handler written as a literal is checked against what an app
// compiles, the package's declarations, in test-app-express's type tests.
declare const outcome: z.input<typeof result>;

const cancel = root.mutation({
  route: '/orders/cancel',
  output: result,
  handler: () => outcome,
});

type Handler = InstanceType<typeof cancel>['handler'];

describe('an endpoint whose output is a union', () => {
  test('has a handler that returns one of its variants', () => {
    expectTypeOf<ReturnType<Handler>>().toEqualTypeOf<
      | { result: 'cancelled'; id: number }
      | { result: 'paid'; total: number }
      | Promise<{ result: 'cancelled'; id: number } | { result: 'paid'; total: number }>
    >();
  });

  test('resolves invoke() to the union, which narrows on its discriminant', async () => {
    const answer = await new cancel().invoke();
    if (answer.result === 'cancelled') {
      expectTypeOf(answer).toEqualTypeOf<{ result: 'cancelled'; id: number }>();
    } else {
      expectTypeOf(answer).toEqualTypeOf<{ result: 'paid'; total: number }>();
    }
  });

  test('gives its handler no response() to pick a status with', () => {
    expectTypeOf<Parameters<Handler>[0]>().not.toHaveProperty('response');
    expectTypeOf<Parameters<Handler>[0]>().toHaveProperty('schemas');
  });
});

describe("an endpoint's output option", () => {
  test('is one schema, not an object of them by status', () => {
    expectTypeOf<z.ZodString>().toExtend<SchemaOption>();
    expectTypeOf<{ 200: z.ZodString; 404: z.ZodString }>().not.toExtend<SchemaOption>();
  });
});
