// What the compiler gives an endpoint's handler and its invoke(): each request part as its schema
// outputs it, the result as the output schema takes it, and the raw parts invoke() takes as each
// schema reads them. Every schema here reads one type and outputs another, so an assertion tells
// a schema's input from its output. These assert types: Vitest runs the type checker on this file,
// and fails the test whose assertion fails.
import { z } from 'zod';
import root from '../test/fixtures/routing/unit/router';

const path = z.object({ id: z.string().transform(Number) });
const query = z.object({ page: z.string().default('1') });
const headers = z.object({ 'x-tenant': z.string().transform((tenant) => tenant.length) });
const input = z.object({ at: z.string().transform((at) => new Date(at)) });
const output = z.date().transform((date) => date.toISOString());

const every = root.mutation({
  route: ':id/every',
  path,
  query,
  headers,
  input,
  output,
  handler: ({ input }) => input.at,
});
const none = root.mutation({ route: 'none', handler: () => null });

type Argument<E extends abstract new () => { handler: (arg: never) => unknown }> = Parameters<
  InstanceType<E>['handler']
>[0];
type Request<E extends abstract new () => { invoke: (...args: never) => unknown }> = NonNullable<
  Parameters<InstanceType<E>['invoke']>[0]
>;

describe("a handler's argument", () => {
  test('has each request part as its schema outputs it', () => {
    expectTypeOf<Argument<typeof every>['path']>().toEqualTypeOf<{ id: number }>();
    expectTypeOf<Argument<typeof every>['query']>().toEqualTypeOf<{ page: string }>();
    expectTypeOf<Argument<typeof every>['headers']>().toEqualTypeOf<{ 'x-tenant': number }>();
    expectTypeOf<Argument<typeof every>['input']>().toEqualTypeOf<{ at: Date }>();
  });

  test('has the body as it arrived, before its schema, under rawInput', () => {
    expectTypeOf<Argument<typeof every>['rawInput']>().toBeUnknown();
  });

  test('has the schemas the endpoint declares, and only those', () => {
    expectTypeOf<Argument<typeof every>['schemas']['path']>().toEqualTypeOf<typeof path>();
    expectTypeOf<Argument<typeof every>['schemas']['query']>().toEqualTypeOf<typeof query>();
    expectTypeOf<Argument<typeof every>['schemas']['headers']>().toEqualTypeOf<typeof headers>();
    expectTypeOf<Argument<typeof every>['schemas']['input']>().toEqualTypeOf<typeof input>();
    expectTypeOf<Argument<typeof every>['schemas']>().not.toHaveProperty('output');
    expectTypeOf<Argument<typeof none>['schemas']>().not.toHaveProperty('input');
  });

  test('has no request part the endpoint does not declare', () => {
    expectTypeOf<Argument<typeof none>>().not.toHaveProperty('path');
    expectTypeOf<Argument<typeof none>>().not.toHaveProperty('query');
    expectTypeOf<Argument<typeof none>>().not.toHaveProperty('headers');
    expectTypeOf<Argument<typeof none>>().not.toHaveProperty('input');
    expectTypeOf<Argument<typeof none>>().not.toHaveProperty('rawInput');
  });
});

