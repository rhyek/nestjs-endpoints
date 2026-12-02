// The values of an `injectOnRequest` map for a request, outside a handler: what NestJS gives a
// handler's parameters, evaluated for a router's async interceptors.

import type { ExecutionContext, PipeTransform } from '@nestjs/common';
import { CUSTOM_ROUTE_ARGS_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import type { ApplicationConfig } from '@nestjs/core';
import { PipesConsumer } from '@nestjs/core/pipes/pipes-consumer';
import { RouteParamsFactory } from '@nestjs/core/router/route-params-factory';
import type { InjectOnRequestMap } from './injections';

/** A parameter, as its decorator describes it to NestJS. */
type Parameter = {
  /** Its key in the map. */
  key: string;
  /** The part of a request it is, of NestJS's own; a decorator of one's own has a name. */
  type: RouteParamtypes | string;
  data?: unknown;
  /** The pipes its decorator was given. */
  pipes: unknown[];
  schema?: unknown;
  /** How a decorator of one's own reads its value; none for one of NestJS's own. */
  factory?: (data: unknown, context: ExecutionContext) => unknown;
};

/** NestJS's own parts of a request, by which its metadata names a parameter's: `<number>:<index>`. */
const ROUTE_PARAMTYPES = Object.values(RouteParamtypes).filter(
  (value): value is RouteParamtypes => typeof value === 'number',
);

/**
 * The parameters of `map`, read as NestJS reads a handler's: each decorator applied to a
 * parameter of a method no one calls, which leaves what it describes on the method.
 */
function parametersOf(map: NonNullable<InjectOnRequestMap>): Parameter[] {
  const keys = Object.keys(map);
  class Parameters {
    values() {}
  }
  keys.forEach((key, index) =>
    (map[key]!.decorator as ParameterDecorator)(Parameters.prototype, 'values', index),
  );
  const described = (Reflect.getMetadata(ROUTE_ARGS_METADATA, Parameters, 'values') ??
    {}) as Record<string, Omit<Parameter, 'key' | 'type'> & { index: number }>;
  return Object.entries(described).map(([name, { index, pipes, ...parameter }]) => {
    // `<type>:<index>`, the type a number of NestJS's own or the name of a decorator's.
    const type = name.slice(0, name.lastIndexOf(':'));
    return {
      ...parameter,
      key: keys[index]!,
      type: name.includes(CUSTOM_ROUTE_ARGS_METADATA)
        ? type
        : ROUTE_PARAMTYPES.find((paramtype) => String(paramtype) === type)!,
      // Without the entries that are no pipe, as NestJS leaves them out: `cond && new Pipe()`.
      pipes: (pipes ?? []).filter(Boolean),
    };
  });
}

/**
 * The pipes given as classes among the decorators of `map`, each with the key it is under.
 * NestJS makes such a pipe in the module of the handler whose parameter has it, and these
 * values are of no handler's parameter.
 */
export function classPipesOf(map: InjectOnRequestMap): { key: string; pipe: string }[] {
  return parametersOf(map ?? {}).flatMap(({ key, pipes }) =>
    pipes
      .filter((pipe) => typeof pipe === 'function')
      .map((pipe) => ({ key, pipe: (pipe as { name: string }).name })),
  );
}

/** The parts of a request NestJS applies pipes to, a decorator of one's own among them. */
function isPipeable(type: RouteParamtypes | string): boolean {
  return (
    typeof type === 'string' ||
    [
      RouteParamtypes.BODY,
      RouteParamtypes.RAW_BODY,
      RouteParamtypes.QUERY,
      RouteParamtypes.PARAM,
      RouteParamtypes.FILE,
      RouteParamtypes.FILES,
      RouteParamtypes.COOKIES,
      RouteParamtypes.SIGNED_COOKIES,
    ].includes(type)
  );
}

/**
 * Reads the values of `map` for a request, as NestJS reads a handler's parameters: a decorator
 * of one's own is given the request's execution context, which names the endpoint and its
 * handler, and the app's global pipes run before those a decorator was given, for the parts
 * of a request NestJS applies pipes to.
 */
export function requestValues(
  map: NonNullable<InjectOnRequestMap>,
  config: ApplicationConfig,
): (context: ExecutionContext) => Promise<Record<string, unknown>> {
  // Whether NestJS applies pipes to each is told once: it is of the decorator, not the request.
  const parameters = parametersOf(map).map((parameter) => ({
    ...parameter,
    pipeable: isPipeable(parameter.type),
  }));
  const ownValues = new RouteParamsFactory(config);
  const pipesConsumer = new PipesConsumer();
  return async (context) => {
    const [req, res, next] = context.getArgs<[unknown, unknown, unknown]>();
    const globalPipes = config.getGlobalPipes();
    const values = await Promise.all(
      // Each in a promise of its own: what a decorator throws as it is read is then that
      // promise's, and no other is left with a rejection no one handles.
      parameters.map(async ({ type, data, pipes, schema, factory, pipeable }) => {
        const value: unknown =
          typeof type !== 'string'
            ? ownValues.exchangeKeyForValue(type, data as string, { req, res, next } as never)
            : factory
              ? factory(data, context)
              : null;
        // With no pipe to run, the value as it is, as NestJS has it: most have none.
        if (!pipeable || globalPipes.length + pipes.length === 0) {
          return value;
        }
        const piped: unknown = await pipesConsumer.apply(
          value,
          { type: type as RouteParamtypes, data: data as string, schema } as never,
          [...globalPipes, ...(pipes as PipeTransform[])],
        );
        return piped;
      }),
    );
    return Object.fromEntries(parameters.map(({ key }, i) => [key, values[i]]));
  };
}
