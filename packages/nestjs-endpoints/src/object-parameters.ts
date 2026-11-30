import { applyDecorators } from '@nestjs/common';
import { z, ZodPipe, ZodTransform } from 'zod';
import { failure } from './failure';
import { unalias } from './json-refs';
import { operationParameter, parameterDecorator } from './operation';
import { swaggerSchema } from './swagger-schemas';
import { ConvertedSchema, JsonSchema, toJsonSchema } from './zod-to-openapi';

/** An object schema, bare or behind a transform or preprocess step. */
export type ObjectSchemaLike =
  | z.ZodObject
  | z.ZodPipe<z.ZodObject>
  | z.ZodPipe<any, z.ZodObject>
  // zod >= 4.6 types `z.preprocess()` as its own pipe, which the generic
  // pipe above does not accept. Derived from `z.preprocess` rather than
  // naming `z.ZodPreprocess`, which older zod 4 releases do not export.
  | ReturnType<typeof z.preprocess<any, z.ZodObject, any>>;

function unwrapObject(zodObject: ObjectSchemaLike): z.ZodObject {
  if (zodObject instanceof ZodPipe) {
    return (zodObject.in instanceof ZodTransform ? zodObject.out : zodObject.in) as z.ZodObject;
  }
  return zodObject;
}

export type ObjectParameter = {
  name: string;
  required: boolean;
  schema: JsonSchema;
  /** What the parameter's value is; see {@link valueShape}. */
  shape: ValueShape;
};

/** What a parameter's value is: an array, an object, or a single value. */
export type ValueShape = 'array' | 'object' | 'value';

/**
 * What `schema` describes: an array, an object, or a single value. A nullable
 * array or object (`oneOf` with `null`) counts as one; any other union is a
 * single value.
 */
export function valueShape(schema: JsonSchema, components: Record<string, JsonSchema>): ValueShape {
  const typesOf = (member: JsonSchema): unknown[] => {
    const { type } = unalias(member, components);
    return Array.isArray(type) ? type : [type];
  };
  const resolved = unalias(schema, components);
  const members = (resolved.oneOf ?? resolved.anyOf ?? [resolved]) as JsonSchema[];
  const types = members.flatMap(typesOf).filter((type) => type !== 'null');
  for (const shape of ['array', 'object'] as const) {
    if (types.length && types.every((type) => type === shape)) {
      return shape;
    }
  }
  return 'value';
}

/** A header name: an RFC 9110 token, in lowercase. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9a-z]+$/;

/**
 * The headers OpenAPI ignores as parameters of an operation, so that a client generated from the
 * document would not send them, with what sets each instead.
 */
const IGNORED_HEADERS: Record<string, string> = {
  authorization: 'Check it in a guard of the endpoint instead.',
  accept: 'A request sets it from the responses it accepts.',
  'content-type': 'A request sets it from its body.',
};

/** Whether `schema` describes a single value: neither it nor any member of its union an array or an object. */
function singleValue(schema: JsonSchema, components: Record<string, JsonSchema>): boolean {
  const resolved = unalias(schema, components);
  const members = (resolved.oneOf ?? resolved.anyOf) as JsonSchema[] | undefined;
  return members
    ? members.every((member) => singleValue(member, components))
    : valueShape(resolved, components) === 'value';
}

/**
 * What is wrong with a header of an endpoint's `headers`, of schema `schema`, or `undefined` when
 * nothing is.
 */
export function headerProblem(
  name: string,
  schema: JsonSchema,
  components: Record<string, JsonSchema>,
): string | undefined {
  if (!HEADER_NAME.test(name.toLowerCase())) {
    return (
      'is not a header name, which is lowercase letters, digits and the characters ' +
      "!#$%&'*+-.^_`|~."
    );
  }
  if (name !== name.toLowerCase()) {
    return `is not in lowercase. Name it \`${name.toLowerCase()}\`, as a request has it.`;
  }
  if (Object.hasOwn(IGNORED_HEADERS, name)) {
    return (
      'is one OpenAPI ignores as a parameter of an operation, so a client generated from the ' +
      `document would not send it. ${IGNORED_HEADERS[name]}`
    );
  }
  if (!singleValue(schema, components)) {
    return (
      'is not a single value. A header has one value, such as a string, a number or a ' +
      'boolean, and its schema here is an array or an object.'
    );
  }
  return undefined;
}