describe("a handler's result", () => {
  test('is what the output schema takes, or a promise of it', () => {
    expectTypeOf<ReturnType<InstanceType<typeof every>['handler']>>().toEqualTypeOf<
      Date | Promise<Date>
    >();
  });

  test('is refused when the output schema does not take it', () => {
    type Handler = Parameters<
      typeof root.mutation<
        undefined,
        undefined,
        'post',
        undefined,
        undefined,
        undefined,
        undefined,
        typeof output
      >
    >[0]['handler'];
    expectTypeOf<() => string>().not.toExtend<Handler>();
    expectTypeOf<() => Promise<string>>().not.toExtend<Handler>();
    expectTypeOf<() => Date>().toExtend<Handler>();
    expectTypeOf<() => Promise<Date>>().toExtend<Handler>();
  });

  test('is nothing for a HEAD endpoint, whose response has no body', () => {
    root.query({ route: 'head/undefined', method: 'head', handler: () => undefined });
    root.query({ route: 'head/nothing', method: 'head', handler: () => {} });
    root.query({ route: 'head/async', method: 'head', handler: async () => {} });
    root.query({
      route: 'head/statement',
      method: 'head',
      handler: ({ schemas }) => {
        expectTypeOf(schemas).not.toBeAny();
      },
    });
    root.query({
      route: 'head/value',
      method: 'head',
      // @ts-expect-error a HEAD handler returns nothing
      handler: () => ({ found: true }),
    });
    root.query({
      route: 'head/null',
      method: 'head',
      // @ts-expect-error not `null` either: there is no body for it to be
      handler: () => null,
    });
    root.query({
      route: 'head/promise',
      method: 'head',
      // @ts-expect-error nor a promise of a value
      handler: () => Promise.resolve(5),
    });
    // Any other method, with no `output`, returns what it likes.
    root.query({ route: 'get/value', method: 'get', handler: () => ({ found: true }) });
    root.mutation({ route: 'post/value', handler: () => 5 });
  });

  test('may be a literal of an enum the output is, from a handler that takes its argument', () => {
    const status = z.enum(['open', 'closed']);
    // Each call compiles only if the handler's literals are kept, not widened to `string`: a
    // ternary, a block and an async handler.
    root.query({
      route: 'status/ternary',
      input,
      output: status,
      handler: ({ input }) => (input.at.getTime() > 0 ? 'open' : 'closed'),
    });
    root.query({
      route: 'status/block',
      input,
      output: status,
      handler: ({ input }) => {
        if (input.at.getTime() > 0) {
          return 'open';
        }
        return 'closed';
      },
    });
    root.query({
      route: 'status/later',
      input,
      output: status,
      handler: async ({ input }) => {
        const at = await Promise.resolve(input.at);
        return at.getTime() > 0 ? 'open' : 'closed';
      },
    });
    // A literal the enum does not have is refused.
    type Handler = Parameters<
      typeof root.query<
        undefined,
        undefined,
        'post',
        typeof input,
        undefined,
        undefined,
        undefined,
        typeof status
      >
    >[0]['handler'];
    expectTypeOf<(arg: Parameters<Handler>[0]) => 'archived'>().not.toExtend<Handler>();
    expectTypeOf<(arg: Parameters<Handler>[0]) => 'open'>().toExtend<Handler>();
  });
});

describe('invoke()', () => {
  test('takes each raw request part as its schema reads it, each one optional', () => {
    expectTypeOf<Request<typeof every>['path']>().toEqualTypeOf<{ id: string } | undefined>();
    expectTypeOf<Request<typeof every>['query']>().toEqualTypeOf<
      { page?: string | undefined } | undefined
    >();
    expectTypeOf<Request<typeof every>['headers']>().toEqualTypeOf<
      { 'x-tenant': string } | undefined
    >();
    expectTypeOf<Request<typeof every>['input']>().toEqualTypeOf<{ at: string } | undefined>();
  });

  test('takes no request part the endpoint does not declare', () => {
    expectTypeOf<Request<typeof none>['path']>().toEqualTypeOf<undefined>();
    expectTypeOf<Request<typeof none>['query']>().toEqualTypeOf<undefined>();
    expectTypeOf<Request<typeof none>['headers']>().toEqualTypeOf<undefined>();
    expectTypeOf<Request<typeof none>['input']>().toEqualTypeOf<undefined>();
  });

  test('resolves to what the output schema outputs', () => {
    expectTypeOf<
      Awaited<ReturnType<InstanceType<typeof every>['invoke']>>
    >().toEqualTypeOf<string>();
  });

  test('resolves to anything for an endpoint that declares no output', () => {
    expectTypeOf<Awaited<ReturnType<InstanceType<typeof none>['invoke']>>>().toBeAny();
  });
});
