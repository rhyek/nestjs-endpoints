import {
  createParamDecorator,
  type ExecutionContext,
  Headers,
  ParseIntPipe,
  type PipeTransform,
  Query,
  Req,
} from '@nestjs/common';
import type { ApplicationConfig } from '@nestjs/core';
import { PipesConsumer } from '@nestjs/core/pipes/pipes-consumer';
import { decorated } from './injections';
import { classPipesOf, requestValues } from './request-values';

describe('the pipes given as classes among the decorators of an `injectOnRequest`', () => {
  const Own = createParamDecorator(() => 'own');

  test('are named with the key each is under, for a decorator of NestJS and for one of your own', () => {
    expect(
      classPipesOf({
        req: decorated(Req()),
        page: decorated(Query('page', ParseIntPipe)),
        own: decorated(Own(ParseIntPipe)),
      }),
    ).toEqual([
      { key: 'page', pipe: 'ParseIntPipe' },
      { key: 'own', pipe: 'ParseIntPipe' },
    ]);
  });

  test('are none where each pipe is an instance, or a decorator has none', () => {
    expect(
      classPipesOf({
        page: decorated(Query('page', new ParseIntPipe())),
        own: decorated(Own(new ParseIntPipe())),
        tenant: decorated(Headers('x-tenant')),
      }),
    ).toEqual([]);
    expect(classPipesOf(undefined)).toEqual([]);
  });
});

describe('the values of an `injectOnRequest`, read for a request', () => {
  const Own = createParamDecorator(
    (_data: unknown, context: ExecutionContext) =>
      context.switchToHttp().getRequest<{ id: string }>().id,
  );
  const Later = createParamDecorator((_data: unknown, context: ExecutionContext) =>
    Promise.resolve(context.switchToHttp().getRequest<{ id: string }>().id),
  );
  const ending: PipeTransform = { transform: (value: unknown) => `${String(value)}!` };
  const request = { id: 'r1', query: { page: '3' }, headers: { 'x-id': 'h1' } };
  const context = {
    getArgs: () => [request, {}, () => {}],
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const app = (...globalPipes: PipeTransform[]) =>
    ({ getGlobalPipes: () => globalPipes }) as unknown as ApplicationConfig;

  let apply: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    apply = vi.spyOn(PipesConsumer.prototype, 'apply');
  });
  afterEach(() => {
    apply.mockRestore();
  });

  test('skip the pipe runner where a value has no pipe to run, as NestJS does', async () => {
    const read = requestValues(
      {
        own: decorated(Own()),
        later: decorated(Later()),
        page: decorated(Query('page')),
        header: decorated(Headers('x-id')),
        request: decorated(Req()),
      },
      app(),
    );
    await expect(read(context)).resolves.toEqual({
      own: 'r1',
      // What a decorator resolves to, awaited all the same.
      later: 'r1',
      page: '3',
      header: 'h1',
      request,
    });
    expect(apply).not.toHaveBeenCalled();
  });

  test('run it for a value its decorator gave a pipe, and for every value NestJS applies pipes to in an app with a global one', async () => {
    const own = requestValues(
      { page: decorated(Query('page', ending)), plain: decorated(Query('page')) },
      app(),
    );
    await expect(own(context)).resolves.toEqual({ page: '3!', plain: '3' });
    expect(apply).toHaveBeenCalledTimes(1);

    apply.mockClear();
    const global = requestValues(
      { page: decorated(Query('page')), header: decorated(Headers('x-id')) },
      app(ending),
    );
    // A header is no part of a request NestJS applies pipes to: the global one is not run for it.
    await expect(global(context)).resolves.toEqual({ page: '3!', header: 'h1' });
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
