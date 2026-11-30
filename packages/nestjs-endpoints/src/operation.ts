import type { EndpointDescriptor } from './descriptors';
import type { EndpointKind } from './endpoint-fn';
import type { HttpMethod } from './http-methods';
import type { ObjectConversion, ObjectParameter } from './object-parameters';
import { schemaName } from './schema-names';
import type { Schema } from './schema-options';
import { rewriteOutputRefs, type SharedSchemas } from './shared-schemas';
import {
  ApiBody,
  ApiExtension,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
} from './swagger';
import { endpointSwaggerSchema, type SwaggerSchema } from './swagger-schemas';
import { pathFolders, toOpenApiPath, urlParamNames } from './url-params';
import { type ConvertedSchema, type JsonSchema, toJsonSchema } from './zod-to-openapi';

// An endpoint's operation in an OpenAPI document, in parts: its fields, its parameters, its body
// and its response. Codegen's document writes them out, and the `@nestjs/swagger` decorators an
// endpoint carries give them to the app's own, one decorator per part, so the two documents
// have the same operation.

/**
 * What `@nestjs/swagger` writes in a document of its own accord, when no decorator says
 * otherwise. The parts have them, and the decorators pass them on as they are, so that codegen's
 * document is the app's.
 */
export const SWAGGER_DEFAULTS = {
  /** The document's `info`, as a `DocumentBuilder` given nothing builds it. */
  info: { title: '', description: '', version: '1.0.0', contact: {} },
  /** The summary of an operation that declares none. */
  summary: '',
  /** Whether a body is required. */
  bodyRequired: true,
  /** The description of a parameter, its schema's. */
  parameterDescription(schema: JsonSchema): string | undefined {
    const { description } = schema;
    return typeof description === 'string' ? description : undefined;
  },
} as const;

/** Where a parameter is: the URL's path, its search, or a header. */
export type ParameterIn = 'path' | 'query' | 'header';

/** A parameter of an operation, as an OpenAPI document has it. */
export type OperationParameter = {
  name: string;
  in: ParameterIn;
  required: boolean;
  description?: string;
  schema: JsonSchema;
  style?: 'deepObject';
  explode?: true;
};

/** An endpoint's operation, in the parts its decorators give `@nestjs/swagger`. */
export type OperationParts = {
  operation: { operationId: string; summary: string; description?: string; tags: string[] };
  /** Its `x-` fields: which builder defined it, and its namespace chain, unless that is empty. */
  extensions: [`x-${string}`, unknown][];
  parameters: OperationParameter[];
  body?: { description?: string; required: boolean; schema: JsonSchema };
  /** Its success response, with no `schema` when it has no body. */
  response: { status: number; description: string; schema?: JsonSchema };
};

/**
 * A parameter of an endpoint: one of its URL, its `query` or its `headers`. A path parameter is
 * always required, and an object search parameter is a `deepObject` (`?add[a]=1&add[b]=2`).
 */
export function operationParameter(
  where: ParameterIn,
  {
    name,
    required,
    schema,
    shape,
  }: Pick<ObjectParameter, 'name' | 'required' | 'schema'> &
    Partial<Pick<ObjectParameter, 'shape'>>,
): OperationParameter {
  const description = SWAGGER_DEFAULTS.parameterDescription(schema);
  return {
    name,
    in: where,
    required: where === 'path' || required,
    ...(description !== undefined && { description }),
    schema,
    ...(where === 'query' && shape === 'object' && { style: 'deepObject', explode: true }),
  };
}

/**
 * The parts of an endpoint's operation, with its output's refs to the ids in `renamed` pointing
 * at their output schemas.
 */
export function operationParts(
  d: EndpointDescriptor,
  renamed: SharedSchemas['renamed'],
): OperationParts {
  const { input, output } = d;
  return {
    operation: {
      operationId: d.operationId,
      summary: d.summary ?? SWAGGER_DEFAULTS.summary,
      ...(d.description !== undefined && { description: d.description }),
      tags: d.tags,
    },
    extensions: [
      // Every endpoint is a POST unless it says otherwise, so the method does not tell a
      // generator reading the document which it is.
      ['x-endpoint-kind', d.kind],
      ...(d.namespaceChain.length > 0 ? [['x-namespace', d.namespaceChain] as const] : []),
    ] as OperationParts['extensions'],
    parameters: [
      ...d.pathParams.map((p) => operationParameter('path', { ...p, required: true })),
      ...(d.query?.parameters ?? []).map((p) => operationParameter('query', p)),
      ...(d.headers?.parameters ?? []).map((p) => operationParameter('header', p)),
    ],
    ...(input && {
      body: {
        ...(input.description !== undefined && { description: input.description }),
        required: SWAGGER_DEFAULTS.bodyRequired,
        schema: input.json,
      },
    }),
    response: {
      status: d.status,
      description: output?.description ?? '',
      ...(output && { schema: rewriteOutputRefs(output.json, renamed) }),
    },
  };
}

