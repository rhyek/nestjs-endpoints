// What the compiler lets an endpoint's options be. These assert types, not that a line fails to
// compile: Vitest runs the type checker on this file, and fails the test whose assertion fails.
// The specs beside them check what an endpoint does at startup with an option the compiler would
// refuse, given it from JavaScript or through a cast.
import { z } from 'zod';
import root from '../test/fixtures/routing/unit/router';

const schema = z.object({ a: z.string() });

type Options = Parameters<typeof root.query>[0];
/** The options of an endpoint of `method` whose `input` and `output` are `schema`. */
type OptionsFor<Method extends NonNullable<Options['method']>> = Parameters<
  typeof root.query<
    undefined,
    undefined,
    Method,
    typeof schema,
    undefined,
    undefined,
    undefined,
    typeof schema
  >
>[0];
const union = z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]);

describe("an endpoint's method", () => {
  test('is one of the seven, in lowercase', () => {
    expectTypeOf<NonNullable<Options['method']>>().toEqualTypeOf<
      'get' | 'head' | 'post' | 'put' | 'patch' | 'delete' | 'options'
    >();
    expectTypeOf<'GET'>().not.toExtend<Options['method']>();
    expectTypeOf<'trace'>().not.toExtend<Options['method']>();
  });
});

describe("an endpoint's input and output, by method", () => {
  test('a POST takes both', () => {
    expectTypeOf<OptionsFor<'post'>['input']>().toEqualTypeOf<typeof schema | undefined>();
    expectTypeOf<OptionsFor<'post'>['output']>().toEqualTypeOf<typeof schema | undefined>();
  });

  test('a GET takes no input: its request has no body', () => {
    expectTypeOf<OptionsFor<'get'>['input']>().toEqualTypeOf<undefined>();
    expectTypeOf<OptionsFor<'get'>['output']>().toEqualTypeOf<typeof schema | undefined>();
  });

  test('a HEAD takes neither: its request and its response have no body', () => {
    expectTypeOf<OptionsFor<'head'>['input']>().toEqualTypeOf<undefined>();
    expectTypeOf<OptionsFor<'head'>['output']>().toEqualTypeOf<undefined>();
  });

  test('a method that may be a GET or a HEAD takes what that one does', () => {
    expectTypeOf<OptionsFor<'get' | 'post'>['input']>().toEqualTypeOf<undefined>();
    expectTypeOf<OptionsFor<'head' | 'post'>['input']>().toEqualTypeOf<undefined>();
    expectTypeOf<OptionsFor<'head' | 'post'>['output']>().toEqualTypeOf<undefined>();
  });
});

describe("an endpoint's path and query", () => {
  test('are object schemas', () => {
    expectTypeOf<typeof schema>().toExtend<Options['query']>();
    expectTypeOf<typeof schema>().toExtend<Options['path']>();
  });

  test('are not a union of objects', () => {
    expectTypeOf<typeof union>().not.toExtend<Options['query']>();
    expectTypeOf<typeof union>().not.toExtend<Options['path']>();
  });
});

describe("an endpoint's options", () => {
  test('are only those it has', () => {
    expectTypeOf<Options>().not.toHaveProperty('unknownOption');
    expectTypeOf<Options>().toHaveProperty('handler');
  });

  test('inject on request under one name, injectOnRequest', () => {
    expectTypeOf<Options>().toHaveProperty('injectOnRequest');
    expectTypeOf<Options>().not.toHaveProperty('injectMethod');
    expectTypeOf<Options>().not.toHaveProperty('injectAtRequest');
  });

  test('take only the lifecycle hooks NestJS calls', () => {
    type Hooks = NonNullable<Options['lifecycle']>;
    expectTypeOf<keyof Hooks>().toEqualTypeOf<
      | 'onModuleInit'
      | 'onApplicationBootstrap'
      | 'onModuleDestroy'
      | 'beforeApplicationShutdown'
      | 'onApplicationShutdown'
    >();
  });
});
