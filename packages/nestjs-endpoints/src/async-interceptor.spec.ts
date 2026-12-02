import {
  type CallHandler,
  Injectable,
  type NestInterceptor,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import root from '../test/fixtures/routing/unit/router';
import { type Answer, interceptorsOf, isAsyncInterceptor, runAround } from './async-interceptor';
import { decorated } from './injections';

// eslint-disable-next-line unicorn/consistent-function-scoping -- its name is the case
const Capitalised = async ({ next }: { next: () => Promise<unknown> }) => next();

describe("what a router's `interceptors` tells apart", () => {
  @Injectable()
  class WithMethod implements NestInterceptor {
    intercept(_context: unknown, next: CallHandler) {
      return next.handle();
    }
  }
  class WithField implements NestInterceptor {
    intercept = (_context: unknown, next: CallHandler) => next.handle();
  }
  // A class as an older build writes one: a function whose prototype has `intercept`.
  function Compiled() {}
  Compiled.prototype.intercept = (_context: unknown, next: CallHandler) => next.handle();
  // A class as a compiler for an older target writes one, its `intercept` set in its constructor.
  function CompiledWithField(this: { intercept: unknown }) {
    this.intercept = (_context: unknown, next: CallHandler) => next.handle();
  }
  const instance: NestInterceptor = { intercept: (_context, next) => next.handle() };

  test.each([
    ['a class with an `intercept` method', WithMethod],
    ['a class whose `intercept` is a field', WithField],
    ['a function whose prototype has `intercept`', Compiled],
    ['a capitalised function that sets `intercept` in its constructor', CompiledWithField],
    ['an instance', instance],
  ])('%s is a NestJS interceptor', (_, entry) => {
    expect(isAsyncInterceptor(entry)).toBe(false);
  });

  test.each([
    ['an async arrow function', async ({ next }: { next: () => Promise<unknown> }) => next()],
    ['an arrow function', ({ next }: { next: () => Promise<unknown> }) => next()],
    [
      'a function',
      function named({ next }: { next: () => Promise<unknown> }) {
        return next();
      },
    ],
    ['a function of no parameter', async () => {}],
    ['a capitalised arrow function, which has no prototype', Capitalised],
  ])('%s is an async interceptor', (_, entry) => {
    expect(isAsyncInterceptor(entry)).toBe(true);
  });
});

describe("an endpoint's own `interceptors`", () => {
  test('take an async interceptor beside a NestJS interceptor', () => {
    expect(() =>
      root.query({
        route: 'async-own',
        interceptors: [
          async ({ next }) => next(),
          { intercept: (_context, next) => next.handle() },
        ],
        handler: () => null,
      }),
    ).not.toThrow();
  });
});

describe("runAround(), the run of a router's async interceptors", () => {
  type Fn = Parameters<typeof runAround>[0][number];
  const base = { context: {}, req: 'the request', res: 'the response' };
  const source = 'src/endpoints/router.ts';
  /** The rest of the request: an endpoint that answers `value`, and notes that it ran. */
  const answering =
    (value: unknown, ran: string[] = []) =>
    async (): Promise<Answer> => {
      ran.push('rest');
      return { replaced: false, sent: `sent ${String(value)}`, value };
    };
  const failing =
    (error: Error, ran: string[] = []) =>
    async (): Promise<Answer> => {
      ran.push('rest');
      throw error;
    };

  /** What `run` leaves unhandled, while it runs and a moment after. */
  async function unhandledDuring(run: () => Promise<unknown>) {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    try {
      await run().catch(() => {});
      // Past any timer of the run, then past the turns in which Node reports a rejection.
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (let turn = 0; turn < 3; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      process.off('unhandledRejection', note);
    }
    return unhandled;
  }

  test('with no function, is the rest of the request', async () => {
    await expect(runAround([], base, answering('a'), source)).resolves.toEqual({
      replaced: false,
      sent: 'sent a',
      value: 'a',
    });
  });

  test('runs the functions as an onion, the first outermost, each given the request and the context', async () => {
    const seen: unknown[] = [];
    const ran: string[] = [];
    const named =
      (name: string): Fn =>
      async ({ context, req, res, next }) => {
        seen.push([name, context, req, res]);
        ran.push(`${name} before`);
        await next();
        ran.push(`${name} after`);
      };
    await runAround([named('outer'), named('inner')], base, answering('a', ran), source);
    expect(ran).toEqual(['outer before', 'inner before', 'rest', 'inner after', 'outer after']);
    expect(seen).toEqual([
      ['outer', {}, 'the request', 'the response'],
      ['inner', {}, 'the request', 'the response'],
    ]);
  });

  test("gives next() what the rest answered, and leaves the answer the endpoint's where a function returns nothing", async () => {
    const got: unknown[] = [];
    const answer = await runAround(
      [
        async ({ next }) => {
          got.push(await next());
        },
      ],
      base,
      answering({ id: 1 }),
      source,
    );
    expect(got).toEqual([{ id: 1 }]);
    expect(answer).toEqual({ replaced: false, sent: 'sent [object Object]', value: { id: 1 } });
  });

  test('leaves the answer as it was where a function returns what next() resolved to', async () => {
    const answer = await runAround([({ next }) => next()], base, answering(null), source);
    expect(answer).toEqual({ replaced: false, sent: 'sent null', value: null });
  });

  test('is replaced by any other value a function returns, null and false included', async () => {
    for (const value of [{ other: true }, 'text', null, false, 0]) {
      const answer = await runAround(
        [
          async ({ next }) => {
            await next();
            return value;
          },
        ],
        base,
        answering('a'),
        source,
      );
      expect(answer).toEqual({ replaced: true, value });
    }
  });

  test('passes a replacement on, through an outer function that returns what next() resolved to', async () => {
    const answer = await runAround(
      [({ next }) => next(), async () => ({ inner: true })],
      base,
      answering('a'),
      source,
    );
    expect(answer).toEqual({ replaced: true, value: { inner: true } });
  });

  test('gives an outer function the replacement of an inner one, which it may replace in turn', async () => {
    const got: unknown[] = [];
    const answer = await runAround(
      [
        async ({ next }) => ({ outer: (got.push(await next()), true) }),
        async ({ next }) => {
          await next();
          return 'inner';
        },
      ],
      base,
      answering('a'),
      source,
    );
    expect(got).toEqual(['inner']);
    expect(answer).toEqual({ replaced: true, value: { outer: true } });
  });

  test('answers without the rest where a function returns a value without calling next()', async () => {
    const ran: string[] = [];
    const answer = await runAround([() => ({ cached: true })], base, answering('a', ran), source);
    expect(answer).toEqual({ replaced: true, value: { cached: true } });
    expect(ran).toEqual([]);
  });

  test('fails where a function returns nothing without calling next(), and runs nothing', async () => {
    const ran: string[] = [];
    await expect(runAround([async () => {}], base, answering('a', ran), source)).rejects.toThrow(
      `nestjs-endpoints: ${source}: an async interceptor of its \`interceptors\` returned nothing without calling \`next()\`.`,
    );
    expect(ran).toEqual([]);
  });

  test('rejects with what the rest throws, which a function that returns nothing cannot swallow', async () => {
    const boom = new Error('boom');
    const caught: unknown[] = [];
    const swallowing: Fn = async ({ next }) => {
      try {
        await next();
      } catch (error) {
        caught.push(error);
      }
    };
    await expect(runAround([swallowing], base, failing(boom), source)).rejects.toBe(boom);
    expect(caught).toEqual([boom]);
  });

  test('is replaced in place of an error by a value a function returns once it caught it', async () => {
    const recovering: Fn = async ({ next }) => {
      try {
        await next();
      } catch {
        return { recovered: true };
      }
      return undefined;
    };
    await expect(
      runAround([recovering], base, failing(new Error('boom')), source),
    ).resolves.toEqual({ replaced: true, value: { recovered: true } });
  });

  test('rejects with what a function throws, before next() or after it, over what the rest threw', async () => {
    const own = new Error('own');
    await expect(
      runAround(
        [
          () => {
            throw own;
          },
        ],
        base,
        answering('a'),
        source,
      ),
    ).rejects.toBe(own);
    await expect(
      runAround(
        [
          async ({ next }) => {
            await next().catch(() => {});
            throw own;
          },
        ],
        base,
        failing(new Error('boom')),
        source,
      ),
    ).rejects.toBe(own);
  });

  test('rejects a second next(), whether or not the function awaits it, and runs the rest once', async () => {
    const twice = `nestjs-endpoints: ${source}: an async interceptor of its \`interceptors\` called \`next()\` twice.`;
    for (const fn of [
      async ({ next }: Parameters<Fn>[0]) => {
        await next();
        await next();
      },
      async ({ next }: Parameters<Fn>[0]) => {
        void next();
        void next();
      },
      async ({ next }: Parameters<Fn>[0]) => {
        await next();
        await next().catch(() => {});
        return { replaced: true };
      },
    ]) {
      const ran: string[] = [];
      await expect(runAround([fn], base, answering('a', ran), source)).rejects.toThrow(twice);
      expect(ran).toEqual(['rest']);
    }
  });

  test('refuses a next() called after the function returned, which runs nothing', async () => {
    const ran: string[] = [];
    let later: (() => Promise<unknown>) | undefined;
    const answer = await runAround(
      [
        ({ next }) => {
          later = next;
          return { cached: true };
        },
      ],
      base,
      answering('a', ran),
      source,
    );
    expect(answer).toEqual({ replaced: true, value: { cached: true } });
    await expect(later!()).rejects.toThrow('called `next()` after it returned');
    expect(ran).toEqual([]);
  });

  test("waits for a next() the function does not await before it answers, and leaves the rest's error unhandled nowhere", async () => {
    const ran: string[] = [];
    let ended = false;
    const unhandled = await unhandledDuring(async () => {
      const answer = await runAround(
        [
          ({ next }) => {
            void next();
            return undefined;
          },
        ],
        base,
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          ended = true;
          return answering('late', ran)();
        },
        source,
      );
      expect(ended).toBe(true);
      expect(answer).toMatchObject({ value: 'late' });
    });
    expect(unhandled).toEqual([]);
    expect(
      await unhandledDuring(() =>
        runAround(
          [
            ({ next }) => {
              void next();
              throw new Error('own');
            },
          ],
          base,
          failing(new Error('boom')),
          source,
        ),
      ),
    ).toEqual([]);
  });
});

describe("interceptorsOf(), a router's `interceptors` as NestJS applies them", () => {
  class First implements NestInterceptor {
    intercept(_context: unknown, next: CallHandler) {
      return next.handle();
    }
  }
  const second: NestInterceptor = { intercept: (_context, next) => next.handle() };
  const fn = ({ next }: { next: () => Promise<unknown> }) => next();
  const file = '/app/src/endpoints/router.ts';
  const names = (interceptors: unknown[]) =>
    interceptors.map((entry) =>
      typeof entry === 'function' ? entry.name : entry === second ? 'second' : '?',
    );

  test('are none for none', () => {
    expect(interceptorsOf(file, undefined).interceptors).toEqual([]);
    expect(interceptorsOf(file, []).interceptors).toEqual([]);
  });

  test('keep NestJS interceptors as they are, the same class and the same instance', () => {
    const { interceptors } = interceptorsOf(file, [First, second]);
    expect(interceptors).toEqual([First, second]);
  });

  test('make each run of async interceptors one interceptor in their place, in the list order', () => {
    const { interceptors } = interceptorsOf(file, [fn, fn, First, fn, second, fn]);
    expect(names(interceptors)).toEqual([
      expect.stringMatching(/^AsyncInterceptors\(.*router\.ts\)$/),
      'First',
      expect.stringMatching(/^AsyncInterceptors\(/),
      'second',
      expect.stringMatching(/^AsyncInterceptors\(/),
    ]);
    // A class of its own for each run: NestJS makes one instance of each.
    expect(new Set(interceptors).size).toBe(interceptors.length);
  });

  test('settle the runs with what the router gives, refusing a pipe given as a class', () => {
    const { settle } = interceptorsOf(file, [fn]);
    expect(() =>
      settle({ injectOnRequest: { page: decorated(Query('page', ParseIntPipe)) } }),
    ).toThrow('`context.injectOnRequest.page` has a pipe given as a class, ParseIntPipe');
    // Once settled, what a router gives stays: a later context is not read.
    const settled = interceptorsOf(file, [fn]);
    settled.settle({});
    expect(() =>
      settled.settle({ injectOnRequest: { page: decorated(Query('page', ParseIntPipe)) } }),
    ).not.toThrow();
  });
});