/** What an endpoint's setup knows of it, for its descriptor. */
type DescribedEndpoint = {
  operationId: string;
  kind: EndpointKind;
  method: HttpMethod;
  /** Its URL, in NestJS's `:param` notation. */
  route: string;
  namespaceChain: string[];
  tags: string[] | undefined;
  summary: string | undefined;
  description: string | undefined;
  path: ObjectConversion | undefined;
  query: ObjectConversion | undefined;
  headers: ObjectConversion | undefined;
  input: Schema | undefined;
  output: { schema: Schema; description: string | undefined } | undefined;
};

/**
 * An endpoint's descriptor, answering 200 until its setup reads the status its decorators set.
 */
export function endpointDescriptor(e: DescribedEndpoint): EndpointDescriptor {
  // A namespace tags the operation; without one, the URL's folders do (everything but the leaf,
  // without path params), so Swagger UI still groups it.
  const autoTag =
    e.namespaceChain.length > 0 ? e.namespaceChain.join('/') : pathFolders(e.route).join('/');
  return {
    operationId: e.operationId,
    kind: e.kind,
    method: e.method,
    url: toOpenApiPath(e.route),
    // Every path parameter of the URL is one of the operation's: typed by `path` where it
    // declares it, else a string, as NestJS hands it to the handler.
    pathParams: urlParamNames(e.route).map((name) => ({
      name,
      schema: e.path?.parameters.find((p) => p.name === name)?.schema ?? { type: 'string' },
    })),
    ...(e.path && { path: { json: e.path.json, components: e.path.components } }),
    ...(e.query && { query: e.query }),
    ...(e.headers && { headers: e.headers }),
    namespaceChain: e.namespaceChain,
    tags: [...(autoTag ? [autoTag] : []), ...(e.tags ?? [])],
    ...(e.summary !== undefined && { summary: e.summary }),
    ...(e.description !== undefined && { description: e.description }),
    ...(e.input && {
      input: described(e.input, 'input', schemaName(e.operationId, 'input'), e.input.description),
    }),
    ...(e.output && {
      output: described(
        e.output.schema,
        'output',
        schemaName(e.operationId, 'output'),
        e.output.description,
      ),
    }),
    status: 200,
  };
}

/** A body's schema, converted under its name, with the description it has, if any. */
function described(
  schema: Schema,
  io: 'input' | 'output',
  name: string,
  description: string | undefined,
): ConvertedSchema & { description?: string } {
  return { ...toJsonSchema(schema, io, name), ...(description !== undefined && { description }) };
}

/** A parameter's `@nestjs/swagger` decorator, with its schema as `standardSchema`. */
export function parameterDecorator(
  { name, in: where, required, description, style, explode }: OperationParameter,
  standardSchema: SwaggerSchema,
): MethodDecorator {
  const parameter = {
    name,
    required,
    ...(description !== undefined && { description }),
    standardSchema,
  };
  if (where === 'query') {
    return ApiQuery({ ...parameter, ...(style && { style, explode }) });
  }
  return (where === 'path' ? ApiParam : ApiHeader)(parameter);
}

/**
 * The `@nestjs/swagger` decorators of the parts of `cls`'s operation known before its decorators
 * are applied: its fields, then its body and parameters. Each schema is read when the document
 * is built, with the components the endpoint uses.
 */
export function operationDecorators(cls: object, descriptor: EndpointDescriptor) {
  const { operation, extensions, parameters, body } = operationParts(descriptor, new Map());
  const document = (json: JsonSchema) =>
    endpointSwaggerSchema(
      cls,
      () => descriptor,
      () => json,
    );
  return {
    operation: [
      ApiOperation(operation),
      ...extensions.map(([key, value]) => ApiExtension(key, value)),
    ],
    request: [
      ...(body
        ? [
            ApiBody({
              ...(body.description !== undefined && { description: body.description }),
              required: body.required,
              standardSchema: document(body.schema),
            }),
          ]
        : []),
      ...parameters.map((p) => parameterDecorator(p, document(p.schema))),
    ],
  };
}

/**
 * The `@nestjs/swagger` decorator of `cls`'s success response, once its status is known: its
 * output, or no content. Its schema's refs to renamed ids are known when the document is built.
 */
export function responseDecorator(cls: object, descriptor: EndpointDescriptor): MethodDecorator {
  const { status, description, schema } = operationParts(descriptor, new Map()).response;
  return ApiResponse({
    status,
    description,
    ...(schema && {
      standardSchema: endpointSwaggerSchema(
        cls,
        () => descriptor,
        (renamed) => operationParts(descriptor, renamed).response.schema!,
      ),
    }),
  });
}