/** An object schema's conversion, and its properties as parameters. */
export type ObjectConversion = ConvertedSchema & { parameters: ObjectParameter[] };

/**
 * One `toJsonSchema(…, 'input')` of an object schema, unwrapped from any
 * transform or preprocess step: the object, its properties as parameters,
 * and the components it names. An object with a `.meta({ id })` converts to
 * a `$ref`; its properties are read from the component it names, which stays
 * in `components`. `at` names the schema in the error thrown when the
 * conversion is not an object, e.g. `The path of endpoint "Search" (POST
 * /search/:id)`.
 */
export function convertObject(zodObject: ObjectSchemaLike, at = 'The schema'): ObjectConversion {
  const { json, components } = toJsonSchema(unwrapObject(zodObject), 'input');
  const object = unalias(json, components);
  const properties = object.properties as Record<string, JsonSchema> | undefined;
  if (object.type !== 'object' || !properties) {
    throw failure(
      `${at} must be an object schema, so that its properties can be ` +
        `parameters; it converts to ${JSON.stringify(json)}`,
    );
  }
  const required = new Set((object.required ?? []) as string[]);
  return {
    json,
    parameters: Object.entries(properties).map(([name, property]) => ({
      name,
      required: required.has(name),
      schema: property,
      shape: valueShape(property, components),
    })),
    components,
  };
}

/**
 * How an endpoint reads its search parameters before validating them, decided
 * once from its `query` schema's parameters: a lone value of an array
 * parameter (`?tags=a`, which a query string parser reads as a string) as a
 * one-item array. `null` when the query has no array parameter, so the search
 * parameters are validated as they come, with no work per request.
 */
export function loneValuesAsArrays(
  parameters: readonly ObjectParameter[],
): ((query: unknown) => unknown) | null {
  const arrays = parameters.filter((p) => p.shape === 'array').map((p) => p.name);
  if (!arrays.length) {
    return null;
  }
  return (rawQuery) => {
    if (!rawQuery || typeof rawQuery !== 'object') {
      return rawQuery;
    }
    let query: Record<string, unknown> | undefined;
    for (const name of arrays) {
      const value = (rawQuery as Record<string, unknown>)[name];
      if (value !== undefined && !Array.isArray(value)) {
        query ??= { ...(rawQuery as Record<string, unknown>) };
        query[name] = [value];
      }
    }
    return query ?? rawQuery;
  };
}

/**
 * How an endpoint reads its `query` or `headers` before validating them, decided once from the
 * object's parameters: a missing object as `{}`, a lone value of an array parameter (`?tags=a`,
 * which a query string parser reads as a string) as a one-item array (see
 * {@link loneValuesAsArrays}), and the values the object doesn't name kept or dropped, as
 * `others` says.
 */
export function parametersReader(
  parameters: readonly ObjectParameter[],
  { others }: { others: 'kept' | 'dropped' },
): (raw: unknown) => unknown {
  const asArrays = loneValuesAsArrays(parameters);
  const names = parameters.map(({ name }) => name);
  const named = (raw: Record<string, unknown>) =>
    Object.fromEntries(names.filter((name) => Object.hasOwn(raw, name)).map((n) => [n, raw[n]]));
  return (raw) => {
    const read = asArrays ? asArrays(raw) : raw;
    if (others === 'dropped') {
      return named((read ?? {}) as Record<string, unknown>);
    }
    return read ?? {};
  };
}

/**
 * `ApiQueries()` and `ApiParams()`: an object schema's properties as the
 * operation's parameters, each with the components the object names.
 */
export function objectParameters(where: 'query' | 'path', zodObject: ObjectSchemaLike, at: string) {
  const { parameters, components } = convertObject(zodObject, at);
  return applyDecorators(
    ...parameters.map((p) => {
      const parameter = operationParameter(where, p);
      return parameterDecorator(
        parameter,
        swaggerSchema(() => ({ json: parameter.schema, components })),
      );
    }),
  );
}
