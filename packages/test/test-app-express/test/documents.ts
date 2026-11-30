import { expect } from 'vitest';
import type { OpenApiDocument } from '../../../nestjs-endpoints/dist/codegen/document.js';
import type { JsonSchema } from '../../../nestjs-endpoints/dist/zod-to-openapi.js';

const refPrefix = '#/components/schemas/';

/** The keywords of a schema whose value maps names to schemas, not a schema itself. */
const schemaMaps = new Set(['properties', 'patternProperties', 'dependentSchemas']);

/**
 * `schema` as `@nestjs/swagger` writes a schema it is given as a `standardSchema`: a `const` is a
 * one-value `enum`, and `examples` is its first `example` (unless it has an `example`).
 */
function asSwaggerWrites(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map((item) => asSwaggerWrites(item));
  }
  if (!schema || typeof schema !== 'object') {
    return schema;
  }
  const written: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (schemaMaps.has(key) && value && typeof value === 'object') {
      written[key] = Object.fromEntries(
        Object.entries(value).map(([name, item]) => [name, asSwaggerWrites(item)]),
      );
    } else {
      written[key] = asSwaggerWrites(value);
    }
  }
  if ('const' in written) {
    const { const: value, ...rest } = written;
    return asExamples({ ...rest, enum: [value] });
  }
  return asExamples(written);
}

function asExamples(schema: Record<string, unknown>) {
  if (!Array.isArray(schema.examples) || schema.example !== undefined) {
    return schema;
  }
  const {
    examples: [first],
    ...rest
  } = schema as { examples: unknown[] };
  return { ...rest, example: first };
}

/** An operation of codegen's document, with each of its schemas as `@nestjs/swagger` writes it. */
function operationAsSwaggerWrites(operation: JsonSchema) {
  const content = (of: unknown) =>
    of &&
    Object.fromEntries(
      Object.entries(of as Record<string, { schema: unknown }>).map(([type, media]) => [
        type,
        { ...media, schema: asSwaggerWrites(media.schema) },
      ]),
    );
  const body = operation.requestBody as { content: unknown } | undefined;
  return {
    ...operation,
    parameters: (operation.parameters as JsonSchema[]).map((p) => ({
      ...p,
      schema: asSwaggerWrites(p.schema),
    })),
    ...(body && { requestBody: { ...body, content: content(body.content) } }),
    responses: Object.fromEntries(
      Object.entries(operation.responses as Record<string, { content?: unknown }>).map(
        ([status, response]) => [
          status,
          response.content ? { ...response, content: content(response.content) } : response,
        ],
      ),
    ),
  };
}

/**
 * Expects `codegen`, the document codegen builds of an app's endpoints, to be `own`, the one the
 * app builds itself with `SwaggerModule.createDocument()`: the same paths and methods, each
 * operation the same, and the same components, each of its schemas as `@nestjs/swagger` writes
 * it (`asSwaggerWrites`).
 */
export function expectSameDocument(own: OpenApiDocument, codegen: OpenApiDocument) {
  expect(Object.keys(own.paths).sort()).toEqual(Object.keys(codegen.paths).sort());
  for (const [path, methods] of Object.entries(codegen.paths)) {
    expect(Object.keys(own.paths[path]).sort()).toEqual(Object.keys(methods).sort());
    for (const [method, operation] of Object.entries(methods)) {
      expect(own.paths[path][method]).toEqual(operationAsSwaggerWrites(operation));
    }
  }
  const components = codegen.components?.schemas ?? {};
  expect(Object.keys(own.components?.schemas ?? {}).sort()).toEqual(Object.keys(components).sort());
  expect(own.components?.schemas ?? {}).toEqual(
    Object.fromEntries(
      Object.entries(components).map(([name, schema]) => [name, asSwaggerWrites(schema)]),
    ),
  );
}

/**
 * `document` with the components its operations reach alone, through every `$ref` of theirs and
 * of the components they reach.
 */
export function withReachedComponents(document: OpenApiDocument): OpenApiDocument {
  const schemas = document.components?.schemas ?? {};
  const reached = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (key === '$ref' && typeof item === 'string' && item.startsWith(refPrefix)) {
          // A name is a JSON pointer token: `~1` stands for `/`, and `~0` for `~`.
          const name = item.slice(refPrefix.length).replaceAll('~1', '/').replaceAll('~0', '~');
          if (!reached.has(name)) {
            reached.add(name);
            visit(schemas[name]);
          }
        } else {
          visit(item);
        }
      }
    }
  };
  visit(document.paths);
  return {
    ...document,
    components: {
      ...document.components,
      schemas: Object.fromEntries(Object.entries(schemas).filter(([name]) => reached.has(name))),
    },
  };
}
